/**
 * Tests unitarios para ApiService
 * Cobertura de Singleton, configuración, métodos HTTP y manejo de errores
 */

const ApiService = require('../../src/services/ApiService');
const axios = require('axios');

// Mock de config
jest.mock('../../src/config/config', () => global.mockConfig);

describe('ApiService', () => {
  let mockAxiosInstance;

  beforeEach(() => {
    // Mock de axios instance
    mockAxiosInstance = {
      get: jest.fn(),
      post: jest.fn(),
      interceptors: {
        request: { use: jest.fn() },
        response: { use: jest.fn() }
      }
    };

    axios.create.mockReturnValue(mockAxiosInstance);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Singleton Pattern', () => {
    test('debe ser una instancia singleton', () => {
      expect(ApiService).toBeDefined();
      expect(typeof ApiService).toBe('object');
    });

    test('debe tener configuración de axios', () => {
      expect(axios.create).toHaveBeenCalledWith({
        baseURL: global.mockConfig.api.baseUrl,
        timeout: global.mockConfig.api.timeout,
        headers: global.mockConfig.api.headers
      });
    });

    test('debe configurar interceptores', () => {
      expect(mockAxiosInstance.interceptors.request.use).toHaveBeenCalled();
      expect(mockAxiosInstance.interceptors.response.use).toHaveBeenCalled();
    });
  });

  describe('get()', () => {
    test('debe realizar petición GET exitosa', async () => {
      const mockResponse = { data: { message: 'success' } };
      mockAxiosInstance.get.mockResolvedValue(mockResponse);

      const result = await ApiService.get('/test', { param: 'value' });

      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/test', { 
        params: { param: 'value' } 
      });
      expect(result).toEqual(mockResponse.data);
    });

    test('debe manejar errores de petición GET', async () => {
      const mockError = new Error('Network error');
      mockAxiosInstance.get.mockRejectedValue(mockError);

      await expect(ApiService.get('/test')).rejects.toThrow('Request Error: Network error');
    });

    test('debe manejar errores de respuesta del servidor', async () => {
      const mockError = {
        response: {
          status: 404,
          data: { message: 'Not found' }
        }
      };
      mockAxiosInstance.get.mockRejectedValue(mockError);

      await expect(ApiService.get('/test')).rejects.toThrow('API Error 404: Not found');
    });

    test('debe manejar errores de red', async () => {
      const mockError = {
        request: {}
      };
      mockAxiosInstance.get.mockRejectedValue(mockError);

      await expect(ApiService.get('/test')).rejects.toThrow('Network Error: No response from API');
    });
  });

  describe('post()', () => {
    test('debe realizar petición POST correctamente', async () => {
      const mockResponse = { data: { id: 1, message: 'created' } };
      mockAxiosInstance.post.mockResolvedValue(mockResponse);

      const result = await ApiService.post('/create', { name: 'test' });

      expect(mockAxiosInstance.post).toHaveBeenCalledWith('/create', { name: 'test' });
      expect(result).toEqual(mockResponse.data);
    });

    test('debe manejar errores en POST', async () => {
      const error = new Error('Validation error');
      mockAxiosInstance.post.mockRejectedValue(error);

      await expect(ApiService.post('/create', {})).rejects.toThrow('Validation error');
    });

    test('debe usar data por defecto', async () => {
      const mockResponse = { data: { message: 'success' } };
      mockAxiosInstance.post.mockResolvedValue(mockResponse);

      await ApiService.post('/create');

      expect(mockAxiosInstance.post).toHaveBeenCalledWith('/create', {});
    });
  });

  describe('processMessage()', () => {
    test('debe procesar mensaje correctamente', async () => {
      const mockResponse = { data: { response: 'Processed successfully' } };
      mockAxiosInstance.post.mockResolvedValue(mockResponse);

      const result = await ApiService.processMessage('Hello', '1234567890');

      expect(mockAxiosInstance.post).toHaveBeenCalledWith('/messages/process', {
        message: 'Hello',
        sender: '1234567890',
        timestamp: expect.any(String)
      });
      expect(result).toBe('Processed successfully');
    });

    test('debe retornar respuesta por defecto en caso de error', async () => {
      const error = new Error('API Error');
      mockAxiosInstance.post.mockRejectedValue(error);

      const result = await ApiService.processMessage('Hello', '1234567890');

      expect(result).toBe(global.mockConfig.responses.default);
    });

    test('debe manejar respuesta sin data', async () => {
      const mockResponse = { data: null };
      mockAxiosInstance.post.mockResolvedValue(mockResponse);

      const result = await ApiService.processMessage('Hello', '1234567890');

      expect(result).toBe(global.mockConfig.responses.default);
    });

    test('debe incluir timestamp en la petición', async () => {
      const mockResponse = { data: { response: 'OK' } };
      mockAxiosInstance.post.mockResolvedValue(mockResponse);

      await ApiService.processMessage('Test', '123');

      const callArgs = mockAxiosInstance.post.mock.calls[0][1];
      expect(callArgs.timestamp).toBeDefined();
      expect(typeof callArgs.timestamp).toBe('string');
    });
  });

  describe('healthCheck()', () => {
    test('debe retornar true cuando la API está disponible', async () => {
      mockAxiosInstance.get.mockResolvedValue({ data: { status: 'ok' } });

      const result = await ApiService.healthCheck();

      expect(result).toBe(true);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/health');
    });

    test('debe retornar false cuando la API no está disponible', async () => {
      const error = new Error('Connection failed');
      mockAxiosInstance.get.mockRejectedValue(error);
      const consoleWarnSpy = jest.spyOn(console, 'warn');

      const result = await ApiService.healthCheck();

      expect(result).toBe(false);
      expect(consoleWarnSpy).toHaveBeenCalledWith('⚠️ API Health Check falló:', error.message);
    });
  });

  describe('_handleError()', () => {
    test('debe manejar errores de respuesta HTTP', () => {
      const error = {
        response: {
          status: 500,
          data: { message: 'Internal server error' }
        }
      };

      const result = ApiService._handleError(error);

      expect(result.message).toBe('API Error 500: Internal server error');
      expect(result.type).toBe('API_ERROR');
    });

    test('debe manejar errores sin mensaje específico', () => {
      const error = {
        response: {
          status: 400,
          data: {}
        }
      };

      const result = ApiService._handleError(error);

      expect(result.message).toBe('API Error 400: Unknown error');
      expect(result.type).toBe('API_ERROR');
    });

    test('debe manejar errores de red', () => {
      const error = {
        request: {}
      };

      const result = ApiService._handleError(error);

      expect(result.message).toBe('Network Error: No response from API');
      expect(result.type).toBe('NETWORK_ERROR');
    });

    test('debe manejar errores de configuración', () => {
      const error = {
        message: 'Invalid configuration'
      };

      const result = ApiService._handleError(error);

      expect(result.message).toBe('Request Error: Invalid configuration');
      expect(result.type).toBe('REQUEST_ERROR');
    });
  });
});