// src/database/db.js – MySQL connection pool using mysql2 + promise API
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
    host:               process.env.DB_HOST     || 'localhost',
    port:               parseInt(process.env.DB_PORT) || 3306,
    user:               process.env.DB_USER     || 'root',
    password:           process.env.DB_PASSWORD || '',
    database:           process.env.DB_NAME     || 'db_barang_bekas',
    waitForConnections: true,
    connectionLimit:    10,
    charset:            'utf8mb4',
});

// Test connection on startup
pool.getConnection()
    .then(conn => {
        console.log('✅ Terhubung ke MySQL database:', process.env.DB_NAME);
        conn.release();
    })
    .catch(err => {
        console.error('❌ Gagal terhubung ke MySQL:', err.message);
        process.exit(1);
    });

module.exports = pool;
