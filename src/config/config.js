/**
 * Configuración centralizada del bot de WhatsApp
 * Optimizada para Raspberry Pi con valores por defecto seguros
 */

const config = {
  // Configuración de WhatsApp Web
  whatsapp: {
    clientId: 'whatsapp-bot-rpi',
    authPath: './.wwebjs_auth',
    sessionTimeout: 30000, // 30 segundos
    maxRetries: 3
  },

  // Configuración de Puppeteer optimizada para Raspberry Pi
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
      '--disable-renderer-backgrounding',
      '--memory-pressure-off'
    ]
  },

  // Configuración de la API externa
  api: {
    baseUrl: 'https://api.evolve2digital.com',
    timeout: 10000, // 10 segundos
    retries: 2,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'WhatsApp-Bot-RPI/1.0.0'
    }
  },

  // Configuración de logging
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    enableConsole: true,
    enableFile: false // Deshabilitado para ahorrar espacio en SD
  },

  // Configuración de respuestas por defecto
  responses: {
    default: '', // Eliminado mensaje hardcoded de "Mensaje recibido"
    error: '❌ Ha ocurrido un error. Intenta de nuevo más tarde.',
    processing: '⏳ Procesando tu solicitud...'
  },

  // Configuración del dashboard web
  dashboard: {
    port: process.env.DASHBOARD_PORT || 3000,
    host: process.env.DASHBOARD_HOST || 'localhost',
    enabled: process.env.DASHBOARD_ENABLED !== 'false'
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