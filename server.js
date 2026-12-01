// ==========================================
// server.js – ReUse Market Express Entry Point
// ==========================================
require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const fs      = require('fs');

// Ensure upload directory exists
const uploadDir = path.join(__dirname, process.env.UPLOAD_DIR || 'public/uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const app  = express();
const PORT = process.env.PORT || 3000;

// ---- Middleware ----
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ---- Serve static frontend files ----
app.use(express.static(path.join(__dirname, 'public')));

// ---- API Routes ----
app.use('/api/barang',    require('./src/routes/barangRoutes'));
app.use('/api/pengguna',  require('./src/routes/penggunaRoutes'));
app.use('/api/penjual',   require('./src/routes/penjualRoutes'));
app.use('/api/pesanan',   require('./src/routes/pesananRoutes'));
app.use('/api/auth',      require('./src/routes/authRoutes'));

// ---- Serve frontend HTML pages ----
// Any non-API route goes to the frontend files
app.get('/admin*', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'index.html'));
});
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// ---- 404 & Error Handler ----
app.use((req, res) => {
    res.status(404).json({ status: 'error', message: 'Endpoint tidak ditemukan.' });
});

app.use((err, req, res, next) => {
    console.error('[ERROR]', err.message);
    res.status(500).json({ status: 'error', message: err.message || 'Terjadi kesalahan server.' });
});

// ---- Start ----
app.listen(PORT, () => {
    console.log(`\n🚀 ReUse Market API berjalan di http://localhost:${PORT}`);
    console.log(`📦 Environment : ${process.env.NODE_ENV}`);
    console.log(`🗄️  Database    : ${process.env.DB_NAME}@${process.env.DB_HOST}\n`);
});
