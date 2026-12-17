// ==========================================
// server.js – ReUse Market Unified Entry Point (db_reuse)
// Menjalankan user-service (3001), product-service (3002),
// order-service (3003), dan api-gateway (3000)
// ==========================================
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const uploadDir = path.join(__dirname, process.env.UPLOAD_DIR || 'public/uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const userService = require('./service/user-service');
const productService = require('./service/product-service');
const orderService = require('./service/order-service');
const apiGateway = require('./service/api-gateway');

const servers = [
  userService.startServer(),
  productService.startServer(),
  orderService.startServer(),
  apiGateway.startServer()
];

function shutdown() {
  for (const srv of servers) {
    if (srv && typeof srv.close === 'function') {
      srv.close();
    }
  }
  setTimeout(() => process.exit(0), 200);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
