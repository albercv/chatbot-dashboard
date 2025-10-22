/**
 * Configuración centralizada del bot de WhatsApp
 * Optimizada para Raspberry Pi con valores por defecto seguros
 */

const config = {
  // Configuración de WhatsApp Web
  whatsapp: {
    clientId: process.env.WHATSAPP_CLIENT_ID || 'whatsapp-bot-rpi',
    authPath: process.env.WHATSAPP_AUTH_PATH || '.wwebjs_auth',
    maxRetries: parseInt(process.env.WHATSAPP_MAX_RETRIES || '5', 10),
    authMode: process.env.WHATSAPP_AUTH_MODE || 'local', // 'local' | 'remote'
    remote: {
      table: process.env.WHATSAPP_REMOTE_TABLE || 'wsp_sessions'
    }
  },

  // Configuración de Puppeteer
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-zygote',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding'
    ]
  },

  // Configuración de la API externa
  api: {
    baseUrl: process.env.API_BASE_URL || 'https://api.evolve2digital.com',
    timeout: parseInt(process.env.API_TIMEOUT || '10000', 10),
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'WhatsApp-Bot-RPI/1.0.0'
    }
  },

  // Configuración de respuestas por defecto
  responses: {
    default: '', // sin saludo genérico
    error: '❌ Ha ocurrido un error. Intenta de nuevo más tarde.',
    processing: '⏳ Procesando tu solicitud...'
  },

  // Configuración del dashboard
  dashboard: {
    port: process.env.DASHBOARD_PORT || 3001,
    host: process.env.DASHBOARD_HOST || 'localhost',
    enabled: process.env.DASHBOARD_ENABLED !== 'false'
  },

  // Usuario administrador (solo él puede ver respuestas de comandos del sistema)
  admin: {
    // Ejemplo: '34676449433@c.us'
    number: process.env.ADMIN_NUMBER || '34676449433@c.us'
  },

  // Configuración de horarios comerciales
  businessHours: {
    enabled: process.env.BUSINESS_HOURS_ENABLED !== 'false',
    timezone: process.env.TIMEZONE || 'America/Mexico_City',
    schedule: {
      monday: { start: '09:00', end: '18:00', enabled: true },
      tuesday: { start: '09:00', end: '18:00', enabled: true },
      wednesday: { start: '09:00', end: '18:00', enabled: true },
      thursday: { start: '09:00', end: '18:00', enabled: true },
      friday: { start: '09:00', end: '18:00', enabled: true },
      saturday: { start: '09:00', end: '14:00', enabled: true },
      sunday: { start: '10:00', end: '14:00', enabled: false }
    },
    outOfHoursMessage: '🕐 Gracias por tu mensaje. Nuestro horario de atención es de lunes a viernes de 9:00 AM a 6:00 PM y sábados de 9:00 AM a 2:00 PM. Te responderemos en cuanto estemos disponibles.'
  }
};

module.exports = config;