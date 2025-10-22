/**
 * MessageManager - Gestor principal de mensajes con patrón Strategy
 * Maneja diferentes tipos de mensajes y coordina las respuestas
 */

const ApiService = require('../services/ApiService');
const config = require('../config/config');
const { randomUUID } = require('crypto');

/**
 * Utilidad para verificar horarios comerciales
 */
class BusinessHoursChecker {
  /**
   * Verifica si el momento actual está dentro del horario comercial
   * @returns {boolean} True si está en horario comercial
   */
  static isWithinBusinessHours() {
    if (!config.businessHours.enabled) {
      return true;
    }

    const now = new Date();
    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const currentDay = dayNames[now.getDay()];
    const dayConfig = config.businessHours.schedule[currentDay];

    if (!dayConfig || !dayConfig.enabled) {
      return false;
    }

    const currentTime = now.toTimeString().slice(0, 5); // HH:MM format
    return currentTime >= dayConfig.start && currentTime <= dayConfig.end;
  }

  /**
   * Obtiene el mensaje de fuera de horario
   * @returns {string} Mensaje configurado para fuera de horario
   */
  static getOutOfHoursMessage() {
    return config.businessHours.outOfHoursMessage;
  }
}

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
    // Delegar la respuesta al servicio externo en lugar de hardcodear
    return await ApiService.processMessage(message.body, message.from, message.sessionId);
  }
}

/**
 * Estrategia para comandos del sistema
 */
class SystemCommandStrategy extends MessageStrategy {
  canHandle(message) {
    return message.body.toLowerCase().startsWith('/');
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
      new GreetingStrategy(),
      new DefaultStrategy() // Debe ser la última (fallback)
    ];
    
    this.messageCount = 0;
    this.startTime = Date.now();
    this.whatsappClient = whatsappClient;
    this.activeConversations = new Map(); // Para trackear conversaciones activas
  }

  /**
   * Procesa un mensaje entrante
   * @param {Object} message - Objeto mensaje de WhatsApp
   * @returns {Promise<string>} Respuesta a enviar
   */
  async processMessage(message) {
    try {
      this.messageCount++;
      
      console.log(`📨 Mensaje #${this.messageCount} de ${message.from}: ${message.body}`);
      
      // Trackear conversación activa SIEMPRE (también fuera de horario)
      this.trackActiveConversation(message);
      
      // Asociar sessionId al mensaje para que las estrategias lo usen
      const sessionId = this.activeConversations.get(message.from)?.sessionId;
      if (sessionId) {
        message.sessionId = sessionId;
      }
      
      // Verificar horarios comerciales después de trackear
      if (!BusinessHoursChecker.isWithinBusinessHours()) {
        console.log('🕐 Mensaje recibido fuera del horario comercial');
        return BusinessHoursChecker.getOutOfHoursMessage();
      }

      // Mostrar indicador de "escribiendo..."
      if (this.whatsappClient) {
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
      
      console.log(`📤 Respuesta enviada: ${response.substring(0, 50)}...`);
      
      return response;
      
    } catch (error) {
      console.error('❌ Error en MessageManager:', error.message);
      return config.responses.error;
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

    // Limpiar conversaciones inactivas (más de 1 hora)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    for (const [contact, data] of this.activeConversations.entries()) {
      if (data.timestamp < oneHourAgo) {
        this.activeConversations.delete(contact);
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
      totalMessages: this.messageCount,
      uptime: Math.floor((Date.now() - this.startTime) / 1000),
      activeConversations: this.activeConversations.size,
      businessHoursEnabled: config.businessHours.enabled
    };
  }

  /**
   * Reinicia las estadísticas del bot
   */
  resetStats() {
    this.messageCount = 0;
    this.startTime = Date.now();
    this.activeConversations.clear();
  }
}

module.exports = MessageManager;