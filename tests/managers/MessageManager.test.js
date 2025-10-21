/**
 * Tests unitarios para MessageManager y sus estrategias
 * Cobertura de procesamiento de mensajes, estrategias y manejo de errores
 */

const MessageManager = require('../../src/managers/MessageManager');
const ApiService = require('../../src/services/ApiService');

// Mock de ApiService
jest.mock('../../src/services/ApiService');

// Mock de config
jest.mock('../../src/config/config', () => global.mockConfig);

describe('MessageManager', () => {
  let messageManager;

  beforeEach(() => {
    // Limpiar mocks
    jest.clearAllMocks();
    
    messageManager = new MessageManager();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Constructor', () => {
    test('debe inicializar con estrategias correctas', () => {
      expect(messageManager.strategies).toHaveLength(3);
      expect(messageManager.messageCount).toBe(0);
      expect(messageManager.startTime).toBeDefined();
    });
  });

  describe('processMessage()', () => {
    test('debe procesar mensaje de saludo correctamente', async () => {
      const message = global.createMockMessage('hola', '1234567890@c.us');
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toContain('¡Hola! 👋');
      expect(messageManager.messageCount).toBe(1);
    });

    test('debe procesar comando /status', async () => {
      const message = global.createMockMessage('/status');
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toContain('📊 Estado del Sistema:');
      expect(result).toContain('Tiempo activo:');
      expect(result).toContain('Memoria:');
    });

    test('debe procesar comando /help', async () => {
      const message = global.createMockMessage('/help');
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toContain('🤖 Comandos disponibles:');
      expect(result).toContain('/status');
      expect(result).toContain('/ping');
    });

    test('debe procesar comando /ping', async () => {
      const message = global.createMockMessage('/ping');
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toBe('🏓 Pong! Bot funcionando correctamente');
    });

    test('debe manejar comando desconocido', async () => {
      const message = global.createMockMessage('/unknown');
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toContain('❓ Comando no reconocido');
    });

    test('debe usar estrategia por defecto para mensajes normales', async () => {
      const message = global.createMockMessage('mensaje normal');
      
      // Mock del ApiService
      ApiService.processMessage = jest.fn().mockResolvedValue('API response');
      
      const result = await messageManager.processMessage(message);
      
      expect(ApiService.processMessage).toHaveBeenCalledWith(
        'mensaje normal',
        '1234567890@c.us'
      );
      expect(result).toBe('API response');
    });

    test('debe manejar errores en procesamiento', async () => {
      const message = global.createMockMessage('test');
      ApiService.processMessage.mockRejectedValue(new Error('API Error'));
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toBe(global.mockConfig.responses.error);
    });

    test('debe incrementar contador de mensajes', async () => {
      const message1 = global.createMockMessage('mensaje 1');
      const message2 = global.createMockMessage('mensaje 2');
      
      await messageManager.processMessage(message1);
      await messageManager.processMessage(message2);
      
      expect(messageManager.messageCount).toBe(2);
    });

    test('debe loggear información del mensaje', async () => {
      const consoleSpy = jest.spyOn(console, 'log');
      const message = global.createMockMessage('test message');
      
      await messageManager.processMessage(message);
      
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('📨 Mensaje #1 de 1234567890@c.us: test message')
      );
    });
  });

  describe('Estrategias', () => {
    describe('GreetingStrategy', () => {
      test('debe detectar saludos en español', async () => {
        const greetings = ['hola', 'buenos días', 'buenas tardes', 'buenas noches'];
        
        for (const greeting of greetings) {
          const message = global.createMockMessage(greeting);
          const result = await messageManager.processMessage(message);
          expect(result).toContain('¡Hola! 👋');
        }
      });

      test('debe detectar saludos en inglés', async () => {
        const greetings = ['hello', 'hi'];
        
        for (const greeting of greetings) {
          const message = global.createMockMessage(greeting);
          const result = await messageManager.processMessage(message);
          expect(result).toContain('¡Hola! 👋');
        }
      });

      test('debe ser case insensitive', async () => {
        const message = global.createMockMessage('HOLA');
        const result = await messageManager.processMessage(message);
        expect(result).toContain('¡Hola! 👋');
      });
    });

    describe('SystemCommandStrategy', () => {
      test('debe detectar comandos que empiecen con /', async () => {
        const commands = ['/status', '/help', '/ping', '/unknown'];
        
        for (const command of commands) {
          const message = global.createMockMessage(command);
          const result = await messageManager.processMessage(message);
          expect(result).toBeDefined();
        }
      });

      test('debe generar estado del sistema correctamente', async () => {
        const message = global.createMockMessage('/status');
        const result = await messageManager.processMessage(message);
        
        expect(result).toMatch(/⏱️ Tiempo activo: \d+ minutos/);
        expect(result).toMatch(/💾 Memoria: \d+MB/);
        expect(result).toContain('🤖 Estado: Operativo');
      });
    });

    describe('DefaultStrategy', () => {
      test('debe procesar cualquier mensaje', async () => {
        const message = global.createMockMessage('cualquier mensaje');
        
        const result = await messageManager.processMessage(message);
        
        expect(ApiService.processMessage).toHaveBeenCalled();
        expect(result).toBe('API response');
      });

      test('debe manejar errores de API', async () => {
        const message = global.createMockMessage('test');
        ApiService.processMessage.mockRejectedValue(new Error('API Error'));
        
        const result = await messageManager.processMessage(message);
        
        expect(result).toBe(global.mockConfig.responses.error);
      });
    });
  });

  describe('getStats()', () => {
    test('debe retornar estadísticas correctas', async () => {
      // Esperar un poco para que haya uptime
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Procesar algunos mensajes
      await messageManager.processMessage(global.createMockMessage('test1'));
      await messageManager.processMessage(global.createMockMessage('test2'));
      
      const stats = messageManager.getStats();
      
      expect(stats.messagesProcessed).toBe(2);
      expect(stats.uptimeMs).toBeGreaterThan(0);
      expect(stats.uptimeMinutes).toBeGreaterThanOrEqual(0);
      expect(stats.averageMessagesPerMinute).toBeGreaterThanOrEqual(0);
    });

    test('debe calcular promedio de mensajes por minuto', async () => {
      // Simular tiempo transcurrido
      const originalStartTime = messageManager.startTime;
      messageManager.startTime = Date.now() - 60000; // 1 minuto atrás
      
      await messageManager.processMessage(global.createMockMessage('test'));
      
      const stats = messageManager.getStats();
      
      expect(stats.averageMessagesPerMinute).toBeCloseTo(1, 0);
      
      messageManager.startTime = originalStartTime;
    });
  });

  describe('resetStats()', () => {
    test('debe reiniciar estadísticas correctamente', async () => {
      // Procesar algunos mensajes
      await messageManager.processMessage(global.createMockMessage('test1'));
      await messageManager.processMessage(global.createMockMessage('test2'));
      
      expect(messageManager.messageCount).toBe(2);
      
      messageManager.resetStats();
      
      expect(messageManager.messageCount).toBe(0);
      expect(messageManager.startTime).toBeDefined();
    });

    test('debe loggear el reinicio', () => {
      const consoleSpy = jest.spyOn(console, 'log');
      
      messageManager.resetStats();
      
      expect(consoleSpy).toHaveBeenCalledWith('📊 Estadísticas reiniciadas');
    });
  });

  describe('Casos edge', () => {
    test('debe manejar mensaje sin body', async () => {
      const message = { ...global.createMockMessage(''), body: undefined };
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toBeDefined();
    });

    test('debe manejar mensaje con body null', async () => {
      const message = { ...global.createMockMessage(''), body: null };
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toBeDefined();
    });

    test('debe manejar mensaje null', async () => {
      const result = await messageManager.processMessage(null);
      
      expect(result).toBe(global.mockConfig.responses.error);
    });

    test('debe manejar mensaje undefined', async () => {
      const result = await messageManager.processMessage(undefined);
      
      expect(result).toBe(global.mockConfig.responses.error);
    });

    test('debe manejar errores inesperados', async () => {
      // Simular error en estrategia
      const originalStrategies = messageManager.strategies;
      messageManager.strategies = [];
      
      const result = await messageManager.processMessage(global.createMockMessage('test'));
      
      expect(result).toBe(global.mockConfig.responses.error);
      
      messageManager.strategies = originalStrategies;
    });

    test('debe manejar errores en ApiService correctamente', async () => {
      const message = global.createMockMessage('test mensaje');
      
      // Mock ApiService para que falle
      ApiService.processMessage = jest.fn().mockRejectedValue(new Error('Error inesperado'));
      
      const result = await messageManager.processMessage(message);
      
      expect(result).toBe(global.mockConfig.responses.error);
    });
  });
});