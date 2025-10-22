// DB connection pool (MySQL)
// Loads environment variables from .env.local
const path = require('path');
const mysql = require('mysql2/promise');
const dotenvPath = process.env.DOTENV_PATH || path.resolve(process.cwd(), '.env.local');
require('dotenv').config({ path: dotenvPath });

const {
  DB_HOST = '127.0.0.1',
  DB_PORT = '3307',
  DB_USER,
  DB_PASSWORD,
  DB_NAME
} = process.env;

if (!DB_USER || !DB_PASSWORD || !DB_NAME) {
  console.warn('[DB] Faltan variables de entorno DB_USER/DB_PASSWORD/DB_NAME. Se usará el adaptador de configuración local si no se proporcionan.');
}

const pool = mysql.createPool({
  host: DB_HOST,
  port: Number(DB_PORT),
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

module.exports = { pool };