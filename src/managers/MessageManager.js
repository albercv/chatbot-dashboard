/**
 * MessageManager - Gestor principal de mensajes con patrón Strategy
 * Maneja diferentes tipos de mensajes y coordina las respuestas
 */

const ApiService = require('../services/ApiService');
const config = require('../config/config');
const { randomUUID } = require('crypto');
const SchedulerService = require('../services/SchedulerService');
const { DbStorageAdapter, ConfigStorageAdapter } = require('../services/StorageAdapter');
const StatsStorage = require('../services/StatsStorage');

/**
 * Estrategia base para el procesamiento de mensajes
 */
class MessageStrategy {
  /**
   * Procesa un mensaje según la estrategia específica
   * @param {Object} message - Objeto mensaje de WhatsApp
   * @returns {Promise<string>} Respuesta a enviar
   */
  async process(message) {
    throw new Error('Method process() must be implemented');
  }

  /**
   * Verifica si esta estrategia puede manejar el mensaje
   * @param {Object} message - Objeto mensaje de WhatsApp
   * @returns {boolean} True si puede manejar el mensaje
   */
  canHandle(message) {
    throw new Error('Method canHandle() must be implemented');
  }
}

/**
 * Estrategia para mensajes de saludo
 */
class GreetingStrategy extends MessageStrategy {
  canHandle(message) {
    const greetings = ['hola', 'hello', 'hi', 'buenos días', 'buenas tardes', 'buenas noches'];
    return greetings.some(greeting => 
      message.body.toLowerCase().includes(greeting)
    );
  }

  async process(message) {
    // Respuesta estática de saludo (no llama a la API)
    return '¡Hola! 👋 ¿En qué puedo ayudarte hoy?\n\nUsa /help para ver comandos disponibles.';
  }
}

/**
 * Estrategia para comandos del sistema
 */
class SystemCommandStrategy extends MessageStrategy {
  canHandle(message) {
    // Solo el administrador puede ejecutar comandos del sistema
    return message.body.toLowerCase().startsWith('/') && message.from === config.admin.number;
  }

  async process(message) {
    const command = message.body.toLowerCase().split(' ')[0];
    
    switch (command) {
      case '/status':
        return this._getSystemStatus();
      case '/help':
        return this._getHelpMessage();
      case '/ping':
        return '🏓 Pong! Bot funcionando correctamente';
      default:
        return '❓ Comando no reconocido. Usa /help para ver comandos disponibles.';
    }
  }

  _getSystemStatus() {
    const uptime = process.uptime();
    const memory = process.memoryUsage();
    
    return `📊 Estado del Sistema:
⏱️ Tiempo activo: ${Math.floor(uptime / 60)} minutos
💾 Memoria: ${Math.round(memory.heapUsed / 1024 / 1024)}MB
🤖 Estado: Operativo`;
  }

  _getHelpMessage() {
    return `🤖 Comandos disponibles:
/status - Estado del sistema
/ping - Verificar conectividad
/help - Mostrar esta ayuda

💬 También puedes enviar mensajes normales y los procesaré.`;
  }
}

/**
 * Estrategia por defecto para mensajes generales
 */
class DefaultStrategy extends MessageStrategy {
  canHandle(message) {
    return true; // Siempre puede manejar cualquier mensaje
  }

  async process(message) {
    try {
      // Procesar mensaje a través de la API
      const response = await ApiService.processMessage(
        message.body,
        message.from,
        message.sessionId
      );
      return response;
    } catch (error) {
      console.error('❌ Error en DefaultStrategy:', error.message);
      return config.responses.error;
    }
  }
}

/**
 * MessageManager - Coordina las estrategias de procesamiento
 */
class MessageManager {
  constructor(whatsappClient = null) {
    this.strategies = [
      new SystemCommandStrategy(),
      // new GreetingStrategy(), // Deshabilitado: respuesta de saludo genérica no deseada
      new DefaultStrategy() // Debe ser la última (fallback)
    ];
    
    this.messageCount = 0;
    this.sentMessageCount = 0;
    this.receivedMessageCount = 0;
    this.startTime = Date.now();
    this.whatsappClient = whatsappClient;
    this.activeConversations = new Map(); // Para trackear conversaciones activas

    // Scheduler con adapter basado en config (permite migrar a DB sin tocar lógica)
    const AdapterCls = process.env.DB_HOST ? DbStorageAdapter : ConfigStorageAdapter;
    this.scheduler = new SchedulerService(new AdapterCls());

    // Persistencia de estadísticas (usa DB si está configurada)
    this.statsStorage = process.env.DB_HOST ? new StatsStorage() : null;
  }

  async init() {
    // Cargar estadísticas persistidas si hay almacenamiento disponible
    if (this.statsStorage) {
      try {
        const botStats = await this.statsStorage.loadBotStats();
        this.messageCount = botStats?.total_messages || 0;
        this.sentMessageCount = botStats?.sent_messages || 0;
        this.receivedMessageCount = botStats?.received_messages || 0;
        const convs = await this.statsStorage.getActiveConversations();
        this.activeConversations.clear();
        for (const c of convs) {
          this.activeConversations.set(c.contact, {
            name: c.name || c.contact.split('@')[0],
            lastMessage: c.lastMessage || '',
            timestamp: c.timestamp || new Date(),
            messageCount: c.messageCount || 0,
            sessionId: c.sessionId || randomUUID()
          });
        }
        console.log(`📊 Estadísticas cargadas: total_messages=${this.messageCount}, enviados=${this.sentMessageCount}, recibidos=${this.receivedMessageCount}, conversaciones=${this.activeConversations.size}`);
      } catch (e) {
        console.warn('⚠️ No se pudieron cargar estadísticas persistidas:', e.message);
      }
    }
  }

  /**
   * Procesa un mensaje entrante
   * @param {Object} message - Objeto mensaje de WhatsApp
   * @returns {Promise<string>} Respuesta a enviar
   */
  async processMessage(message) {
    try {
      // Contabilizar mensaje recibido
      this.messageCount++;
      this.receivedMessageCount++;
      if (this.statsStorage) {
        try { await this.statsStorage.incrementTotalMessages(1); } catch (e) { console.warn('[Stats] Error incrementando total_messages:', e.message); }
        try { await this.statsStorage.incrementReceivedMessages(1); } catch (e) { console.warn('[Stats] Error incrementando received_messages:', e.message); }
        try {
          const sessionId = this.activeConversations.get(message.from)?.sessionId;
          await this.statsStorage.saveMessage('in', {
            contact: message.from,
            name: message._data?.notifyName || message.from.split('@')[0],
            message: message.body,
            timestamp: new Date(),
            messageId: (message.id && (message.id._serialized || message.id.id)) || null,
            sessionId
          });
        } catch (e) { console.warn('[Stats] Error guardando mensaje entrante:', e.message); }
      }
      
      console.log(`📨 Mensaje #${this.messageCount} de ${message.from}: ${message.body}`);
      
      // Trackear conversación activa SIEMPRE (también fuera de horario)
      this.trackActiveConversation(message);
      
      // Asociar sessionId al mensaje para que las estrategias lo usen
      const sessionId = this.activeConversations.get(message.from)?.sessionId;
      if (sessionId) {
        message.sessionId = sessionId;
      }
      
      // Verificar horarios comerciales después de trackear
      const withinSchedule = await this.scheduler.isWithinSchedule();
      if (!withinSchedule) {
        console.log('🕐 Mensaje recibido fuera del horario configurado');
        const offMsg = await this.scheduler.getMessageForCurrentTime();
        return offMsg || config.responses.error;
      }

      // Mostrar indicador de "escribiendo..."
      if (this.whatsappClient && this.whatsappClient.sendStateTyping) {
        await this.showTypingIndicator(message.from);
      }

      // Buscar estrategia apropiada
      const strategy = this.strategies.find(s => s.canHandle(message));
      
      if (!strategy) {
        console.warn('⚠️ No se encontró estrategia para el mensaje');
        return config.responses.error;
      }

      // Procesar mensaje con la estrategia seleccionada
      const response = await strategy.process(message);
      
      console.log(`📤 Respuesta generada: ${response.substring(0, 50)}...`);
      
      return response;
      
    } catch (error) {
      console.error('❌ Error en MessageManager:', error.message);
      return config.responses.error;
    }
  }

  /**
   * Registra un mensaje saliente (respuesta o envío manual)
   * @param {Object} params
   * @param {string} params.to - Contacto destino (chatId)
   * @param {string} params.content - Contenido del mensaje
   * @param {string} [params.sessionId] - ID de sesión si aplica
   */
  async registerSentMessage({ to, content, sessionId }) {
    try {
      this.messageCount++;
      this.sentMessageCount++;
      if (this.statsStorage) {
        try { await this.statsStorage.incrementTotalMessages(1); } catch (e) { console.warn('[Stats] Error incrementando total_messages (out):', e.message); }
        try { await this.statsStorage.incrementSentMessages(1); } catch (e) { console.warn('[Stats] Error incrementando sent_messages:', e.message); }
        try {
          await this.statsStorage.saveMessage('out', {
            contact: to,
            name: null,
            message: content,
            timestamp: new Date(),
            messageId: null,
            sessionId
          });
        } catch (e) { console.warn('[Stats] Error guardando mensaje saliente:', e.message); }
      }
    } catch (e) {
      console.warn('⚠️ Error registrando mensaje saliente:', e.message);
    }
  }

  /**
   * Muestra el indicador de "escribiendo..." por un tiempo determinado
   * @param {string} chatId - ID del chat
   */
  async showTypingIndicator(chatId) {
    try {
      if (this.whatsappClient && this.whatsappClient.sendStateTyping) {
        await this.whatsappClient.sendStateTyping(chatId);
        
        // Simular tiempo de procesamiento (1-3 segundos)
        const delay = Math.random() * 2000 + 1000;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    } catch (error) {
      console.warn('⚠️ No se pudo mostrar indicador de escritura:', error.message);
    }
  }

  /**
   * Trackea conversaciones activas para el dashboard
   * @param {Object} message - Objeto mensaje de WhatsApp
   */
  trackActiveConversation(message) {
    const contact = message.from;
    const contactName = message._data?.notifyName || contact.split('@')[0];
    const existing = this.activeConversations.get(contact);
    const sessionId = existing?.sessionId || randomUUID();
    
    this.activeConversations.set(contact, {
      name: contactName,
      lastMessage: message.body,
      timestamp: new Date(),
      messageCount: (existing?.messageCount || 0) + 1,
      sessionId
    });

    // Persistir en DB
    if (this.statsStorage) {
      this.statsStorage.upsertActiveConversation({
        contact,
        name: contactName,
        lastMessage: message.body,
        timestamp: new Date(),
        sessionId
      }).catch(e => console.warn('[Stats] Error actualizando conversación:', e.message));
      this.statsStorage.pruneInactiveConversations(1).catch(() => {});
    }

    // Limpiar conversaciones inactivas (más de 1 hora)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    for (const [contactKey, data] of this.activeConversations.entries()) {
      if (data.timestamp < oneHourAgo) {
        this.activeConversations.delete(contactKey);
      }
    }
  }

  /**
   * Obtiene la lista de conversaciones activas
   * @returns {Array<Object>} Lista de conversaciones
   */
  getActiveConversations() {
    const conversations = [];
    for (const [contact, data] of this.activeConversations.entries()) {
      conversations.push({ contact, ...data });
    }
    return conversations;
  }

  /**
   * Obtiene estadísticas del bot
   * @returns {Object} Objeto con estadísticas
   */
  getStats() {
    return {
      totalMessages: this.sentMessageCount + this.receivedMessageCount,
      sentMessages: this.sentMessageCount,
      receivedMessages: this.receivedMessageCount,
      uptime: (Date.now() - this.startTime), // milisegundos para el frontend
      activeConversations: this.activeConversations.size,
      businessHoursEnabled: config.businessHours.enabled,
      memoryUsage: process.memoryUsage().heapUsed
    };
  }

  /**
   * Reinicia las estadísticas del bot
   */
  resetStats() {
    this.messageCount = 0;
    this.sentMessageCount = 0;
    this.receivedMessageCount = 0;
    this.startTime = Date.now();
    this.activeConversations.clear();
    if (this.statsStorage) {
      this.statsStorage.resetBotStats().catch(e => console.warn('[Stats] Error reseteando bot_stats:', e.message));
      this.statsStorage.clearAllConversations().catch(e => console.warn('[Stats] Error limpiando conversation_stats:', e.message));
    }
  }
}

module.exports = MessageManager;