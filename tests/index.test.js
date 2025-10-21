/**
 * Tests de integración para WhatsAppBot (index.js)
 * Cobertura de funcionalidades principales y manejo de errores
 */

const WhatsAppBot = require('../index');
const WhatsAppManager = require('../src/managers/WhatsAppManager');

// Mock de WhatsAppManager
jest.mock('../src/managers/WhatsAppManager');

// Mock de config
jest.mock('../src/config/config', () => global.mockConfig);

describe('WhatsAppBot', () => {
  let bot;
  let mockWhatsAppManager;

  beforeEach(() => {
    mockWhatsAppManager = {
      initialize: jest.fn().mockResolvedValue(true),
      shutdown: jest.fn().mockResolvedValue(true),
      getStatus: jest.fn().mockReturnValue({
        isReady: true,
        reconnectAttempts: 0,
        messageStats: { messagesProcessed: 5 }
      })
    };
    
    WhatsAppManager.mockImplementation(() => mockWhatsAppManager);
    
    bot = new WhatsAppBot();
  });

  afterEach(() => {
    jest.clearAllMocks();
    // Limpiar listeners de proceso
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('SIGTERM');
    process.removeAllListeners('SIGQUIT');
    process.removeAllListeners('uncaughtException');
    process.removeAllListeners('unhandledRejection');
  });

  describe('Constructor', () => {
    test('debe inicializar correctamente', () => {
      expect(bot.whatsappManager).toBeDefined();
      expect(bot.isShuttingDown).toBe(false);
    });

    test('debe crear instancia de WhatsAppManager', () => {
      expect(WhatsAppManager).toHaveBeenCalled();
    });
  });

  describe('start()', () => {
    test('debe iniciar el bot correctamente', async () => {
      const consoleSpy = jest.spyOn(console, 'log');
      
      await bot.start();
      
      expect(mockWhatsAppManager.initialize).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith('🤖 Iniciando WhatsApp Bot para Raspberry Pi...');
      expect(consoleSpy).toHaveBeenCalledWith('🚀 Bot iniciado correctamente');
    });

    test('debe configurar manejadores de señales', async () => {
      const processOnSpy = jest.spyOn(process, 'on');
      
      await bot.start();
      
      expect(processOnSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function));
      expect(processOnSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
      expect(processOnSpy).toHaveBeenCalledWith('SIGQUIT', expect.any(Function));
      expect(processOnSpy).toHaveBeenCalledWith('uncaughtException', expect.any(Function));
      expect(processOnSpy).toHaveBeenCalledWith('unhandledRejection', expect.any(Function));
    });

    test('debe manejar errores de inicialización', async () => {
      const error = new Error('Initialization failed');
      mockWhatsAppManager.initialize.mockRejectedValue(error);
      
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      await bot.start();
      
      expect(consoleErrorSpy).toHaveBeenCalledWith('❌ Error iniciando el bot:', error.message);
      expect(processExitSpy).toHaveBeenCalledWith(1);
      
      processExitSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    test('debe loggear configuración', async () => {
      const consoleSpy = jest.spyOn(console, 'log');
      
      await bot.start();
      
      expect(consoleSpy).toHaveBeenCalledWith(
        `📋 Configuración: ${global.mockConfig.whatsapp.clientId}`
      );
    });
  });

  describe('shutdown()', () => {
    test('debe cerrar el bot correctamente', async () => {
      const consoleSpy = jest.spyOn(console, 'log');
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      await bot.shutdown();
      
      expect(mockWhatsAppManager.shutdown).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith('🔄 Cerrando WhatsApp Bot...');
      expect(consoleSpy).toHaveBeenCalledWith('✅ Bot cerrado correctamente');
      expect(processExitSpy).toHaveBeenCalledWith(0);
      expect(bot.isShuttingDown).toBe(true);
      
      processExitSpy.mockRestore();
    });

    test('debe prevenir múltiples llamadas a shutdown', async () => {
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      // Primera llamada
      const promise1 = bot.shutdown();
      // Segunda llamada inmediata
      const promise2 = bot.shutdown();
      
      await Promise.all([promise1, promise2]);
      
      expect(mockWhatsAppManager.shutdown).toHaveBeenCalledTimes(1);
      
      processExitSpy.mockRestore();
    });

    test('debe manejar errores en shutdown', async () => {
      const error = new Error('Shutdown failed');
      mockWhatsAppManager.shutdown.mockRejectedValue(error);
      
      const consoleErrorSpy = jest.spyOn(console, 'error');
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      await bot.shutdown();
      
      expect(consoleErrorSpy).toHaveBeenCalledWith('❌ Error cerrando el bot:', error.message);
      expect(processExitSpy).toHaveBeenCalledWith(1);
      
      processExitSpy.mockRestore();
    });
  });

  describe('getStatus()', () => {
    test('debe retornar estado completo del bot', () => {
      const status = bot.getStatus();
      
      expect(status).toHaveProperty('isRunning');
      expect(status).toHaveProperty('whatsapp');
      expect(status).toHaveProperty('uptime');
      expect(status).toHaveProperty('memory');
      expect(status).toHaveProperty('version');
      
      expect(status.isRunning).toBe(true);
      expect(mockWhatsAppManager.getStatus).toHaveBeenCalled();
    });

    test('debe reflejar estado de shutdown', async () => {
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      // Iniciar shutdown pero no completarlo
      bot.isShuttingDown = true;
      
      const status = bot.getStatus();
      
      expect(status.isRunning).toBe(false);
      
      processExitSpy.mockRestore();
    });

    test('debe incluir información de memoria y uptime', () => {
      const status = bot.getStatus();
      
      expect(status.uptime).toBeGreaterThanOrEqual(0);
      expect(status.memory).toHaveProperty('heapUsed');
      expect(status.memory).toHaveProperty('heapTotal');
    });
  });

  describe('Manejadores de señales', () => {
    test('debe manejar SIGINT correctamente', async () => {
      const shutdownSpy = jest.spyOn(bot, 'shutdown').mockResolvedValue();
      
      await bot.start();
      
      // Simular SIGINT
      process.emit('SIGINT');
      
      // Esperar a que se procese la señal
      await new Promise(resolve => setTimeout(resolve, 10));
      
      expect(shutdownSpy).toHaveBeenCalled();
      
      shutdownSpy.mockRestore();
    });

    test('debe manejar SIGTERM correctamente', async () => {
      const shutdownSpy = jest.spyOn(bot, 'shutdown').mockResolvedValue();
      
      await bot.start();
      
      // Simular SIGTERM
      process.emit('SIGTERM');
      
      // Esperar a que se procese la señal
      await new Promise(resolve => setTimeout(resolve, 10));
      
      expect(shutdownSpy).toHaveBeenCalled();
      
      shutdownSpy.mockRestore();
    });

    test('debe manejar errores no capturados', async () => {
      const shutdownSpy = jest.spyOn(bot, 'shutdown').mockResolvedValue();
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      await bot.start();
      
      const testError = new Error('Test uncaught exception');
      
      // Simular error no capturado
      process.emit('uncaughtException', testError);
      
      // Esperar a que se procese
      await new Promise(resolve => setTimeout(resolve, 10));
      
      expect(consoleErrorSpy).toHaveBeenCalledWith('❌ Error no capturado:', testError);
      expect(shutdownSpy).toHaveBeenCalled();
      
      shutdownSpy.mockRestore();
      consoleErrorSpy.mockRestore();
      processExitSpy.mockRestore();
    });

    test('debe manejar promesas rechazadas', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      
      await bot.start();
      
      const testReason = 'Test rejection reason';
      const testPromise = Promise.reject(testReason);
      
      // Prevenir que la promesa rechazada cause un error en el test
      testPromise.catch(() => {});
      
      // Simular promesa rechazada no manejada
      process.emit('unhandledRejection', testReason, testPromise);
      
      // Esperar a que se procese
      await new Promise(resolve => setTimeout(resolve, 10));
      
      expect(consoleErrorSpy).toHaveBeenCalledWith('❌ Promesa rechazada no manejada:', testReason);
      expect(consoleErrorSpy).toHaveBeenCalledWith('En promesa:', testPromise);
      
      consoleErrorSpy.mockRestore();
    });
  });

  describe('Casos edge', () => {
    test('debe manejar múltiples señales simultáneas', async () => {
      const shutdownSpy = jest.spyOn(bot, 'shutdown');
      const processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      
      // Mock del shutdown para que no llame a process.exit
      shutdownSpy.mockImplementation(async () => {
        if (bot.isShuttingDown) return;
        bot.isShuttingDown = true;
        console.log('🔄 Cerrando WhatsApp Bot...');
        await bot.whatsappManager.shutdown();
        console.log('✅ Bot cerrado correctamente');
      });
      
      await bot.start();
      
      // Simular múltiples señales de forma secuencial
      process.emit('SIGINT');
      await new Promise(resolve => setTimeout(resolve, 10));
      
      process.emit('SIGTERM');
      await new Promise(resolve => setTimeout(resolve, 10));
      
      process.emit('SIGQUIT');
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Solo debe llamarse una vez debido a isShuttingDown
      expect(shutdownSpy).toHaveBeenCalledTimes(1);
      
      shutdownSpy.mockRestore();
      processExitSpy.mockRestore();
    });
  });
});