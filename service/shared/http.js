const express = require('express');
const cors = require('cors');
const db = require('./db');

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function createServiceApp(serviceName) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.get('/health', asyncHandler(async (req, res) => {
    await db.query('SELECT 1');
    res.json({
      status: 'ok',
      service: serviceName,
      database: 'db_reuse',
      timestamp: new Date().toISOString()
    });
  }));

  return app;
}

function attachErrorHandlers(app, serviceName) {
  app.use((req, res) => {
    res.status(404).json({
      status: 'error',
      service: serviceName,
      message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`
    });
  });

  app.use((err, req, res, next) => {
    console.error(`[${serviceName} ERROR]`, err);
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        status: 'error',
        service: serviceName,
        message: 'Data sudah terdaftar (duplikat).'
      });
    }
    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      status: 'error',
      service: serviceName,
      message: err.message || 'Terjadi kesalahan internal server.'
    });
  });
}

module.exports = { createServiceApp, attachErrorHandlers, asyncHandler };
