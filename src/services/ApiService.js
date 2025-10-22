/**
 * Servicio para manejar las comunicaciones con la API de Evolve2Digital
 * Implementa patrón Singleton y manejo de errores robusto
 */

const axios = require('axios');
const config = require('../config/config');
// Agregar Scheduler para evitar llamadas fuera de horario
const SchedulerService = require('../services/SchedulerService');
const { DbStorageAdapter, ConfigStorageAdapter } = require('../services/StorageAdapter');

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
    // Inicializar scheduler (usa DB si está configurado)
    const AdapterCls = process.env.DB_HOST ? DbStorageAdapter : ConfigStorageAdapter;
    this.scheduler = new SchedulerService(new AdapterCls());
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
   * @param {string} sessionId - UUID de la conversación
   * @returns {Promise<string>} Respuesta procesada
   */
  async processMessage(message, sender, sessionId) {
    try {
      console.log(`📨 Procesando mensaje de ${sender}: ${message}`);

      // Guard: si está fuera de horario NO llamar a la API
      const within = await this.scheduler.isWithinSchedule();
      if (!within) {
        console.log('🕐 Fuera de horario: se omite llamada a la API');
        return '';
      }

      const payload = {
        messageType: 'USER-CHAT',
        userMessage: message,
        sessionId: sessionId
      };

      // Autenticación básica (override por variables de entorno si existen)
      const username = process.env.API_BASIC_USER || 'e2dWeb';
      const password = process.env.API_BASIC_PASSWORD || 'evolve2digital';

      const response = await this.client.post('/webhook/userMessage', payload, {
        auth: { username, password }
      });

      const data = response.data;

      // Determinar el texto de respuesta considerando arrays y "output"
      let reply = '';
      if (Array.isArray(data)) {
        // Buscar el primer elemento con texto válido
        for (const item of data) {
          if (item && typeof item === 'object') {
            if (typeof item.output === 'string' && item.output.trim()) { reply = item.output; break; }
            if (typeof item.reply === 'string' && item.reply.trim()) { reply = item.reply; break; }
            if (typeof item.response === 'string' && item.response.trim()) { reply = item.response; break; }
            if (typeof item.message === 'string' && item.message.trim()) { reply = item.message; break; }
            if (typeof item.text === 'string' && item.text.trim()) { reply = item.text; break; }
          }
        }
      } else if (data && typeof data === 'object') {
        reply = (typeof data.output === 'string' && data.output.trim())
          || (typeof data.reply === 'string' && data.reply.trim())
          || (typeof data.response === 'string' && data.response.trim())
          || (typeof data.message === 'string' && data.message.trim())
          || (typeof data.text === 'string' && data.text.trim())
          || '';

        // Si hay un objeto anidado en data.data, intentar extraer de ahí
        if (!reply && data.data && typeof data.data === 'object') {
          const nested = data.data;
          reply = (typeof nested.output === 'string' && nested.output.trim())
            || (typeof nested.reply === 'string' && nested.reply.trim())
            || (typeof nested.response === 'string' && nested.response.trim())
            || (typeof nested.message === 'string' && nested.message.trim())
            || (typeof nested.text === 'string' && nested.text.trim())
            || '';
        }
      }

      // No usar mensaje hardcoded por defecto; si no hay texto, no respondemos
      return reply || '';
    } catch (error) {
      console.error('❌ Error procesando mensaje:', error.message);
      // En caso de error (timeout, auth, red), enviar mensaje de error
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
      return new Error(`API Error ${status}: ${data?.message || 'Unknown error'}`);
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