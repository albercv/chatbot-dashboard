/**
 * Servicio para manejar las comunicaciones con la API de Evolve2Digital
 * Implementa patrón Singleton y manejo de errores robusto
 */

const axios = require('axios');
const config = require('../config/config');

class ApiService {
  constructor() {
    if (ApiService.instance) {
      return ApiService.instance;
    }

    this.client = axios.create({
      baseURL: config.api.baseUrl,
      timeout: config.api.timeout,
      headers: config.api.headers
    });

    this._setupInterceptors();
    ApiService.instance = this;
  }

  /**
   * Configura interceptores para logging y manejo de errores
   * @private
   */
  _setupInterceptors() {
    // Request interceptor
    this.client.interceptors.request.use(
      (config) => {
        console.log(`🔄 API Request: ${config.method?.toUpperCase()} ${config.url}`);
        return config;
      },
      (error) => {
        console.error('❌ API Request Error:', error.message);
        return Promise.reject(error);
      }
    );

    // Response interceptor
    this.client.interceptors.response.use(
      (response) => {
        console.log(`✅ API Response: ${response.status} ${response.config.url}`);
        return response;
      },
      (error) => {
        console.error('❌ API Response Error:', error.response?.status, error.message);
        return Promise.reject(error);
      }
    );
  }

  /**
   * Realiza una petición GET a la API
   * @param {string} endpoint - Endpoint de la API
   * @param {Object} params - Parámetros de consulta
   * @returns {Promise<Object>} Respuesta de la API
   */
  async get(endpoint, params = {}) {
    try {
      const response = await this.client.get(endpoint, { params });
      return response.data;
    } catch (error) {
      throw this._handleError(error);
    }
  }

  /**
   * Realiza una petición POST a la API
   * @param {string} endpoint - Endpoint de la API
   * @param {Object} data - Datos a enviar
   * @returns {Promise<Object>} Respuesta de la API
   */
  async post(endpoint, data = {}) {
    try {
      const response = await this.client.post(endpoint, data);
      return response.data;
    } catch (error) {
      throw this._handleError(error);
    }
  }

  /**
   * Procesa un mensaje recibido de WhatsApp
   * @param {string} message - Mensaje recibido
   * @param {string} sender - Número del remitente
   * @returns {Promise<string>} Respuesta procesada
   */
  async processMessage(message, sender) {
    try {
      // Por ahora retorna respuesta por defecto
      // Más adelante se implementará la lógica de la API
      console.log(`📨 Procesando mensaje de ${sender}: ${message}`);
      
      // Simulación de llamada a API (comentado para fase inicial)
      /*
      const response = await this.post('/process-message', {
        message,
        sender,
        timestamp: new Date().toISOString()
      });
      return response.reply || config.responses.default;
      */
      
      return config.responses.default;
    } catch (error) {
      console.error('❌ Error procesando mensaje:', error.message);
      return config.responses.error;
    }
  }

  /**
   * Maneja errores de la API de forma consistente
   * @param {Error} error - Error capturado
   * @returns {Error} Error procesado
   * @private
   */
  _handleError(error) {
    if (error.response) {
      // Error de respuesta del servidor
      const { status, data } = error.response;
      return new Error(`API Error ${status}: ${data.message || 'Unknown error'}`);
    } else if (error.request) {
      // Error de red
      return new Error('Network Error: No response from API');
    } else {
      // Error de configuración
      return new Error(`Request Error: ${error.message}`);
    }
  }

  /**
   * Verifica el estado de la API
   * @returns {Promise<boolean>} True si la API está disponible
   */
  async healthCheck() {
    try {
      await this.get('/health');
      return true;
    } catch (error) {
      console.warn('⚠️ API Health Check failed:', error.message);
      return false;
    }
  }
}

module.exports = new ApiService();