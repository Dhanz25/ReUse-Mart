// src/database/migrate.js – Run migration SQL via Node.js
require('dotenv').config();
const fs    = require('fs');
const path  = require('path');
const mysql = require('mysql2/promise');

async function migrate() {
    // Connect without specifying a database first (to create it if needed)
    const conn = await mysql.createConnection({
        host:     process.env.DB_HOST     || 'localhost',
        port:     parseInt(process.env.DB_PORT) || 3306,
        user:     process.env.DB_USER     || 'root',
        password: process.env.DB_PASSWORD || '',
        multipleStatements: true,
    });

    const sqlFile = path.join(__dirname, 'migrate.sql');
    const sql     = fs.readFileSync(sqlFile, 'utf8');

    console.log('🔄 Menjalankan migrasi database...');
    await conn.query(sql);
    console.log('✅ Migrasi berhasil! Semua tabel telah dibuat.');
    await conn.end();
}

migrate().catch(err => {
    console.error('❌ Migrasi gagal:', err.message);
    process.exit(1);
});
