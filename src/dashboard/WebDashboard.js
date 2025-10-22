/**
 * WebDashboard - Servidor web para dashboard de control del bot
 * Implementa patrón MVC y comunicación en tiempo real con WebSocket
 */

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const cors = require('cors');
const QRCode = require('qrcode');
const config = require('../config/config');
const SchedulerService = require('../services/SchedulerService');
const { DbStorageAdapter, ConfigStorageAdapter } = require('../services/StorageAdapter');

class WebDashboard {
  constructor(whatsappManager) {
    this.whatsappManager = whatsappManager;
    this.app = express();
    this.server = http.createServer(this.app);
    this.io = socketIo(this.server, {
      cors: {
        origin: "*",
        methods: ["GET", "POST"]
      }
    });
    this.port = config.dashboard?.port || 3000;
    this.currentQR = null;
    this.connectionStatus = 'disconnected';
    this.whatsappConnectionStatus = 'disconnected'; // Estado real de WhatsApp

    // Scheduler para horario comercial
    const AdapterCls = process.env.DB_HOST ? DbStorageAdapter : ConfigStorageAdapter;
    this.scheduler = new SchedulerService(new AdapterCls());

    this._setupMiddleware();
    this._setupRoutes();
    this._setupSocketHandlers();
    this._setupWhatsAppListeners();
  }

  /**
   * Configura middleware de Express
   * @private
   */
  _setupMiddleware() {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.static(path.join(__dirname, '../../public')));
    // Servir archivos de node_modules para librerías del frontend
    this.app.use('/node_modules', express.static(path.join(__dirname, '../../node_modules')));
  }

  /**
   * Configura rutas de la API REST
   * @private
   */
  _setupRoutes() {
    // Ruta principal del dashboard
    this.app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, '../../public/dashboard.html'));
    });

    // API para obtener estado actual
    this.app.get('/api/status', async (req, res) => {
      const status = await (this.whatsappManager?.getStatus() || Promise.resolve({}));
      const currentStatus = await this._calculateCurrentStatus();
      const within = await this.scheduler.isWithinSchedule();
      const cfg = await this.scheduler.loadSchedule();
      
      res.json({
        status: currentStatus.status,
        statusType: currentStatus.type,
        statusMessage: currentStatus.message,
        qr: this.currentQR,
        timestamp: new Date().toISOString(),
        stats: status.messageStats || {},
        activeConversations: status.activeConversations || [],
        auth: {
          mode: config.whatsapp.authMode,
          store: (config.whatsapp.authMode === 'remote' && this.whatsappManager?.remoteStore) ? 'remote-mysql' : 'local-fs'
        },
        businessHours: {
          enabled: !!cfg.enabled,
          timezone: cfg.timezone,
          schedule: cfg.schedule,
          outOfHoursMessage: cfg.outOfHoursMessage,
          isWithinHours: within
        }
      });
    });

    // API simple de verificación de conexión (prueba)
    this.app.get('/api/connection-check', (req, res) => {
      try {
        const statusPromise = this.whatsappManager?.getStatus();
        if (!statusPromise) return res.json({ connected: false });
        statusPromise.then(status => {
          const connected = !!status.isReady;
          res.json({ connected });
        }).catch(() => res.json({ connected: false }));
      } catch (error) {
        res.json({ connected: false });
      }
    });

    // API para obtener conversaciones activas
    this.app.get('/api/conversations', async (req, res) => {
      const status = await (this.whatsappManager?.getStatus() || Promise.resolve({}));
      res.json({
        conversations: status.activeConversations || [],
        total: status.activeConversations?.length || 0
      });
    });

    // API para obtener configuración de horarios comerciales
    this.app.get('/api/business-hours', async (req, res) => {
      try {
        const cfg = await this.scheduler.loadSchedule();
        res.json(cfg);
      } catch (e) {
        const config = require('../config/config');
        res.json(config.businessHours);
      }
    });

    // API para actualizar configuración de horarios comerciales
    this.app.post('/api/business-hours', async (req, res) => {
      try {
        const newConfig = req.body;
        // Validar la configuración
        if (typeof newConfig.enabled !== 'boolean') {
          return res.status(400).json({ error: 'enabled debe ser boolean' });
        }
        
        // Guardar mediante scheduler/adapter
        const updated = await this.scheduler.saveSchedule(newConfig);
        
        // Notificar a todos los clientes conectados
        this.io.emit('business-hours-updated', updated);
        
        res.json({ success: true, config: updated });
      } catch (error) {
        console.error('Error actualizando horarios comerciales:', error);
        res.status(500).json({ error: 'Error interno del servidor' });
      }
    });

    // [REMOVED] API para generar QR a partir de parámetro `data`
    // Razon:
    // - El dashboard ahora recibe el QR como Data URL por socket
    // - La ruta /api/qr se usa para obtener el QR actual como imagen
    // Si se necesita en el futuro, se puede reintroducir con un path diferente (p.ej. /api/qr/generate)

    // Duplicate business-hours POST route removed; handled above via scheduler adapter.

    // API para obtener QR como imagen
    this.app.get('/api/qr', async (req, res) => {
      try {
        if (!this.currentQR) {
          return res.status(404).json({ error: 'No QR code available' });
        }

        const qrImage = await QRCode.toDataURL(this.currentQR);
        res.json({ qr: qrImage });
      } catch (error) {
        console.error('Error generando QR:', error);
        res.status(500).json({ error: 'Error generating QR code' });
      }
    });

    // API para reiniciar conexión
    this.app.post('/api/restart', async (req, res) => {
      try {
        console.log('🔄 Reiniciando conexión WhatsApp desde dashboard...');
        
        // Emitir evento para reiniciar WhatsApp
        if (this.whatsappManager) {
          // Si está inicializando, forzamos reinicio seguro (sin bloquear)
          if (this.whatsappManager.isInitializing) {
            console.warn('⏳ Inicialización en curso, forzando reinicio seguro...');
          }

          // Cerrar la conexión actual de forma FORZADA para evitar bloqueos por inicialización
          if (this.whatsappManager.forceShutdown) {
            await this.whatsappManager.forceShutdown();
          } else {
            await this.whatsappManager.shutdown();
          }
          
          // Limpiar la sesión guardada para forzar nuevo QR (usa configuración)
          try {
            if (this.whatsappManager?.deleteSession) {
              await this.whatsappManager.deleteSession();
            } else {
              const fs = require('fs');
              const path = require('path');
              const sessionDir = path.resolve(process.cwd(), config.whatsapp.authPath, `session-${config.whatsapp.clientId}`);
              if (fs.existsSync(sessionDir)) {
                console.log('🗑️ Eliminando sesión guardada para generar nuevo QR...');
                fs.rmSync(sessionDir, { recursive: true, force: true });
              }
            }
          } catch (err) {
            console.warn('⚠️ No se pudo limpiar sesión guardada:', err.message);
          }
          
          // Actualizar estado en el dashboard
          this.connectionStatus = 'connecting';
          this.currentQR = null;
          this._broadcastStatus();
          
          // Reinicializar después de un breve delay (con manejo de errores)
          setTimeout(async () => {
            try {
              await this.whatsappManager.initialize();
              // Tras iniciar, emitir estado actualizado
              this.connectionStatus = 'connecting';
              this._broadcastStatus();
            } catch (err) {
              console.error('❌ Error reiniciando WhatsApp:', err.message || err);
              // No derribar el proceso: reflejar desconexión en el dashboard
              this.connectionStatus = 'disconnected';
              this._broadcastStatus();
            }
          }, 1500);
        }
        
        res.json({ 
          success: true, 
          message: 'Solicitud de reinicio enviada - Se generará un nuevo QR' 
        });
      } catch (error) {
        console.error('Error reiniciando:', error);
        res.status(500).json({ 
          success: false, 
          error: error.message 
        });
      }
    });

  }

  /**
   * Maneja el evento de QR recibido
   * @param {string} qr - Código QR
   */
  async handleQRReceived(qr) {
    console.log('📱 Nuevo código QR recibido para dashboard');
    this.currentQR = qr;
    this.connectionStatus = 'qr_received';
    try {
      const qrImage = await QRCode.toDataURL(qr);
      // Emitir imagen QR (Data URL) para clientes
      this.io.emit('qr', qrImage);
    } catch (e) {
      console.error('Error generando imagen QR:', e);
      // Fallback: emitir el texto del QR (el frontend intentará mostrarlo)
      this.io.emit('qr', qr);
    }
    this._broadcastStatus();
  }

  /**
   * Configura manejadores de WebSocket
   * @private
   */
  _setupSocketHandlers() {
    this.io.on('connection', async (socket) => {
      console.log('🌐 Cliente conectado al dashboard:', socket.id);

      // Enviar estado completo al conectarse
      const currentStatus = await this._calculateCurrentStatus();
      const status = await (this.whatsappManager?.getStatus() || Promise.resolve({}));
      socket.emit('status', {
        status: currentStatus.status,
        statusType: currentStatus.type,
        statusMessage: currentStatus.message,
        qr: this.currentQR,
        timestamp: new Date().toISOString(),
        stats: status.messageStats || {},
        activeConversations: status.activeConversations || []
      });

      socket.on('disconnect', () => {
        console.log('🌐 Cliente desconectado del dashboard:', socket.id);
      });

      socket.on('request-restart', async () => {
        try {
          console.log('🔄 Reinicio solicitado desde dashboard...');
          await this.whatsappManager.shutdown();
          setTimeout(() => {
            this.whatsappManager.initialize();
          }, 2000);
        } catch (error) {
          console.error('Error en reinicio:', error);
          socket.emit('error', { message: 'Error restarting connection' });
        }
      });
    });
  }

  /**
   * Configura listeners para eventos de WhatsApp
   * @private
   */
  _setupWhatsAppListeners() {
    if (!this.whatsappManager) return;

    // Escuchar evento QR
    this.whatsappManager.on('qr', (qr) => {
      this.handleQRReceived(qr);
    });

    // Escuchar evento ready
    this.whatsappManager.on('ready', (data) => {
      this.handleReady();
    });

    // Escuchar evento de autenticación
    this.whatsappManager.on('authenticated', () => {
      this.handleAuthenticated();
    });

    // Escuchar evento de autenticación fallida
    this.whatsappManager.on('auth_failure', (message) => {
      console.log('❌ Falla de autenticación en dashboard:', message);
      this.connectionStatus = 'auth_failure';
      this._broadcastStatus();
    });

    // Escuchar evento de desconexión
    this.whatsappManager.on('disconnected', (reason) => {
      this.handleDisconnected(reason);
    });

    // Escuchar cambios de estado
    this.whatsappManager.on('change_state', (state) => {
      console.log('🔄 Cambio de estado en dashboard:', state);
      this._broadcastStatus();
    });

    // Escuchar errores
    this.whatsappManager.on('error', (error) => {
      console.log('❌ Error en dashboard:', error);
      this.connectionStatus = 'error';
      this._broadcastStatus();
    });

    // Escuchar actualizaciones de estado tras mensajes recibidos
    this.whatsappManager.on('status_update', () => {
      this._broadcastStatus();
    });
  }

  
  /**
   * Maneja el evento de autenticación exitosa
   */
  handleAuthenticated() {
    console.log('✅ Autenticación exitosa - actualizando dashboard');
    this.currentQR = null;
    this.connectionStatus = 'authenticated';
    this._broadcastStatus();
  }

  /**
   * Maneja el evento de cliente listo
   */
  handleReady() {
    console.log('🚀 Cliente listo - actualizando dashboard');
    this.whatsappConnectionStatus = 'ready';
    this.connectionStatus = 'ready';
    this._broadcastStatus();
  }

  /**
   * Maneja el evento de desconexión
   * @param {string} reason - Razón de la desconexión
   */
  handleDisconnected(reason) {
    console.log('❌ Desconectado - actualizando dashboard:', reason);
    this.whatsappConnectionStatus = 'disconnected';
    this.connectionStatus = 'disconnected';
    this.currentQR = null;
    this._broadcastStatus();
  }

  /**
   * Difunde el estado actual a todos los clientes conectados
   * @private
   */
  async _broadcastStatus() {
    const currentStatus = await this._calculateCurrentStatus();
    const status = await (this.whatsappManager?.getStatus() || Promise.resolve({}));
    const statusData = {
      status: currentStatus.status,
      statusType: currentStatus.type,
      statusMessage: currentStatus.message,
      qr: this.currentQR,
      timestamp: new Date().toISOString(),
      stats: this.whatsappManager?.messageManager?.getStats() || {},
      activeConversations: this.whatsappManager?.messageManager?.getActiveConversations() || []
    };

    this.io.emit('status', statusData);
  }

  /**
   * Calcula el estado actual basado en conexión y horarios comerciales
   * @returns {Object} Estado calculado con tipo y mensaje
   * @private
   */
  async _calculateCurrentStatus() {
    // Estados explícitos del flujo de conexión del dashboard
    if (this.connectionStatus === 'qr_received') {
      return {
        status: 'qr_received',
        type: 'connecting',
        message: this._getStatusMessage('qr_received'),
      };
    }
    if (this.connectionStatus === 'authenticated') {
      return {
        status: 'authenticated',
        type: 'connecting',
        message: this._getStatusMessage('authenticated'),
      };
    }
    if (this.connectionStatus === 'connecting') {
      return {
        status: 'connecting',
        type: 'connecting',
        message: this._getStatusMessage('connecting'),
      };
    }
    // Si no está listo WhatsApp, reflejar desconexión
    if (this.whatsappConnectionStatus !== 'ready') {
      return {
        status: 'disconnected',
        type: 'disconnected',
        message: this._getStatusMessage('disconnected'),
      };
    }
    // Si está listo, considerar horario comercial
    const isWithinBusinessHours = await this._isWithinBusinessHours();
    if (isWithinBusinessHours) {
      return {
        status: 'connected',
        type: 'connected',
        message: 'Conectado y disponible',
      };
    } else {
      return {
        status: 'connected_out_of_hours',
        type: 'connected_limited',
        message: 'Conectado - Fuera de horario comercial',
      };
    }
  }

  /**
   * Verifica si estamos dentro del horario comercial
   * @returns {boolean}
   * @private
   */
  async _isWithinBusinessHours() {
    // Usar SchedulerService para respetar la zona horaria configurada
    return await this.scheduler.isWithinSchedule();
  }

  /**
   * Convierte tiempo en formato HH:MM a número para comparación
   * @param {string} timeStr - Tiempo en formato "HH:MM"
   * @returns {number}
   * @private
   */
  _parseTime(timeStr) {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 100 + minutes;
  }

  /**
   * Obtiene el mensaje de estado apropiado
   * @param {string} status - Estado actual
   * @returns {string}
   * @private
   */
  _getStatusMessage(status) {
    const messages = {
      'disconnected': 'Desconectado',
      'connecting': 'Conectando...',
      'qr_received': 'Esperando escaneo QR',
      'authenticated': 'Autenticando...',
      'ready': 'Conectado',
      'auth_failure': 'Error de autenticación',
      'error': 'Error de conexión'
    };
    
    return messages[status] || status;
  }

  /**
   * Inicia el servidor web
   * @returns {Promise<void>}
   */
  async start() {
    return new Promise((resolve, reject) => {
      try {
        this.server.listen(this.port, () => {
          console.log(`🌐 Dashboard web iniciado en http://localhost:${this.port}`);
          // Heartbeat de estado cada minuto
          if (this.statusHeartbeatInterval) clearInterval(this.statusHeartbeatInterval);
          this.statusHeartbeatInterval = setInterval(() => this._broadcastStatus(), 60000);
          resolve();
        });
      } catch (error) {
        console.error('❌ Error iniciando dashboard web:', error);
        reject(error);
      }
    });
  }

  /**
   * Detiene el servidor web
   * @returns {Promise<void>}
   */
  async stop() {
    return new Promise((resolve) => {
      if (this.statusHeartbeatInterval) {
        clearInterval(this.statusHeartbeatInterval);
        this.statusHeartbeatInterval = null;
      }
      this.server.close(() => {
        console.log('🌐 Dashboard web detenido');
        resolve();
      });
    });
  }

  /**
   * Obtiene información del estado del dashboard
   * @returns {Object}
   */
  getInfo() {
    return {
      port: this.port,
      url: `http://localhost:${this.port}`,
      status: this.connectionStatus,
      connectedClients: this.io.engine.clientsCount
    };
  }
}

module.exports = WebDashboard;