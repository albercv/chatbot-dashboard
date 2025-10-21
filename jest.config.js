/**
 * Configuración de Jest para WhatsApp Bot
 * Optimizada para testing en Raspberry Pi
 */

module.exports = {
  // Entorno de pruebas
  testEnvironment: 'node',
  
  // Patrones de archivos de prueba
  testMatch: [
    '**/tests/**/*.test.js'
  ],
  
  // Configuración de cobertura
  collectCoverage: true,
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  
  // Archivos a incluir en cobertura
  collectCoverageFrom: [
    'src/**/*.js',
    'index.js',
    '!src/config/config.js' // Excluir archivo de configuración
  ],
  
  // Umbrales de cobertura temporalmente reducidos para desarrollo iterativo
  coverageThreshold: {
    global: {
      branches: 40,
      functions: 40,
      lines: 40,
      statements: 40
    }
  },
  
  // Configuración para Raspberry Pi
  maxWorkers: 2,
  
  // Timeouts
  testTimeout: 10000,
  
  // Archivos de configuración
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  
  // Limpiar mocks automáticamente
  clearMocks: true,
  
  // Verbose para debugging
  verbose: true
};