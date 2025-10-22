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

// DB Storage Adapter (MySQL)
const { pool } = require('./db');
const { randomUUID } = require('crypto');

class DbStorageAdapter extends StorageAdapter {
  constructor() {
    super();
    this.pool = pool;
    this._initialized = false;
  }

  async _ensureTables() {
    if (this._initialized) return;
    // Tabla principal de configuración de horario (UUID)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS business_hours_config (
        id CHAR(36) PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
        out_of_hours_message TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Tabla de días (UUID)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS business_hours_day (
        id CHAR(36) PRIMARY KEY,
        config_id CHAR(36) NOT NULL,
        weekday ENUM('monday','tuesday','wednesday','thursday','friday','saturday','sunday') NOT NULL,
        start_time VARCHAR(8) NOT NULL DEFAULT '09:00:00',
        end_time VARCHAR(8) NOT NULL DEFAULT '18:00:00',
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        CONSTRAINT fk_config FOREIGN KEY (config_id) REFERENCES business_hours_config(id) ON DELETE CASCADE,
        UNIQUE KEY uniq_config_weekday (config_id, weekday)
      )
    `);

    // Migración automática a UUID si las tablas existen con tipos INT
    await this._migrateToUUIDs();

    this._initialized = true;
  }

  async _migrateToUUIDs() {
    try {
      const schema = process.env.DB_NAME;
      if (!schema) return;

      // Detect current column types
      const [cfgCol] = await this.pool.query(
        `SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='business_hours_config' AND COLUMN_NAME='id'`,
        [schema]
      );
      const [dayIdCol] = await this.pool.query(
        `SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='business_hours_day' AND COLUMN_NAME='id'`,
        [schema]
      );
      const [dayCfgIdCol] = await this.pool.query(
        `SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='business_hours_day' AND COLUMN_NAME='config_id'`,
        [schema]
      );

      const isCfgChar = cfgCol[0]?.COLUMN_TYPE?.toLowerCase().startsWith('char(36)');
      const isDayIdChar = dayIdCol[0]?.COLUMN_TYPE?.toLowerCase().startsWith('char(36)');
      const isDayCfgChar = dayCfgIdCol[0]?.COLUMN_TYPE?.toLowerCase().startsWith('char(36)');
      console.warn('[DB] Tipos actuales:', {
        cfg: cfgCol[0]?.COLUMN_TYPE,
        dayId: dayIdCol[0]?.COLUMN_TYPE,
        dayCfg: dayCfgIdCol[0]?.COLUMN_TYPE,
      });

      // If already CHAR(36), skip migration
      if (isCfgChar && isDayIdChar && isDayCfgChar) return;

      console.warn('[DB] Ejecutando migración a UUID por recreación de tablas...');

      await this.pool.query('START TRANSACTION');
      try {
        await this.pool.query('SET FOREIGN_KEY_CHECKS=0');

        // Create temporary UUID tables WITHOUT FK first
        await this.pool.query(`
          CREATE TABLE IF NOT EXISTS business_hours_config_uuid (
            id CHAR(36) PRIMARY KEY,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
            out_of_hours_message TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
          )
        `);

        await this.pool.query(`
          CREATE TABLE IF NOT EXISTS business_hours_day_uuid (
            id CHAR(36) PRIMARY KEY,
            config_id CHAR(36) NOT NULL,
            weekday ENUM('monday','tuesday','wednesday','thursday','friday','saturday','sunday') NOT NULL,
            start_time VARCHAR(8) NOT NULL DEFAULT '09:00:00',
            end_time VARCHAR(8) NOT NULL DEFAULT '18:00:00',
            enabled TINYINT(1) NOT NULL DEFAULT 1
          )
        `);

        // Copy old config (if any)
        const [cfgOldRows] = await this.pool.query('SELECT enabled, timezone, out_of_hours_message FROM business_hours_config LIMIT 1');
        const newConfigId = randomUUID();
        if (cfgOldRows.length > 0) {
          const old = cfgOldRows[0];
          await this.pool.query(
            'INSERT INTO business_hours_config_uuid (id, enabled, timezone, out_of_hours_message) VALUES (?, ?, ?, ?)',
            [newConfigId, old.enabled ? 1 : 0, old.timezone || 'UTC', old.out_of_hours_message || '']
          );
        } else {
          await this.pool.query(
            'INSERT INTO business_hours_config_uuid (id, enabled, timezone, out_of_hours_message) VALUES (?, ?, ?, ?)',
            [newConfigId, 1, 'UTC', '']
          );
        }

        // Copy old days
        const [dayOldRows] = await this.pool.query('SELECT weekday, start_time, end_time, enabled FROM business_hours_day');
        for (const row of dayOldRows) {
          const newDayId = randomUUID();
          const normStart = typeof row.start_time === 'string' && row.start_time.length === 5 ? `${row.start_time}:00` : (row.start_time || '09:00:00');
          const normEnd = typeof row.end_time === 'string' && row.end_time.length === 5 ? `${row.end_time}:00` : (row.end_time || '18:00:00');
          await this.pool.query(
            'INSERT INTO business_hours_day_uuid (id, config_id, weekday, start_time, end_time, enabled) VALUES (?, ?, ?, ?, ?, ?)',
            [newDayId, newConfigId, row.weekday, normStart, normEnd, row.enabled ? 1 : 0]
          );
        }

        // Drop old tables and rename new ones
        try { await this.pool.query('DROP TABLE IF EXISTS business_hours_day'); } catch (e) {}
        try { await this.pool.query('DROP TABLE IF EXISTS business_hours_config'); } catch (e) {}
        await this.pool.query('RENAME TABLE business_hours_config_uuid TO business_hours_config');
        await this.pool.query('RENAME TABLE business_hours_day_uuid TO business_hours_day');

        // Add FK and unique on the new tables
        try {
          await this.pool.query('ALTER TABLE business_hours_day ADD CONSTRAINT fk_config FOREIGN KEY (config_id) REFERENCES business_hours_config(id) ON DELETE CASCADE');
        } catch (e) {}
        try {
          await this.pool.query('ALTER TABLE business_hours_day ADD UNIQUE KEY uniq_config_weekday (config_id, weekday)');
        } catch (e) {}

        await this.pool.query('SET FOREIGN_KEY_CHECKS=1');
        await this.pool.query('COMMIT');
        console.warn('[DB] Migración a UUID completada por recreación de tablas');
      } catch (err) {
        await this.pool.query('SET FOREIGN_KEY_CHECKS=1');
        await this.pool.query('ROLLBACK');
        console.error('[DB] Error migrando a UUID (recreación):', err);

        // Fallback: in-place alter when RENAME/DROP privileges are not available
        if (String(err?.code) === 'ER_TABLEACCESS_DENIED_ERROR' || /DROP command denied/i.test(String(err?.sqlMessage || ''))) {
          console.warn('[DB] Privilegios insuficientes para recrear tablas. Intentando migración in-place...');
          await this.pool.query('START TRANSACTION');
          try {
            await this.pool.query('SET FOREIGN_KEY_CHECKS=0');
            // Drop FKs from ANY table referencing business_hours_config
            const [fkAnyTable] = await this.pool.query(
              `SELECT CONSTRAINT_NAME, TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE 
               WHERE TABLE_SCHEMA=? AND REFERENCED_TABLE_NAME='business_hours_config'`,
              [schema]
            );
            console.warn('[DB] FKs referenciando business_hours_config en cualquier tabla:', fkAnyTable.map(r => `${r.TABLE_NAME}.${r.CONSTRAINT_NAME}`));
            for (const fk of fkAnyTable) {
              try { await this.pool.query(`ALTER TABLE ${fk.TABLE_NAME} DROP FOREIGN KEY ${fk.CONSTRAINT_NAME}`); console.warn(`[DB] FK ${fk.TABLE_NAME}.${fk.CONSTRAINT_NAME} eliminada`); } catch (e) { console.warn(`[DB] No se pudo eliminar FK ${fk.TABLE_NAME}.${fk.CONSTRAINT_NAME}:`, e?.message || e); }
            }

            // Existing day-table directed drops and index handling
            const [fkRows] = await this.pool.query(
              `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE 
               WHERE TABLE_SCHEMA=? AND TABLE_NAME='business_hours_day' AND REFERENCED_TABLE_NAME='business_hours_config'`,
              [schema]
            );
            console.warn('[DB] FKs detectadas en business_hours_day -> business_hours_config:', fkRows.map(r => r.CONSTRAINT_NAME));
            for (const fk of fkRows) {
              const name = fk.CONSTRAINT_NAME;
              try { await this.pool.query(`ALTER TABLE business_hours_day DROP FOREIGN KEY ${name}`); console.warn(`[DB] FK ${name} eliminada`);} catch (e) { console.warn(`[DB] No se pudo eliminar FK ${name}:`, e?.message || e); }
            }
            // Attempt to drop any remaining FK by querying TABLE_CONSTRAINTS
            const [anyFkRows] = await this.pool.query(
              `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS 
               WHERE TABLE_SCHEMA=? AND TABLE_NAME='business_hours_day' AND CONSTRAINT_TYPE='FOREIGN KEY'`,
              [schema]
            );
            console.warn('[DB] FKs restantes en business_hours_day:', anyFkRows.map(r => r.CONSTRAINT_NAME));
            for (const fk of anyFkRows) {
              const name = fk.CONSTRAINT_NAME;
              try { await this.pool.query(`ALTER TABLE business_hours_day DROP FOREIGN KEY ${name}`); console.warn(`[DB] FK ${name} eliminada (restante)`);} catch (e) { console.warn(`[DB] No se pudo eliminar FK restante ${name}:`, e?.message || e); }
            }
            // Drop known FK names explicitly
            try { await this.pool.query('ALTER TABLE business_hours_day DROP FOREIGN KEY fk_config'); console.warn('[DB] FK fk_config eliminada (explícita)'); } catch (e) {}
            try { await this.pool.query('ALTER TABLE business_hours_day DROP FOREIGN KEY fk_bhd_config'); console.warn('[DB] FK fk_bhd_config eliminada (explícita)'); } catch (e) {}
            try { await this.pool.query('ALTER TABLE business_hours_day DROP FOREIGN KEY fk_sa_config'); console.warn('[DB] FK fk_sa_config eliminada (explícita)'); } catch (e) {}

            // Drop any index that may be enforcing the FK
            const [idxRows] = await this.pool.query(
              `SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME='business_hours_day' AND COLUMN_NAME='config_id'`,
              [schema]
            );
            for (const idx of idxRows) {
              const idxName = idx.INDEX_NAME;
              if (idxName && idxName !== 'PRIMARY') {
                try { await this.pool.query(`ALTER TABLE business_hours_day DROP INDEX ${idxName}`); console.warn(`[DB] Índice ${idxName} eliminado`);} catch (e) {}
              }
            }
            try { await this.pool.query('ALTER TABLE business_hours_day DROP INDEX uniq_config_weekday'); console.warn('[DB] Índice uniq_config_weekday eliminado'); } catch (e) {}

            // Ensure day columns are CHAR(36)
            try { await this.pool.query('ALTER TABLE business_hours_day MODIFY config_id CHAR(36) NOT NULL'); console.warn('[DB] Columna config_id en day modificada a CHAR(36)'); } catch (e) { console.warn('[DB] No se pudo modificar day.config_id:', e?.message || e); }
            try { await this.pool.query('ALTER TABLE business_hours_day MODIFY id CHAR(36) NOT NULL'); console.warn('[DB] Columna id en day modificada a CHAR(36)'); } catch (e) { console.warn('[DB] No se pudo modificar day.id:', e?.message || e); }

            // Alter config.id to CHAR(36)
            await this.pool.query('ALTER TABLE business_hours_config MODIFY id CHAR(36) NOT NULL');

            // Regenerate UUIDs and re-link
            const [cfgRow] = await this.pool.query('SELECT id FROM business_hours_config LIMIT 1');
            let newCfgId = null;
            if (cfgRow.length > 0) {
              const oldId = cfgRow[0].id;
              newCfgId = randomUUID();
              await this.pool.query('UPDATE business_hours_config SET id=? WHERE id=?', [newCfgId, oldId]);
              await this.pool.query('UPDATE business_hours_day SET config_id=?', [newCfgId]);
            }

            // Recreate FK and unique
            try { await this.pool.query('ALTER TABLE business_hours_day ADD CONSTRAINT fk_config FOREIGN KEY (config_id) REFERENCES business_hours_config(id) ON DELETE CASCADE'); } catch (e) {}
            try { await this.pool.query('ALTER TABLE business_hours_day ADD UNIQUE KEY uniq_config_weekday (config_id, weekday)'); } catch (e) {}

            await this.pool.query('SET FOREIGN_KEY_CHECKS=1');
            await this.pool.query('COMMIT');
            console.warn('[DB] Migración in-place a UUID completada');
          } catch (err2) {
            await this.pool.query('SET FOREIGN_KEY_CHECKS=1');
            await this.pool.query('ROLLBACK');
            console.error('[DB] Error en migración in-place a UUID:', err2);
          }
        }
      }
    } catch (outer) {
      console.error('[DB] Error comprobando/migrando esquema a UUID:', outer);
    }
  }

  async saveSchedule(schedule) {
    await this._ensureTables();

    const enabled = schedule.enabled ? 1 : 0;
    const timezone = schedule.timezone || 'UTC';
    const outMsg = schedule.outOfHoursMessage || '';

    // Helper to normalize time to HH:MM:SS
    const normalizeTime = (t, fallback) => {
      if (typeof t !== 'string' || !t) return fallback;
      if (/^\d{2}:\d{2}$/.test(t)) return `${t}:00`;
      if (/^\d{2}:\d{2}:\d{2}$/.test(t)) return t;
      return fallback;
    };

    // Obtener o crear fila de configuración
    const [rows] = await this.pool.query('SELECT id FROM business_hours_config LIMIT 1');
    let configId;
    if (rows.length === 0) {
      configId = randomUUID();
      await this.pool.query(
        'INSERT INTO business_hours_config (id, enabled, timezone, out_of_hours_message) VALUES (?, ?, ?, ?)',
        [configId, enabled, timezone, outMsg]
      );
    } else {
      configId = rows[0].id;
      await this.pool.query(
        'UPDATE business_hours_config SET enabled=?, timezone=?, out_of_hours_message=? WHERE id=?',
        [enabled, timezone, outMsg, configId]
      );
    }

    // Upsert de días
    const days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
    for (const day of days) {
      const d = (schedule.schedule && schedule.schedule[day]) || {};
      const dEnabled = d.enabled ? 1 : 0;
      const start = normalizeTime(d.start, '09:00:00');
      const end = normalizeTime(d.end, '18:00:00');

      // Buscar fila existente para mantener/convertir id a UUID estable por weekday
      const [existingRows] = await this.pool.query(
        'SELECT id FROM business_hours_day WHERE config_id=? AND weekday=?',
        [configId, day]
      );
      let dayId;
      if (existingRows.length === 0) {
        dayId = randomUUID();
      } else {
        const existingId = String(existingRows[0].id || '');
        dayId = existingId.length === 36 ? existingId : randomUUID();
      }

      await this.pool.query(
        'INSERT INTO business_hours_day (id, config_id, weekday, start_time, end_time, enabled) VALUES (?, ?, ?, ?, ?, ?) '
        + 'ON DUPLICATE KEY UPDATE id=VALUES(id), start_time=VALUES(start_time), end_time=VALUES(end_time), enabled=VALUES(enabled)',
        [dayId, configId, day, start, end, dEnabled]
      );
    }

    return await this.loadSchedule();
  }

  async loadSchedule() {
    await this._ensureTables();

    const [rows] = await this.pool.query('SELECT * FROM business_hours_config ORDER BY id LIMIT 1');
    if (rows.length === 0) {
      const config = require('../config/config');
      return config.businessHours;
    }

    const cfg = rows[0];
    const [dayRows] = await this.pool.query(
      'SELECT id, weekday, start_time, end_time, enabled FROM business_hours_day WHERE config_id = ?',
      [cfg.id]
    );

    const schedule = {};
    for (const d of dayRows) {
      schedule[d.weekday] = {
        id: d.id,
        start: d.start_time,
        end: d.end_time,
        enabled: !!d.enabled,
      };
    }

    return {
      id: cfg.id,
      enabled: !!cfg.enabled,
      timezone: cfg.timezone,
      schedule,
      outOfHoursMessage: cfg.out_of_hours_message || ''
    };
  }
}

module.exports = { StorageAdapter, ConfigStorageAdapter, DbStorageAdapter };