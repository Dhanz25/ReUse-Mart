require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const CircuitBreaker = require('opossum');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { getSettings, updateSettings } = require('../shared/settings');

const PORT = parseInt(process.env.GATEWAY_PORT || process.env.PORT, 10) || 3000;
const ROOT_DIR = path.resolve(__dirname, '../..');

const SERVICES = {
  userService: process.env.USER_SERVICE_URL || 'http://127.0.0.1:3001',
  productService: process.env.PRODUCT_SERVICE_URL || 'http://127.0.0.1:3002',
  orderService: process.env.ORDER_SERVICE_URL || 'http://127.0.0.1:3003'
};

const app = express();
app.use(cors());

// Block public auth/order/seller mutations when Maintenance Mode is active (Admin Panel remains unaffected)
app.use((req, res, next) => {
  const settings = getSettings();
  if (!settings.maintenanceMode) return next();
  if (req.headers['x-admin-panel'] === 'true') return next();
  const isPublicMutation =
    req.path.startsWith('/api/auth/') ||
    (req.path.startsWith('/api/orders') && req.method !== 'GET') ||
    (req.path.startsWith('/api/products') && req.method !== 'GET') ||
    (req.path.startsWith('/api/cart') && req.method !== 'GET') ||
    (req.path.startsWith('/api/favorites') && req.method !== 'GET');
  if (isPublicMutation) {
    return res.status(503).json({
      status: 'maintenance',
      message: settings.maintenanceMessage
    });
  }
  return next();
});

function buildProxy(prefix, target, rewriteTarget) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    pathFilter: (pathname) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    pathRewrite: { [`^${prefix}`]: rewriteTarget },
    on: {
      error: (err, req, res) => {
        console.error(`[gateway proxy error ${prefix}]`, err.message);
        if (res && !res.headersSent && typeof res.status === 'function') {
          res.status(502).json({
            status: 'error',
            message: `Layanan ${prefix} sedang tidak tersedia (${err.message}).`
          });
        }
      }
    }
  });
}

// Mount proxies BEFORE express.json() so request bodies stream directly to microservices
app.use(buildProxy('/api/auth', SERVICES.userService, '/auth'));
app.use(buildProxy('/api/users', SERVICES.userService, '/users'));
app.use(buildProxy('/api/sellers', SERVICES.userService, '/sellers'));
app.use(buildProxy('/api/products', SERVICES.productService, '/products'));
app.use(buildProxy('/api/favorites', SERVICES.productService, '/favorites'));
app.use(buildProxy('/api/orders', SERVICES.orderService, '/orders'));
app.use(buildProxy('/api/cart', SERVICES.orderService, '/cart'));
app.use(buildProxy('/api/payment', SERVICES.orderService, '/payment'));
app.use(buildProxy('/api/shipping', SERVICES.orderService, '/shipping'));
app.use(buildProxy('/api/notifications', SERVICES.orderService, '/notifications'));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

function createServiceBreaker(serviceKey, baseUrl) {
  const breaker = new CircuitBreaker(
    async (endpoint) => {
      const response = await axios.get(`${baseUrl}${endpoint}`, { timeout: 3500, proxy: false });
      return response.data;
    },
    {
      timeout: 4000,
      errorThresholdPercentage: 50,
      resetTimeout: 10000
    }
  );

  breaker.fallback(() => ({
    status: 'degraded',
    degraded: true,
    service: serviceKey,
    data: []
  }));

  return breaker;
}

const breakers = {
  userService: createServiceBreaker('user-service', SERVICES.userService),
  productService: createServiceBreaker('product-service', SERVICES.productService),
  orderService: createServiceBreaker('order-service', SERVICES.orderService)
};

function getBreakerState(breaker) {
  if (breaker.opened) return 'open';
  if (breaker.halfOpen) return 'half-open';
  return 'closed';
}

const MONTH_NAMES_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'];
const CATEGORY_PALETTE = ['#22c55e', '#3b82f6', '#8b5cf6', '#f59e0b', '#14b8a6', '#ec4899', '#ef4444', '#6366f1'];

function computeDashboardStats(users, sellers, products, orders) {
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const activeOrders = orders.filter((o) => o.status_pesanan !== 'Dibatalkan');
  const paidActiveOrders = activeOrders.filter((o) => o.status_pembayaran === 'Tervalidasi');
  const completedOrders = orders.filter((o) => o.status_pesanan === 'Selesai' || o.status_pesanan === 'Pesanan Selesai');
  const openOrders = orders.filter((o) => !['Selesai', 'Pesanan Selesai', 'Dibatalkan'].includes(o.status_pesanan));

  const getOrderAdminRevenue = (o) => Number(o.komisi_platform || 0) + Number(o.biaya_layanan || 0);
  const grossTransactionVolume = activeOrders.reduce((sum, o) => sum + Number(o.total_harga || 0), 0);
  const totalRevenue = paidActiveOrders.reduce((sum, o) => sum + getOrderAdminRevenue(o), 0);
  const completedRevenue = completedOrders
    .filter((o) => o.status_pembayaran === 'Tervalidasi')
    .reduce((sum, o) => sum + getOrderAdminRevenue(o), 0);
  const monthRevenue = paidActiveOrders
    .filter((o) => {
      const d = new Date(o.tanggal_pesan);
      if (Number.isNaN(d.getTime())) return false;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return key === currentMonthKey;
    })
    .reduce((sum, o) => sum + getOrderAdminRevenue(o), 0);

  const isCodOrder = (o) => String(o.metode_pembayaran || '').toUpperCase().includes('COD');
  const escrowHeldBalance = paidActiveOrders
    .filter((o) => !isCodOrder(o) && !['Sudah Dicairkan', 'Dibatalkan', 'COD'].includes(o.status_pencairan || ''))
    .reduce((sum, o) => sum + Number(o.dana_bersih_seller || 0), 0);
  const readyPayoutBalance = paidActiveOrders
    .filter((o) => o.status_pencairan === 'Siap Dicairkan')
    .reduce((sum, o) => sum + Number(o.dana_bersih_seller || 0), 0);
  const disbursedBalance = paidActiveOrders
    .filter((o) => o.status_pencairan === 'Sudah Dicairkan')
    .reduce((sum, o) => sum + Number(o.dana_bersih_seller || 0), 0);

  const soldOutProducts = products.filter((p) => Number(p.terjual) === 1).length;
  const verifiedProducts = products.filter((p) => Number(p.terverifikasi) === 1).length;
  const totalCo2Saved = products.reduce((sum, p) => sum + Number(p.hemat_co2 || 0), 0);
  const avgCondition = products.length
    ? Math.round(products.reduce((sum, p) => sum + Number(p.kondisi_persen || 0), 0) / products.length)
    : 0;

  // Last 6 months series (pendapatan bersih platform per bulan)
  const monthBuckets = [];
  const bucketMap = new Map();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = { key, label: MONTH_NAMES_ID[d.getMonth()], value: 0, orders: 0, gross: 0 };
    monthBuckets.push(bucket);
    bucketMap.set(key, bucket);
  }

  for (const order of paidActiveOrders) {
    const d = new Date(order.tanggal_pesan);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = bucketMap.get(key);
    if (bucket) {
      bucket.value += getOrderAdminRevenue(order);
      bucket.gross += Number(order.total_harga || 0);
      bucket.orders += 1;
    }
  }

  // Category distribution
  const catMap = new Map();
  for (const p of products) {
    const cat = p.kategori || 'Lainnya';
    catMap.set(cat, (catMap.get(cat) || 0) + 1);
  }
  const categoryDistribution = [...catMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count], idx) => ({
      name,
      count,
      color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]
    }));

  // Top products from detail_pesanan
  const soldMap = new Map();
  for (const order of activeOrders) {
    for (const item of order.items || []) {
      const key = item.id_produk || item.nama_barang;
      const prev = soldMap.get(key) || { id_produk: item.id_produk, name: item.nama_barang, sold: 0, revenue: 0 };
      prev.sold += Number(item.jumlah || 1);
      prev.revenue += Number(item.harga || 0) * Number(item.jumlah || 1);
      soldMap.set(key, prev);
    }
  }
  const topProducts = [...soldMap.values()].sort((a, b) => b.sold - a.sold || b.revenue - a.revenue).slice(0, 5);

  return {
    kpis: {
      totalUsers: users.length,
      totalSellers: sellers.length,
      verifiedSellers: sellers.filter((s) => Number(s.terverifikasi) === 1).length,
      totalProducts: products.length,
      activeProducts: products.length - soldOutProducts,
      soldOutProducts,
      verifiedProducts,
      totalOrders: orders.length,
      openOrders: openOrders.length,
      completedOrders: completedOrders.length,
      totalRevenue,
      completedRevenue,
      monthRevenue,
      grossTransactionVolume,
      escrowHeldBalance,
      readyPayoutBalance,
      disbursedBalance,
      totalCo2Saved,
      avgCondition
    },
    charts: {
      revenueByMonth: monthBuckets,
      categoryDistribution,
      topProducts
    }
  };
}

// GET & PUT /api/settings - platform settings & Maintenance Mode
app.get('/api/settings', (req, res) => {
  res.json({ status: 'success', data: getSettings() });
});

app.put('/api/settings', (req, res) => {
  const updated = updateSettings(req.body || {});
  res.json({ status: 'success', message: 'Pengaturan sistem berhasil diperbarui.', data: updated });
});

// GET /api/health - circuit breaker health check across all microservices
app.get('/api/health', async (req, res) => {
  const [userHealth, productHealth, orderHealth] = await Promise.all([
    breakers.userService.fire('/health'),
    breakers.productService.fire('/health'),
    breakers.orderService.fire('/health')
  ]);

  const services = {
    'user-service': { ok: !userHealth.degraded, state: getBreakerState(breakers.userService), detail: userHealth },
    'product-service': { ok: !productHealth.degraded, state: getBreakerState(breakers.productService), detail: productHealth },
    'order-service': { ok: !orderHealth.degraded, state: getBreakerState(breakers.orderService), detail: orderHealth }
  };

  const allOk = Object.values(services).every((s) => s.ok);
  res.status(allOk ? 200 : 207).json({
    status: allOk ? 'ok' : 'degraded',
    gateway: 'api-gateway',
    database: 'db_reuse',
    services
  });
});

// GET /api/admin/dashboard - aggregated snapshot from user-service, product-service, order-service
app.get('/api/admin/dashboard', async (req, res) => {
  const [usersRes, sellersRes, productsRes, ordersRes] = await Promise.all([
    breakers.userService.fire('/users'),
    breakers.userService.fire('/sellers'),
    breakers.productService.fire('/products'),
    breakers.orderService.fire('/orders')
  ]);

  const users = Array.isArray(usersRes.data) ? usersRes.data : [];
  const sellers = Array.isArray(sellersRes.data) ? sellersRes.data : [];
  const products = Array.isArray(productsRes.data) ? productsRes.data : [];
  const orders = Array.isArray(ordersRes.data) ? ordersRes.data : [];

  const stats = computeDashboardStats(users, sellers, products, orders);

  res.json({
    status: 'success',
    database: 'db_reuse',
    services: {
      userService: !usersRes.degraded && !sellersRes.degraded,
      productService: !productsRes.degraded,
      orderService: !ordersRes.degraded
    },
    users,
    sellers,
    products,
    orders,
    ...stats
  });
});

// Safe static frontend serving (never expose .env, server.js, or service/ files)
app.use('/admin', express.static(path.join(ROOT_DIR, 'admin')));
app.get('/admin', (req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'admin', 'index.html'));
});
app.use('/assets', express.static(path.join(ROOT_DIR, 'assets')));
app.use('/uploads', express.static(path.join(ROOT_DIR, 'public', 'uploads')));
app.use('/public/uploads', express.static(path.join(ROOT_DIR, 'public', 'uploads')));

const SAFE_ROOT_FILES = ['index.html', 'checkout.html', 'pesanan.html', 'seller.html', 'profil.html', 'styles.css', 'seller.css', 'favicon.ico'];
app.get('/', (req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'index.html'));
});
for (const file of SAFE_ROOT_FILES) {
  app.get(`/${file}`, (req, res) => {
    res.sendFile(path.join(ROOT_DIR, file));
  });
}

app.use((req, res) => {
  res.status(404).json({ status: 'error', message: 'Endpoint tidak ditemukan.' });
});

function startServer(port = PORT) {
  return app.listen(port, () => {
    console.log(`\n🚀 API Gateway ReUse Market berjalan di http://127.0.0.1:${port}`);
    console.log(`🛡️  Admin Panel : http://127.0.0.1:${port}/admin`);
    console.log(`🗄️  Database    : db_reuse\n`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
