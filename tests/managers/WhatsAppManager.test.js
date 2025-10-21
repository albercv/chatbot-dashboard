/**
 * Tests unitarios para WhatsAppManager
 * Cobertura de inicialización, eventos, reconexión y manejo de errores
 */

const WhatsAppManager = require('../../src/managers/WhatsAppManager');
const MessageManager = require('../../src/managers/MessageManager');

// Mock de whatsapp-web.js
jest.mock('whatsapp-web.js', () => ({
  Client: jest.fn(),
  LocalAuth: jest.fn()
}));

// Mock de qrcode-terminal
jest.mock('qrcode-terminal', () => ({
  generate: jest.fn()
}));

// Mock de MessageManager
jest.mock('../../src/managers/MessageManager');

// Mock de config
jest.mock('../../src/config/config', () => global.mockConfig);

describe('WhatsAppManager', () => {
  let whatsappManager;
  let mockClient;
  let mockMessageManager;

  beforeEach(() => {
    // Limpiar mocks
    jest.clearAllMocks();
    
    // Mock de child_process antes que cualquier otra cosa
    const mockExecSync = jest.fn().mockImplementation((command) => {
      if (command.includes('which chromium')) {
        return '/usr/bin/chromium\n';
      }
      return '';
    });
    
    require('child_process').execSync = mockExecSync;
    
    // Mock del cliente de WhatsApp
    mockClient = {
      on: jest.fn(),
      initialize: jest.fn().mockResolvedValue(),
      destroy: jest.fn().mockResolvedValue(),
      getState: jest.fn().mockReturnValue('CONNECTED'),
      sendMessage: jest.fn(),
      info: { wid: { user: '1234567890' } }
    };
    
    const { Client } = require('whatsapp-web.js');
    Client.mockImplementation(() => mockClient);
    
    // Mock del MessageManager
    mockMessageManager = {
      processMessage: jest.fn().mockResolvedValue('Respuesta procesada'),
      getStats: jest.fn().mockReturnValue({
        messagesProcessed: 0,
        errorsCount: 0,
        startTime: new Date()
      })
    };
    MessageManager.mockImplementation(() => mockMessageManager);
    
    whatsappManager = new WhatsAppManager();
  });

  describe('Constructor', () => {
    it('debería inicializar correctamente', () => {
      expect(whatsappManager).toBeDefined();
      expect(whatsappManager.client).toBeDefined();
      expect(whatsappManager.messageManager).toBeDefined();
      expect(whatsappManager.isReady).toBe(false);
      expect(whatsappManager.reconnectAttempts).toBe(0);
    });
  });

  describe('initialize', () => {
    it('debería inicializar correctamente', async () => {
       await whatsappManager.initialize();
       
       expect(mockClient.initialize).toHaveBeenCalled();
     });

    it('debería manejar errores de inicialización', async () => {
      mockClient.initialize.mockRejectedValue(new Error('Error de inicialización'));
      
      await expect(whatsappManager.initialize()).rejects.toThrow('Error de inicialización');
    });
  });

  describe('Event Handlers', () => {
    beforeEach(async () => {
      await whatsappManager.initialize();
    });

    it('debería manejar evento QR', () => {
      const qrHandler = mockClient.on.mock.calls.find(call => call[0] === 'qr')[1];
      const qrcode = require('qrcode-terminal');
      
      qrHandler('test-qr-code');
      
      expect(qrcode.generate).toHaveBeenCalledWith('test-qr-code', { small: true });
    });

    it('debería manejar evento ready', () => {
      const readyHandler = mockClient.on.mock.calls.find(call => call[0] === 'ready')[1];
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      readyHandler();
      
      expect(whatsappManager.isReady).toBe(true);
      expect(whatsappManager.reconnectAttempts).toBe(0);
      expect(consoleSpy).toHaveBeenCalledWith('✅ Cliente WhatsApp listo y conectado.');
      
      consoleSpy.mockRestore();
    });

    it('debería manejar evento message', async () => {
      const messageHandler = mockClient.on.mock.calls.find(call => call[0] === 'message')[1];
      const mockMessage = {
        body: 'test message',
        from: 'user123',
        reply: jest.fn().mockResolvedValue()
      };
      
      await messageHandler(mockMessage);
      
      expect(mockMessageManager.processMessage).toHaveBeenCalledWith(mockMessage);
      expect(mockMessage.reply).toHaveBeenCalledWith('Respuesta procesada');
    });
  });

  describe('shutdown', () => {
     it('debería cerrar el cliente correctamente', async () => {
       whatsappManager.client = mockClient;
       
       await whatsappManager.shutdown();
       
       expect(mockClient.destroy).toHaveBeenCalled();
     });

     it('debería manejar errores durante el cierre', async () => {
       const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
       
       whatsappManager.client = mockClient;
       mockClient.destroy.mockRejectedValue(new Error('Error de cierre'));
       
       await whatsappManager.shutdown();
       
       expect(consoleSpy).toHaveBeenCalledWith('❌ Error cerrando conexión:', 'Error de cierre');
       
       consoleSpy.mockRestore();
     });
   });

  describe('getStatus', () => {
     it('debería retornar el estado correcto', () => {
        whatsappManager.isReady = true;
        whatsappManager.client = mockClient;
        
        const status = whatsappManager.getStatus();
        
        expect(status).toEqual({
          isReady: true,
          reconnectAttempts: 0,
          messageStats: {
            messagesProcessed: 0,
            errorsCount: 0,
            startTime: expect.any(Date)
          },
          clientInfo: { wid: { user: '1234567890' } }
        });
      });

     it('debería manejar cliente no conectado', () => {
       whatsappManager.isReady = false;
       whatsappManager.client = null;
       
       const status = whatsappManager.getStatus();
       
       expect(status).toEqual({
         isReady: false,
         reconnectAttempts: 0,
         messageStats: {
           messagesProcessed: 0,
           errorsCount: 0,
           startTime: expect.any(Date)
         },
         clientInfo: null
       });
     });
   });
});