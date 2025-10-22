/**
 * SchedulerService - Lógica de tiempo y validación de horario
 * Depende de un StorageAdapter para cargar/guardar la configuración.
 * Métodos:
 * - saveSchedule(schedule)
 * - loadSchedule()
 * - isWithinSchedule(date?)
 * - getMessageForCurrentTime(date?)
 */

class SchedulerService {
  /**
   * @param {Object} storageAdapter - Implementa saveSchedule/loadSchedule
   */
  constructor(storageAdapter) {
    this.storage = storageAdapter;
  }

  /**
   * Persiste la configuración del scheduler
   * @param {Object} schedule
   * @returns {Promise<Object>}
   */
  async saveSchedule(schedule) {
    return await this.storage.saveSchedule(schedule);
  }

  /**
   * Obtiene la configuración del scheduler
   * @returns {Promise<Object>}
   */
  async loadSchedule() {
    return await this.storage.loadSchedule();
  }

  /**
   * Obtiene partes de fecha en la zona horaria configurada
   * @param {Date} date
   * @param {string} timeZone
   * @returns {{weekday: string, hour: number, minute: number}}
   * @private
   */
  _getZonedDateParts(date, timeZone) {
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'long',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const parts = fmt.formatToParts(date);
      const get = (type) => parts.find(p => p.type === type)?.value;
      const weekday = (get('weekday') || '').toLowerCase();
      const hour = parseInt(get('hour'), 10);
      const minute = parseInt(get('minute'), 10);
      if (!weekday || Number.isNaN(hour) || Number.isNaN(minute)) {
        throw new Error('Invalid zoned parts');
      }
      return { weekday, hour, minute };
    } catch (e) {
      // Fallback a hora local del servidor
      const dayNames = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
      return { weekday: dayNames[date.getDay()], hour: date.getHours(), minute: date.getMinutes() };
    }
  }

  /**
   * Convierte HH:MM a minutos desde medianoche
   * @param {string} hhmm
   * @returns {number}
   * @private
   */
  _parseHHMMToMinutes(hhmm) {
    const [hStr, mStr] = String(hhmm || '00:00').split(':');
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  }

  /**
   * Determina si la fecha actual (o provista) está dentro del horario
   * Respeta la zona horaria configurada en businessHours.timezone
   * @param {Date} [date=new Date()]
   * @returns {Promise<boolean>}
   */
  async isWithinSchedule(date = new Date()) {
    const config = await this.loadSchedule();

    // Si el toggle está desactivado, no se comprueba horario (siempre dentro)
    if (!config?.enabled) return true;

    const tz = config?.timezone || 'America/Mexico_City';
    const { weekday, hour, minute } = this._getZonedDateParts(date, tz);

    const dayCfg = config?.schedule?.[weekday];
    if (!dayCfg || !dayCfg.enabled) return false;

    const currentMinutes = hour * 60 + minute;
    const startMinutes = this._parseHHMMToMinutes(dayCfg.start);
    const endMinutes = this._parseHHMMToMinutes(dayCfg.end);

    // Manejo de horarios regulares y cruzando medianoche
    if (startMinutes <= endMinutes) {
      return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
    } else {
      // Ej: 22:00 - 06:00
      return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
    }
  }

  /**
   * Devuelve el mensaje apropiado para el momento actual
   * - Si está fuera de horario: mensaje de fuera de horario
   * - Si está dentro: string vacío
   * @param {Date} [date=new Date()]
   * @returns {Promise<string>}
   */
  async getMessageForCurrentTime(date = new Date()) {
    const within = await this.isWithinSchedule(date);
    if (within) return '';

    const cfg = await this.loadSchedule();
    return cfg?.outOfHoursMessage || '';
  }
}

module.exports = SchedulerService;