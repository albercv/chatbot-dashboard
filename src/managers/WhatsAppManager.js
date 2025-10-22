/**
 * WhatsAppManager - Gestor de la conexión y eventos de WhatsApp Web
 * Implementa patrón Observer y manejo robusto de errores
 */

const { Client, LocalAuth, RemoteAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { execSync } = require('child_process');
const { EventEmitter } = require('events');
const config = require('../config/config');
const MessageManager = require('./MessageManager');
const SchedulerService = require('../services/SchedulerService');
const { DbStorageAdapter, ConfigStorageAdapter } = require('../services/StorageAdapter');
const StatsStorage = require('../services/StatsStorage');

class WhatsAppManager extends EventEmitter {
  constructor() {
    super();
    this.client = null;
    this.messageManager = null; // Se inicializará después de crear el cliente
    this.isReady = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = config.whatsapp.maxRetries;
    // Estado de inicialización para evitar condiciones de carrera
    this.isInitializing = false;
    this.initializationPromise = null;

    // Monitor de actividad comercial
    const AdapterCls = process.env.DB_HOST ? DbStorageAdapter : ConfigStorageAdapter;
    this.scheduler = new SchedulerService(new AdapterCls());
    this.statsStorage = process.env.DB_HOST ? new StatsStorage() : null;
    this.activityInterval = null;
    this.isActivePeriod = false;
  }

  /**
   * Inicializa el cliente de WhatsApp
   * @returns {Promise<void>}
   */
  async initialize() {
    if (this.isInitializing) {
      console.log('⏳ Inicialización ya en curso, ignorando solicitud de initialize.');
      return this.initializationPromise;
    }
    this.isInitializing = true;
    this.initializationPromise = (async () => {
      try {
        console.log('🚀 Inicializando WhatsApp Bot...');
        const chromiumPath = this._findChromium();
        if (!chromiumPath) {
          console.warn('⚠️ No se encontró Chromium/Chrome en el sistema. Puppeteer usará su navegador por defecto.');
        }
        // Seleccionar estrategia de autenticación
        let authStrategy;
        if (config.whatsapp.authMode === 'remote') {
           try {
             const { MysqlStore } = require('wwebjs-mysql');
             const { pool } = require('../services/db');
             const tableInfo = {
               table: config.whatsapp.remote?.table || 'wsp_sessions',
               session_column: 'session_name',
               data_column: 'data',
               updated_at_column: 'updated_at'
             };
             const store = new MysqlStore({ pool, tableInfo });
             // Crear tabla si no existe
             if (typeof store.setup === 'function') {
               await store.setup();
               console.log('📦 Tabla de sesiones verificada/creada:', tableInfo.table);
             }
             this.remoteStore = store;
             authStrategy = new RemoteAuth({
               store,
               backupSyncIntervalMs: 300000,
               session: config.whatsapp.clientId
             });
             console.log('🔐 Usando RemoteAuth con almacenamiento en MySQL');
           } catch (err) {
             console.warn('⚠️ No se pudo configurar RemoteAuth, usando LocalAuth. Motivo:', err.message);
             authStrategy = new LocalAuth({ 
               clientId: config.whatsapp.clientId,
               dataPath: config.whatsapp.authPath
             });
           }
        } else {
          authStrategy = new LocalAuth({ 
            clientId: config.whatsapp.clientId,
            dataPath: config.whatsapp.authPath
          });
          console.log('🔐 Usando LocalAuth con almacenamiento en filesystem');
        }
        const puppeteerOpts = { ...config.puppeteer };
        if (chromiumPath) {
          puppeteerOpts.executablePath = chromiumPath;
        }
        // Asegurar que no exista lock huérfano que bloquee el arranque del navegador
        this._ensureCleanSessionDir();
        this.client = new Client({
          authStrategy,
          puppeteer: puppeteerOpts
        });
        // Inicializar MessageManager con referencia al cliente
        this.messageManager = new MessageManager(this.client);
        // Cargar estadísticas persistidas
        if (this.messageManager?.init) {
          await this.messageManager.init();
        }
        // Iniciar monitor de actividad (minutal)
        this._setupActivityMonitor();
        this._setupEventHandlers();
        await this.client.initialize();
      } catch (error) {
        console.error('❌ Error inicializando WhatsApp Manager:', error.message);
        throw error;
      } finally {
        this.isInitializing = false;
      }
    })();
    return this.initializationPromise;
  }

  /**
   * Configura los manejadores de eventos del cliente
   * @private
   */
  _setupEventHandlers() {
    // Evento QR Code
    this.client.on('qr', (qr) => {
      console.log('📲 Escanea este QR con WhatsApp (Dispositivos vinculados):');
      qrcode.generate(qr, { small: true });
      console.log('⏳ Esperando escaneo del código QR...');
      
      // Emitir evento para el dashboard
      this.emit('qr', qr);
    });

    // Cliente listo
    this.client.on('ready', () => {
      this.isReady = true;
      this.reconnectAttempts = 0;
      console.log('✅ Cliente WhatsApp listo y conectado.');
      console.log(`📱 Conectado como: ${this.client.info?.wid?.user || 'Usuario'}`);
      this._logSystemInfo();
      // Activar periodo si corresponde inmediatamente
      this._activityTick().catch(e => console.warn('[ActiveTime] Error en tick inicial:', e.message));
      // Emitir evento para el dashboard
      this.emit('ready', {
        user: this.client.info?.wid?.user || 'Usuario',
        timestamp: new Date().toISOString()
      });
    });

    // Evento de autenticación
    this.client.on('authenticated', () => {
      console.log('🔐 Autenticado en WhatsApp.');
      // Emitir evento para el dashboard
      this.emit('authenticated');
    });

    // Mensajes entrantes
    this.client.on('message', async (message) => {
      await this._handleIncomingMessage(message);
    });

    // Errores de autenticación
    this.client.on('auth_failure', (message) => {
      console.error('❌ Falla de autenticación:', message);
      this.isReady = false;
      
      // Emitir evento para el dashboard
      this.emit('auth_failure', message);
    });

    // Desconexión
    this.client.on('disconnected', (reason) => {
      console.warn('⚠️ Cliente desconectado:', reason);
      this.isReady = false;
      // Parar periodo activo si estuviera corriendo
      this._stopActivityMonitor();
      this._handleDisconnection(reason);
      // Emitir evento para el dashboard
      this.emit('disconnected', reason);
    });

    // Cambio de estado
    this.client.on('change_state', (state) => {
      console.log(`🔄 Cambio de estado: ${state}`);
      
      // Emitir evento para el dashboard
      this.emit('change_state', state);
    });

    // Errores generales
    this.client.on('error', (error) => {
      console.error('❌ Error del cliente:', error.message);
      
      // Emitir evento para el dashboard
      this.emit('error', error.message);
    });
  }

  // Monitor de tiempo activo (cada minuto dentro de horario y con conexión)
  _setupActivityMonitor() {
    try {
      if (this.activityInterval) {
        clearInterval(this.activityInterval);
        this.activityInterval = null;
      }
      // Arrancar intervalo minutal
      this.activityInterval = setInterval(() => {
        this._activityTick().catch(e => console.warn('[ActiveTime] Error en tick:', e.message));
      }, 60000);
    } catch (e) {
      console.warn('⚠️ No se pudo configurar el monitor de actividad:', e.message);
    }
  }

  async _activityTick() {
    try {
      if (!this.statsStorage) return; // sin DB, no persistimos tiempo activo
      const within = await this.scheduler.isWithinSchedule();
      const connected = !!this.isReady;
      if (connected && within) {
        // Iniciar periodo si no está activo
        if (!this.isActivePeriod) {
          await this.statsStorage.startActivePeriod();
          this.isActivePeriod = true;
        } else {
          // Sumamos un minuto al tiempo activo
          await this.statsStorage.tickActiveMinute();
        }
        // Notificar dashboard para refrescar estadísticas
        this.emit('status_update');
      } else {
        // Si estaba activo y salimos de horario o se desconecta, cerramos periodo
        if (this.isActivePeriod) {
          this.statsStorage.stopActivePeriod().catch(e => console.warn('[ActiveTime] Error al cerrar periodo:', e.message));
          this.isActivePeriod = false;
          this.emit('status_update');
        }
      }
    } catch (e) {
      console.warn('[ActiveTime] Tick excepción:', e.message);
    }
  }

  _stopActivityMonitor() {
    if (this.activityInterval) {
      clearInterval(this.activityInterval);
      this.activityInterval = null;
    }
    if (this.statsStorage && this.isActivePeriod) {
      this.statsStorage.stopActivePeriod().catch(e => console.warn('[ActiveTime] Error al detener periodo activo:', e.message));
      this.isActivePeriod = false;
    }
  }

  /**
   * Maneja mensajes entrantes
   * @param {Object} message - Mensaje de WhatsApp
   * @private
   */
  async _handleIncomingMessage(message) {
    try {
      // Ignorar mensajes propios
      if (message.fromMe) return;

      // Ignorar conversaciones de estado y broadcasts
      const fromId = message?.from || '';
      if (!fromId || fromId === 'status@broadcast' || fromId.endsWith('@broadcast')) {
        // No responder jamás a status/broadcast
        return;
      }

      // Ignorar notificaciones del sistema y mensajes sin cuerpo (p. ej., borrados)
      const type = message?.type;
      if (type === 'revoked' || type === 'e2e_notification' || type === 'notification') {
        return;
      }
      if (!message.body || !String(message.body).trim()) {
        return;
      }

      // Procesar mensaje a través del MessageManager
      const response = await this.messageManager.processMessage(message);
      
      // Enviar respuesta solo si existe
      if (response) {
        await message.reply(response);
        // Registrar mensaje saliente en estadísticas
        const sessionId = this.messageManager.activeConversations.get(message.from)?.sessionId || message.sessionId;
        await this.messageManager.registerSentMessage({ to: message.from, content: response, sessionId });
      }
      
      // Notificar al dashboard que hay actualización de estado/conversaciones
      this.emit('status_update');
      
    } catch (error) {
      console.error('❌ Error manejando mensaje:', error.message);
      
      try {
        await message.reply(config.responses.error);
        // Intentar registrar el mensaje de error como saliente
        const sessionId = this.messageManager.activeConversations.get(message.from)?.sessionId || message.sessionId;
        await this.messageManager.registerSentMessage({ to: message.from, content: config.responses.error, sessionId });
      } catch (replyError) {
        console.error('❌ Error enviando respuesta de error:', replyError.message);
      }
    }
  }

  /**
   * Maneja desconexiones y reconexión automática
   * @param {string} reason - Razón de la desconexión
   * @private
   */
  async _handleDisconnection(reason) {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
      
      console.log(`🔄 Reintentando conexión (${this.reconnectAttempts}/${this.maxReconnectAttempts}) en ${delay/1000}s...`);
      
      setTimeout(async () => {
        try {
          await this.initialize();
        } catch (error) {
          console.error('❌ Error en reconexión:', error.message);
        }
      }, delay);
    } else {
      console.error('❌ Máximo número de reintentos alcanzado. Reinicio manual requerido.');
      // No cerrar el proceso: notificar al dashboard y mantener estado desconectado
      this.emit('disconnected', reason || 'max_retries_exceeded');
      this.isReady = false;
    }
  }

  /**
   * Busca la ruta de Chromium en el sistema
   * @returns {string|null} Ruta de Chromium o null si no se encuentra
   * @private
   */
  _findChromium() {
    const candidates = [
      // macOS Chrome paths
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      // Linux Chromium paths
      'chromium',
      'chromium-browser',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      // Windows paths (if needed)
      'chrome',
      'google-chrome'
    ];

    for (const candidate of candidates) {
      try {
        // For absolute paths, check if file exists
        if (candidate.startsWith('/')) {
          const fs = require('fs');
          if (fs.existsSync(candidate)) {
            console.log(`🌐 Navegador encontrado en: ${candidate}`);
            return candidate;
          }
        } else {
          // For commands, use which
          const path = execSync(`which ${candidate}`, { 
            stdio: ['ignore', 'pipe', 'ignore'] 
          }).toString().trim();
          
          if (path) {
            console.log(`🌐 Navegador encontrado en: ${path}`);
            return path;
          }
        }
      } catch (error) {
        // Continuar con el siguiente candidato
      }
    }

    return null;
  }

  /**
   * Registra información del sistema
   * @private
   */
  _logSystemInfo() {
    const stats = this.messageManager.getStats();
    console.log('📊 Sistema iniciado:');
    console.log(`   💾 Memoria: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);
    console.log(`   🏗️ Node.js: ${process.version}`);
    console.log(`   📱 WhatsApp Web.js: ${require('whatsapp-web.js/package.json').version}`);
  }

  /**
   * Envía un mensaje a un número específico
   * @param {string} number - Número de teléfono (formato internacional)
   * @param {string} message - Mensaje a enviar
   * @returns {Promise<boolean>} True si se envió correctamente
   */
  async sendMessage(number, message) {
    try {
      if (!this.isReady) {
        throw new Error('Cliente no está listo');
      }

      const chatId = number.includes('@') ? number : `${number}@c.us`;

      // Bloquear envíos a status/broadcast
      if (chatId === 'status@broadcast' || chatId.endsWith('@broadcast')) {
        console.warn('🚫 Intento de envío bloqueado a status/broadcast:', chatId);
        return false;
      }

      await this.client.sendMessage(chatId, message);
      
      console.log(`📤 Mensaje enviado a ${number}: ${message.substring(0, 50)}...`);
      // Registrar mensaje saliente en estadísticas
      await this.messageManager.registerSentMessage({ to: chatId, content: message, sessionId: null });
      return true;
      
    } catch (error) {
      console.error('❌ Error enviando mensaje:', error.message);
      return false;
    }
  }

  /**
   * Obtiene el estado del cliente
   * @returns {Object} Estado actual del cliente
   */
  async getStatus() {
    const baseStats = this.messageManager?.getStats() || {};
    let activeSeconds = 0;
    if (this.statsStorage) {
      try {
        activeSeconds = await this.statsStorage.getActiveSeconds();
      } catch (e) {
        activeSeconds = 0;
      }
    }

    const status = {
      isReady: this.isReady,
      reconnectAttempts: this.reconnectAttempts,
      messageStats: {
        ...baseStats,
        activeTimeSeconds: activeSeconds,
        activeTimeHours: Number((activeSeconds / 3600).toFixed(2))
      },
      clientInfo: this.client?.info || null
    };

    if (this.messageManager) {
      status.activeConversations = this.messageManager.getActiveConversations();
    }

    return status;
  }

  /**
   * Cierra la conexión del cliente
   * @returns {Promise<void>}
   */
  async shutdown() {
    try {
      console.log('🔄 Cerrando conexión WhatsApp...');
      if (this.isInitializing) {
        console.warn('⏳ No se puede cerrar mientras se está inicializando. Intente nuevamente en unos segundos.');
        return;
      }
      if (this.client) {
        await this.client.destroy();
      }
      this._stopActivityMonitor();
      this.isReady = false;
      console.log('✅ Conexión cerrada correctamente');
    } catch (error) {
      console.error('❌ Error cerrando conexión:', error.message);
    }
  }

  async forceShutdown() {
    try {
      console.log('🔄 Forzando cierre de conexión WhatsApp...');
      if (this.client) {
        try {
          await this.client.destroy();
        } catch (error) {
          console.warn('⚠️ Error destruyendo cliente durante cierre forzado:', error.message);
        }
      }
      this._stopActivityMonitor();
      this.isReady = false;
      this.isInitializing = false;
      this.initializationPromise = null;
      console.log('✅ Conexión cerrada (forzada)');
    } catch (error) {
      console.error('❌ Error en cierre forzado:', error.message);
    }
  }

  _ensureCleanSessionDir() {
    try {
      const fs = require('fs');
      const path = require('path');
      const sessionDir = path.resolve(process.cwd(), config.whatsapp.authPath, `session-${config.whatsapp.clientId}`);
      const lockFile = path.join(sessionDir, 'SingletonLock');
      if (fs.existsSync(lockFile)) {
        console.warn('🧹 Encontrado SingletonLock huérfano, eliminando sesión para evitar errores de Chrome.');
        try {
          fs.rmSync(sessionDir, { recursive: true, force: true });
          console.log('🗑️ Sesión local eliminada por limpieza de lock.');
        } catch (e) {
          console.warn('⚠️ No se pudo eliminar la sesión durante limpieza:', e.message);
        }
      }
    } catch (e) {
      console.warn('⚠️ Error comprobando lock de sesión:', e.message);
    }
  }

  /**
   * Elimina la sesión almacenada (local o remota) para forzar nuevo QR
   */
  async deleteSession() {
    try {
      if (this.remoteStore) {
        await this.remoteStore.delete({ session: config.whatsapp.clientId });
        console.log('🗑️ Sesión remota eliminada en MySQL');
      }
      // Eliminar sesión local en filesystem
      const fs = require('fs');
      const path = require('path');
      const sessionDir = path.resolve(process.cwd(), config.whatsapp.authPath, `session-${config.whatsapp.clientId}`);
      if (fs.existsSync(sessionDir)) {
        fs.rmSync(sessionDir, { recursive: true, force: true });
        console.log('🗑️ Sesión local eliminada');
      }
    } catch (error) {
      console.warn('⚠️ No se pudo eliminar la sesión:', error.message);
    }
  }
}

module.exports = WhatsAppManager;