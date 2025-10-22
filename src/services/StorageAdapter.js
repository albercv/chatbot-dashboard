/**
 * StorageAdapter - Abstracción de persistencia para el Scheduler
 * Permite cambiar el backend de almacenamiento sin tocar la lógica de negocio.
 * Implementación actual: ConfigStorageAdapter (en memoria via config)
 * Futuras implementaciones: LocalStorage (frontend), DB (server)
 */

class StorageAdapter {
  /**
   * Guarda el horario en el backend de almacenamiento
   * @param {Object} schedule - Configuración completa del scheduler
   * @returns {Promise<Object>} Horario persistido
   */
  async saveSchedule(schedule) {
    throw new Error('saveSchedule() must be implemented by adapter');
  }

  /**
   * Carga el horario desde el backend de almacenamiento
   * @returns {Promise<Object>} Configuración del scheduler
   */
  async loadSchedule() {
    throw new Error('loadSchedule() must be implemented by adapter');
  }
}

/**
 * ConfigStorageAdapter - Usa el objeto de configuración en memoria
 * Útil en entorno server para mantener la compatibilidad actual.
 */
class ConfigStorageAdapter extends StorageAdapter {
  constructor() {
    super();
    // Import on-demand to avoid circular dependencies
    this.config = require('../config/config');
  }

  async saveSchedule(schedule) {
    // Mezclar la nueva configuración con la existente
    Object.assign(this.config.businessHours, schedule);
    return this.config.businessHours;
  }

  async loadSchedule() {
    return this.config.businessHours;
  }
}

module.exports = { StorageAdapter, ConfigStorageAdapter };