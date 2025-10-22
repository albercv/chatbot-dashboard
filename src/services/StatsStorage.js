// StatsStorage - Persistencia de estadísticas del bot en MySQL (con fallback opcional)
// Usa el pool de src/services/db.js y crea tablas si no existen.

const { pool } = require('./db');

class StatsStorage {
  constructor() {
    this.pool = pool;
    this.tablesEnsured = false;
  }

  async _columnExists(table, column) {
    const [rows] = await this.pool.query('SHOW COLUMNS FROM ?? LIKE ?', [table, column]);
    return Array.isArray(rows) && rows.length > 0;
  }

  async ensureTables() {
    if (this.tablesEnsured) return;

    // Tabla para estadísticas globales del bot (una fila con id=1)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS bot_stats (
        id TINYINT PRIMARY KEY,
        total_messages BIGINT NOT NULL DEFAULT 0,
        sent_messages BIGINT NOT NULL DEFAULT 0,
        received_messages BIGINT NOT NULL DEFAULT 0,
        last_reset_at DATETIME NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        active_seconds_total BIGINT NOT NULL DEFAULT 0,
        active_started_at DATETIME NULL,
        active_status TINYINT(1) NOT NULL DEFAULT 0,
        last_minute_update_at DATETIME NULL,
        last_activity_id BIGINT NULL
      ) ENGINE=InnoDB;
    `);

    // Insertar fila por defecto si no existe
    await this.pool.query(
      'INSERT IGNORE INTO bot_stats (id, total_messages, sent_messages, received_messages, last_reset_at, active_seconds_total, active_status) VALUES (1, 0, 0, 0, NULL, 0, 0)'
    );

    // Asegurar columnas nuevas si la tabla existía previamente (compatibilidad con MySQL < 8.0.29)
    const columnsToEnsure = [
      { name: 'active_seconds_total', ddl: 'ALTER TABLE bot_stats ADD COLUMN active_seconds_total BIGINT NOT NULL DEFAULT 0' },
      { name: 'active_started_at', ddl: 'ALTER TABLE bot_stats ADD COLUMN active_started_at DATETIME NULL' },
      { name: 'active_status', ddl: 'ALTER TABLE bot_stats ADD COLUMN active_status TINYINT(1) NOT NULL DEFAULT 0' },
      { name: 'last_minute_update_at', ddl: 'ALTER TABLE bot_stats ADD COLUMN last_minute_update_at DATETIME NULL' },
      { name: 'last_activity_id', ddl: 'ALTER TABLE bot_stats ADD COLUMN last_activity_id BIGINT NULL' },
      { name: 'sent_messages', ddl: 'ALTER TABLE bot_stats ADD COLUMN sent_messages BIGINT NOT NULL DEFAULT 0' },
      { name: 'received_messages', ddl: 'ALTER TABLE bot_stats ADD COLUMN received_messages BIGINT NOT NULL DEFAULT 0' },
    ];

    for (const col of columnsToEnsure) {
      const exists = await this._columnExists('bot_stats', col.name);
      if (!exists) {
        await this.pool.query(col.ddl);
      }
    }

    // Tabla para estadísticas por conversación/contacto
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS conversation_stats (
        contact VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NULL,
        last_message TEXT NULL,
        timestamp DATETIME NOT NULL,
        message_count INT NOT NULL DEFAULT 0,
        session_id CHAR(36) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // Tabla de log de actividad (periodos activos de servicio)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS bot_activity_log (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        start_at DATETIME NOT NULL,
        end_at DATETIME NULL,
        duration_seconds INT NULL
      ) ENGINE=InnoDB;
    `);

    // Nueva tabla para guardar mensajes (entrantes y salientes)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS bot_messages (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        contact VARCHAR(64) NOT NULL,
        name VARCHAR(255) NULL,
        direction ENUM('in','out') NOT NULL,
        message TEXT NOT NULL,
        timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        message_id VARCHAR(128) NULL,
        session_id CHAR(36) NULL
      ) ENGINE=InnoDB;
    `);

    this.tablesEnsured = true;
  }

  // Estadísticas globales del bot
  async loadBotStats() {
    await this.ensureTables();
    const [rows] = await this.pool.query('SELECT total_messages, sent_messages, received_messages, last_reset_at, active_seconds_total, active_status, active_started_at FROM bot_stats WHERE id = 1');
    if (!rows || rows.length === 0) {
      return { total_messages: 0, sent_messages: 0, received_messages: 0, last_reset_at: null, active_seconds_total: 0, active_status: 0, active_started_at: null };
    }
    return rows[0];
  }

  async incrementTotalMessages(delta = 1) {
    await this.ensureTables();
    const [result] = await this.pool.query('UPDATE bot_stats SET total_messages = total_messages + ? WHERE id = 1', [delta]);
    if (result.affectedRows === 0) {
      await this.pool.query('INSERT INTO bot_stats (id, total_messages) VALUES (1, ?)', [delta]);
    }
  }

  async incrementSentMessages(delta = 1) {
    await this.ensureTables();
    const [result] = await this.pool.query('UPDATE bot_stats SET sent_messages = sent_messages + ? WHERE id = 1', [delta]);
    if (result.affectedRows === 0) {
      await this.pool.query('INSERT INTO bot_stats (id, sent_messages) VALUES (1, ?)', [delta]);
    }
  }

  async incrementReceivedMessages(delta = 1) {
    await this.ensureTables();
    const [result] = await this.pool.query('UPDATE bot_stats SET received_messages = received_messages + ? WHERE id = 1', [delta]);
    if (result.affectedRows === 0) {
      await this.pool.query('INSERT INTO bot_stats (id, received_messages) VALUES (1, ?)', [delta]);
    }
  }

  async resetBotStats() {
    await this.ensureTables();
    const [result] = await this.pool.query('UPDATE bot_stats SET total_messages = 0, sent_messages = 0, received_messages = 0, active_seconds_total = 0, active_status = 0, active_started_at = NULL, last_minute_update_at = NULL, last_reset_at = NOW() WHERE id = 1');
    if (result.affectedRows === 0) {
      await this.pool.query('INSERT INTO bot_stats (id, total_messages, sent_messages, received_messages, active_seconds_total, last_reset_at) VALUES (1, 0, 0, 0, 0, NOW())');
    }
  }

  async getActiveSeconds() {
    await this.ensureTables();
    const [rows] = await this.pool.query('SELECT active_seconds_total FROM bot_stats WHERE id = 1');
    return rows && rows.length ? Number(rows[0].active_seconds_total) : 0;
  }

  async startActivePeriod() {
    await this.ensureTables();
    // Sólo iniciar si no está activo ya
    const [res] = await this.pool.query('UPDATE bot_stats SET active_status = 1, active_started_at = NOW(), last_minute_update_at = NOW() WHERE id = 1 AND active_status = 0');
    if (res.affectedRows > 0) {
      // Registrar en log
      const [logRes] = await this.pool.query('INSERT INTO bot_activity_log (start_at) VALUES (NOW())');
      // Guardar id de actividad actual
      await this.pool.query('UPDATE bot_stats SET last_activity_id = ? WHERE id = 1', [logRes.insertId]);
    }
  }

  async tickActiveMinute() {
    await this.ensureTables();
    const [rows] = await this.pool.query('SELECT active_status, last_minute_update_at FROM bot_stats WHERE id = 1');
    if (!rows || rows.length === 0) return;
    const active = rows[0].active_status === 1;
    if (!active) return;
    const lastUpdate = rows[0].last_minute_update_at ? new Date(rows[0].last_minute_update_at) : null;
    const now = new Date();
    if (!lastUpdate || (now - lastUpdate) >= 60 * 1000) {
      await this.pool.query('UPDATE bot_stats SET active_seconds_total = active_seconds_total + 60, last_minute_update_at = NOW() WHERE id = 1');
    }
  }

  async stopActivePeriod() {
    await this.ensureTables();
    // Obtener id de actividad actual si existe
    const [rows] = await this.pool.query('SELECT last_activity_id, active_started_at, active_status FROM bot_stats WHERE id = 1');
    const activityId = rows && rows.length ? rows[0].last_activity_id : null;

    // Calcular duración y cerrar periodo si estaba activo
    if (rows && rows.length && rows[0].active_status === 1 && rows[0].active_started_at) {
      const [res] = await this.pool.query('UPDATE bot_activity_log SET end_at = NOW(), duration_seconds = TIMESTAMPDIFF(SECOND, start_at, NOW()) WHERE id = ?', [activityId]);
      if (res.affectedRows > 0) {
        await this.pool.query('UPDATE bot_stats SET active_status = 0, active_started_at = NULL, last_activity_id = NULL WHERE id = 1');
      }
    } else {
      // Asegurar estado consistente si no estaba activo
      await this.pool.query('UPDATE bot_stats SET active_status = 0, active_started_at = NULL WHERE id = 1');
    }
  }

  async saveMessage(direction, { contact, name, message, timestamp, messageId, sessionId }) {
    await this.ensureTables();
    await this.pool.query(
      'INSERT INTO bot_messages (contact, name, direction, message, timestamp, message_id, session_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [contact || '', name || null, direction, message || '', timestamp || new Date(), messageId || null, sessionId || null]
    );
  }

  async upsertActiveConversation({ contact, name, lastMessage, timestamp, sessionId }) {
    await this.ensureTables();
    await this.pool.query(`
      INSERT INTO conversation_stats (contact, name, last_message, timestamp, message_count, session_id)
      VALUES (?, ?, ?, ?, 1, ?)
      ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        last_message = VALUES(last_message),
        timestamp = VALUES(timestamp),
        message_count = message_count + 1,
        session_id = VALUES(session_id)
    `, [contact, name, lastMessage, timestamp, sessionId]);
  }

  async getActiveConversations() {
    await this.ensureTables();
    const [rows] = await this.pool.query('SELECT contact, name, last_message as lastMessage, timestamp, message_count as messageCount, session_id as sessionId FROM conversation_stats ORDER BY timestamp DESC LIMIT 50');
    return Array.isArray(rows) ? rows : [];
  }

  async pruneInactiveConversations(hours = 1) {
    await this.ensureTables();
    await this.pool.query('DELETE FROM conversation_stats WHERE timestamp < (NOW() - INTERVAL ? HOUR)', [hours]);
  }

  async clearAllConversations() {
    await this.ensureTables();
    await this.pool.query('DELETE FROM conversation_stats');
  }
}

module.exports = StatsStorage;