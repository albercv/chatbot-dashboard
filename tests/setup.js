/**
 * Setup global para tests de Jest
 * Configuración común para todos los tests
 */

// Configurar timeouts globales
jest.setTimeout(30000);

// Mock de console para tests más limpios
const originalConsole = global.console;

beforeAll(() => {
  // Silenciar logs durante tests a menos que se especifique lo contrario
  if (!process.env.VERBOSE_TESTS) {
    global.console = {
      ...originalConsole,
      log: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn()
    };
  }
});

afterAll(() => {
  // Restaurar console original
  global.console = originalConsole;
});

// Configuración global para mocks
global.mockConfig = {
  whatsapp: {
    clientId: 'test-client',
    authPath: './test-auth',
    sessionTimeout: 5000,
    maxRetries: 1
  },
  api: {
    baseUrl: 'https://api.test.com',
    timeout: 5000,
    retries: 1
  },
  responses: {
    default: 'Test response',
    error: 'Test error',
    processing: 'Test processing'
  }
};

// Helper para crear mocks de mensajes de WhatsApp
global.createMockMessage = (body, from = '1234567890@c.us', fromMe = false) => ({
  body,
  from,
  fromMe,
  reply: jest.fn().mockResolvedValue(true),
  timestamp: Date.now(),
  id: {
    id: 'test-message-id',
    fromMe,
    remote: from
  }
});

// Helper para crear mocks de cliente WhatsApp
global.createMockClient = () => ({
  initialize: jest.fn().mockResolvedValue(true),
  destroy: jest.fn().mockResolvedValue(true),
  sendMessage: jest.fn().mockResolvedValue(true),
  on: jest.fn(),
  info: {
    wid: { user: 'test-user' }
  }
});

// Mock global de axios
const mockAxios = {
  create: jest.fn(() => ({
    get: jest.fn(),
    post: jest.fn(),
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() }
    }
  })),
  get: jest.fn(),
  post: jest.fn(),
  interceptors: {
    request: { use: jest.fn() },
    response: { use: jest.fn() }
  }
};

jest.mock('axios', () => mockAxios);

// Mock global de child_process
const mockExecSync = jest.fn().mockImplementation((command) => {
  if (command.includes('which chromium')) {
    return '/usr/bin/chromium\n';
  }
  return '';
});

jest.mock('child_process', () => ({
  execSync: mockExecSync
}));

// Mock global de whatsapp-web.js
jest.mock('whatsapp-web.js', () => ({
  Client: jest.fn().mockImplementation(() => ({
    initialize: jest.fn(),
    on: jest.fn(),
    destroy: jest.fn(),
    sendMessage: jest.fn(),
    info: { wid: { user: '1234567890' } }
  })),
  LocalAuth: jest.fn()
}));

// Mock global de qrcode-terminal
jest.mock('qrcode-terminal', () => ({
  generate: jest.fn()
}));

// Limpiar mocks después de cada test
afterEach(() => {
  jest.clearAllMocks();
});