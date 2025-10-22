/**
 * WhatsApp Bot para Raspberry Pi
 * Punto de entrada principal de la aplicación
 * Implementa arquitectura limpia con separación de responsabilidades
 */

// Cargar variables de entorno desde .env.local antes de importar otros módulos
const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });

const WhatsAppManager = require('./src/managers/WhatsAppManager');
const WebDashboard = require('./src/dashboard/WebDashboard');
const config = require('./src/config/config');

class WhatsAppBot {
  constructor() {
    this.whatsappManager = new WhatsAppManager();
    this.webDashboard = null;
    this.isShuttingDown = false;
  }

  /**
   * Inicia el bot de WhatsApp
   * @returns {Promise<void>}
   */
  async start() {
    try {
      console.log('🤖 Iniciando WhatsApp Bot para Raspberry Pi...');
      console.log(`📋 Configuración: ${config.whatsapp.clientId}`);
      console.log(`🔧 Dashboard habilitado: ${config.dashboard.enabled}`);
      console.log(`🌐 Puerto del dashboard: ${config.dashboard.port}`);
      
      // Configurar manejadores de señales del sistema
      this._setupSignalHandlers();
      
      // Inicializar dashboard web si está habilitado
      if (config.dashboard.enabled) {
        console.log('📊 Inicializando dashboard web...');
        this.webDashboard = new WebDashboard(this.whatsappManager);
        await this.webDashboard.start();
        console.log(`🌐 Dashboard web disponible en: http://${config.dashboard.host}:${config.dashboard.port}`);
      } else {
        console.log('📊 Dashboard web deshabilitado');
      }
      
      // Inicializar WhatsApp Manager
      console.log('📱 Inicializando WhatsApp Manager...');
      await this.whatsappManager.initialize();
      
      console.log('🚀 Bot iniciado correctamente');
      console.log('📱 Esperando mensajes...');
      
    } catch (error) {
      console.error('❌ Error iniciando el bot:', error.message);
      // No finalizar el proceso: mantener dashboard activo para permitir reconexión desde UI
      console.error('ℹ️ El dashboard seguirá activo. Puedes usar "Intentar reconectar" para reiniciar la conexión y generar un nuevo QR.');
      // Opcional: actualizar estado en dashboard si existe
      if (this.webDashboard) {
        this.webDashboard.connectionStatus = 'disconnected';
        this.webDashboard._broadcastStatus();
      }
      // No llamar a process.exit(1)
    }
  }

  /**
   * Configura manejadores para señales del sistema
   * Permite cierre limpio del bot
   * @private
   */
  _setupSignalHandlers() {
    const signals = ['SIGINT', 'SIGTERM', 'SIGQUIT'];
    
    signals.forEach(signal => {
      process.on(signal, async () => {
        if (this.isShuttingDown) return;
        
        console.log(`\n🔄 Recibida señal ${signal}. Cerrando bot...`);
        await this.shutdown();
      });
    });

    // Manejar errores no capturados
    process.on('uncaughtException', (error) => {
      console.error('❌ Error no capturado:', error);
      this.shutdown().then(() => process.exit(1));
    });

    process.on('unhandledRejection', (reason, promise) => {
      console.error('❌ Promesa rechazada no manejada:', reason);
      console.error('En promesa:', promise);
    });
  }

  /**
   * Cierra el bot de forma limpia
   * @returns {Promise<void>}
   */
  async shutdown() {
    if (this.isShuttingDown) return;
    
    this.isShuttingDown = true;
    
    try {
      console.log('🔄 Cerrando WhatsApp Bot...');
      
      // Cerrar dashboard web
      if (this.webDashboard) {
        await this.webDashboard.stop();
        console.log('🌐 Dashboard web cerrado');
      }
      
      // Cerrar conexión de WhatsApp
      await this.whatsappManager.shutdown();
      
      console.log('✅ Bot cerrado correctamente');
      process.exit(0);
      
    } catch (error) {
      console.error('❌ Error cerrando el bot:', error.message);
      process.exit(1);
    }
  }

  /**
   * Obtiene el estado actual del bot
   * @returns {Object} Estado del bot
   */
  getStatus() {
    return {
      isRunning: !this.isShuttingDown,
      whatsapp: this.whatsappManager.getStatus(),
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      version: require('./package.json').version
    };
  }
}

// Crear e iniciar el bot
const bot = new WhatsAppBot();

// Iniciar el bot si este archivo se ejecuta directamente
if (require.main === module) {
  bot.start().catch(error => {
    console.error('❌ Error fatal:', error.message);
    process.exit(1);
  });
}

module.exports = WhatsAppBot;