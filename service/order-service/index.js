const jwt = require('jsonwebtoken');
const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');

const PORT = parseInt(process.env.ORDER_SERVICE_PORT, 10) || 3003;
const JWT_SECRET = process.env.JWT_SECRET || 'reuse_market_jwt_secret_2026';
const app = createServiceApp('order-service');

function requireCartAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({
      status: 'error',
      message: 'Silakan login terlebih dahulu untuk mengakses keranjang.'
    });
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const idPengguna = Number(payload.id_pengguna || payload.id_user || 0);
    if (!idPengguna) {
      return res.status(401).json({ status: 'error', message: 'Sesi login tidak valid.' });
    }
    req.authUserId = idPengguna;
    return next();
  } catch (err) {
    return res.status(401).json({
      status: 'error',
      message: 'Sesi login telah berakhir, silakan login kembali.'
    });
  }
}

const ALLOWED_STATUSES = [
  'Pending',
  'Menunggu diproses',
  'Diproses',
  'Dikonfirmasi & Dikemas',
  'Dalam Pengiriman',
  'Selesai',
  'Pesanan Selesai',
  'Dibatalkan'
];

async function hydrateOrders(orderRows) {
  if (!orderRows.length) return [];
  const orderIds = orderRows.map((o) => o.id_pesanan);
  const [itemRows] = await db.query(
    `SELECT dp.*, p.id_pengguna AS seller_id_pengguna, p.nama_penjual, p.kategori, p.gambar
     FROM detail_pesanan dp
     LEFT JOIN produk p ON p.id_produk = dp.id_produk
     WHERE dp.id_pesanan IN (?)
     ORDER BY dp.id_detail ASC`,
    [orderIds]
  );

  const itemsByOrder = new Map();
  for (const item of itemRows) {
    if (!itemsByOrder.has(item.id_pesanan)) itemsByOrder.set(item.id_pesanan, []);
    itemsByOrder.get(item.id_pesanan).push(item);
  }

  return orderRows.map((order) => {
    const items = itemsByOrder.get(order.id_pesanan) || [];
    const totalQty = items.reduce((sum, it) => sum + Number(it.jumlah || 1), 0);
    const productSummary = items.length === 0
      ? '-'
      : items.length === 1
        ? items[0].nama_barang
        : `${items[0].nama_barang} (+${items.length - 1} lainnya)`;
    const sellerNames = [...new Set(items.map((it) => it.nama_penjual).filter(Boolean))];
    return {
      ...order,
      items,
      total_qty: totalQty || 1,
      product_summary: productSummary,
      seller_names: sellerNames
    };
  });
}

// GET /orders - list all pesanan with detail_pesanan
app.get('/orders', asyncHandler(async (req, res) => {
  const status = req.query.status_pesanan ?? req.query.status ?? '';
  const search = req.query.search ?? '';
  const idPengguna = req.query.id_pengguna ?? req.query.id_user ?? '';
  const sellerId = req.query.seller_id ?? '';

  let sql = `
    SELECT o.*, u.nama AS user_name, u.email AS user_email
    FROM pesanan o
    LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
    WHERE 1=1
  `;
  const params = [];

  if (status) {
    sql += ' AND o.status_pesanan = ?';
    params.push(status);
  }
  if (idPengguna) {
    sql += ' AND o.id_pengguna = ?';
    params.push(parseInt(idPengguna, 10));
  }
  if (sellerId) {
    sql += ` AND EXISTS (
      SELECT 1 FROM detail_pesanan dp_s
      JOIN produk p_s ON p_s.id_produk = dp_s.id_produk
      WHERE dp_s.id_pesanan = o.id_pesanan AND p_s.id_pengguna = ?
    )`;
    params.push(parseInt(sellerId, 10));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    sql += ` AND (
      o.kode_pesanan LIKE ?
      OR COALESCE(o.nama_penerima, '') LIKE ?
      OR COALESCE(u.nama, '') LIKE ?
      OR EXISTS (
        SELECT 1 FROM detail_pesanan dp2
        WHERE dp2.id_pesanan = o.id_pesanan AND dp2.nama_barang LIKE ?
      )
    )`;
    params.push(q, q, q, q);
  }

  sql += ' ORDER BY o.tanggal_pesan DESC, o.id_pesanan DESC';

  const [orderRows] = await db.query(sql, params);
  const hydrated = await hydrateOrders(orderRows);
  res.json({ status: 'success', data: hydrated });
}));

// GET /orders/:id - single pesanan detail
app.get('/orders/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ?`,
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const [order] = await hydrateOrders(rows);
  res.json({ status: 'success', data: order });
}));

// POST /orders - transactional pesanan creation
app.post('/orders', asyncHandler(async (req, res) => {
  const idPengguna = req.body.id_pengguna ?? req.body.id_user;
  const namaPenerima = req.body.nama_penerima ?? req.body.customer_name;
  const noHp = req.body.no_hp ?? req.body.phone ?? '';
  const alamat = req.body.alamat ?? req.body.address ?? '';
  const opsiPengiriman = req.body.opsi_pengiriman ?? req.body.shipping_label ?? 'Kurir ReUse Reguler';
  const metodePembayaran = req.body.metode_pembayaran ?? req.body.payment_method ?? 'QRIS';
  const kodeVoucher = req.body.kode_voucher ?? req.body.voucher_code ?? '';
  const totalHargaRaw = req.body.total_harga ?? req.body.total_price;
  const items = req.body.items || [];

  if (!idPengguna || !Array.isArray(items) || !items.length) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna dan minimal 1 item pesanan wajib diisi.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [uRows] = await conn.query('SELECT id_pengguna, nama, no_hp, alamat FROM pengguna WHERE id_pengguna = ?', [idPengguna]);
    if (!uRows.length) {
      const err = new Error('Pengguna tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    let computedTotal = 0;
    const resolvedItems = [];

    for (const item of items) {
      const prodId = item.id_produk ?? item.id_product;
      const [pRows] = await conn.query('SELECT * FROM produk WHERE id_produk = ? FOR UPDATE', [prodId]);
      if (!pRows.length) {
        const err = new Error(`Produk #${prodId} tidak ditemukan.`);
        err.statusCode = 404;
        throw err;
      }
      const prod = pRows[0];
      if (prod.terjual) {
        const err = new Error(`Produk "${prod.nama_barang}" sudah terjual / habis.`);
        err.statusCode = 400;
        throw err;
      }
      const jumlah = Math.max(1, parseInt(item.jumlah ?? item.qty, 10) || 1);
      computedTotal += prod.harga * jumlah;
      resolvedItems.push({ id_produk: prod.id_produk, nama_barang: prod.nama_barang, harga: prod.harga, jumlah });
    }

    const kodePesanan = `RU-${Date.now().toString().slice(-6)}`;
    const [ordRes] = await conn.query(
      `INSERT INTO pesanan
        (kode_pesanan, id_pengguna, nama_penerima, no_hp, alamat, opsi_pengiriman, metode_pembayaran, kode_voucher, total_harga, status_pesanan)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu diproses')`,
      [
        kodePesanan,
        idPengguna,
        (namaPenerima || uRows[0].nama).trim(),
        (noHp || uRows[0].no_hp || '').trim(),
        (alamat || uRows[0].alamat || '').trim(),
        opsiPengiriman,
        metodePembayaran,
        kodeVoucher,
        totalHargaRaw !== undefined ? parseInt(totalHargaRaw, 10) : computedTotal
      ]
    );

    for (const it of resolvedItems) {
      await conn.query(
        'INSERT INTO detail_pesanan (id_pesanan, id_produk, nama_barang, harga, jumlah) VALUES (?, ?, ?, ?, ?)',
        [ordRes.insertId, it.id_produk, it.nama_barang, it.harga, it.jumlah]
      );
      await conn.query('UPDATE produk SET terjual = 1 WHERE id_produk = ?', [it.id_produk]);
      await conn.query('DELETE FROM keranjang WHERE id_pengguna = ? AND id_produk = ?', [idPengguna, it.id_produk]);
    }

    await conn.commit();
    res.status(201).json({
      status: 'success',
      message: `Pesanan ${kodePesanan} berhasil dibuat.`,
      id_pesanan: ordRes.insertId,
      kode_pesanan: kodePesanan
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PATCH /orders/:id/status - update status_pesanan
app.patch('/orders/:id/status', asyncHandler(async (req, res) => {
  const status = req.body.status_pesanan ?? req.body.status;
  if (!ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({
      status: 'error',
      message: `Status tidak valid. Pilih salah satu: ${ALLOWED_STATUSES.join(', ')}.`
    });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT * FROM pesanan WHERE id_pesanan = ? FOR UPDATE', [req.params.id]);
    if (!existing.length) {
      const err = new Error('Pesanan tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    await conn.query('UPDATE pesanan SET status_pesanan = ? WHERE id_pesanan = ?', [status, req.params.id]);

    if (status === 'Dibatalkan') {
      const [items] = await conn.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [req.params.id]);
      for (const it of items) {
        const [[otherActive]] = await conn.query(
          `SELECT COUNT(*) AS cnt
           FROM detail_pesanan dp
           JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
           WHERE dp.id_produk = ? AND o.id_pesanan != ? AND o.status_pesanan != 'Dibatalkan'`,
          [it.id_produk, req.params.id]
        );
        if (otherActive.cnt === 0) {
          await conn.query('UPDATE produk SET terjual = 0 WHERE id_produk = ?', [it.id_produk]);
        }
      }
    }

    await conn.commit();
    res.json({
      status: 'success',
      message: `Status pesanan ${existing[0].kode_pesanan} diperbarui menjadi "${status}".`
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// DELETE /orders/:id - delete pesanan
app.delete('/orders/:id', asyncHandler(async (req, res) => {
  const [result] = await db.query('DELETE FROM pesanan WHERE id_pesanan = ?', [req.params.id]);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  res.json({ status: 'success', message: 'Pesanan berhasil dihapus.' });
}));

// GET /cart?id_pengguna=... - list items in keranjang (login required)
app.get('/cart', requireCartAuth, asyncHandler(async (req, res) => {
  const reqId = req.query.id_pengguna ?? req.query.id_user;
  const idPengguna = reqId ? parseInt(reqId, 10) : req.authUserId;
  if (!idPengguna || idPengguna !== req.authUserId) {
    return res.status(403).json({ status: 'error', message: 'Akses keranjang tidak diizinkan.' });
  }
  const [rows] = await db.query(
    `SELECT k.id_keranjang, k.id_pengguna, k.id_produk, k.jumlah,
            p.nama_barang, p.harga, p.gambar, p.terjual
     FROM keranjang k
     JOIN produk p ON p.id_produk = k.id_produk
     WHERE k.id_pengguna = ?
     ORDER BY k.id_keranjang DESC`,
    [idPengguna]
  );
  res.json({ status: 'success', data: rows });
}));

// POST /cart - add or update item in keranjang (login required)
app.post('/cart', requireCartAuth, asyncHandler(async (req, res) => {
  const reqId = req.body.id_pengguna ?? req.body.id_user;
  const idPengguna = reqId ? parseInt(reqId, 10) : req.authUserId;
  const idProduk = parseInt(req.body.id_produk ?? req.body.id_product, 10);
  const jumlah = Math.max(1, parseInt(req.body.jumlah ?? req.body.qty, 10) || 1);

  if (!idPengguna || idPengguna !== req.authUserId) {
    return res.status(403).json({ status: 'error', message: 'Akses keranjang tidak diizinkan.' });
  }
  if (!idProduk) {
    return res.status(400).json({ status: 'error', message: 'id_produk wajib diisi.' });
  }

  const [prodRows] = await db.query('SELECT id_produk, terjual FROM produk WHERE id_produk = ?', [idProduk]);
  if (!prodRows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  if (Number(prodRows[0].terjual) === 1) {
    return res.status(400).json({ status: 'error', message: 'Maaf, produk ini sudah terjual.' });
  }

  const [existing] = await db.query(
    'SELECT id_keranjang FROM keranjang WHERE id_pengguna = ? AND id_produk = ?',
    [idPengguna, idProduk]
  );
  if (existing.length) {
    await db.query('UPDATE keranjang SET jumlah = ? WHERE id_keranjang = ?', [jumlah, existing[0].id_keranjang]);
    return res.json({ status: 'success', id_keranjang: existing[0].id_keranjang, message: 'Keranjang diperbarui.' });
  }

  const [result] = await db.query(
    'INSERT INTO keranjang (id_pengguna, id_produk, jumlah) VALUES (?, ?, ?)',
    [idPengguna, idProduk, jumlah]
  );
  res.status(201).json({ status: 'success', id_keranjang: result.insertId, message: 'Ditambahkan ke keranjang.' });
}));

// DELETE /cart/:id_pengguna/:id_produk - remove 1 item from keranjang (login required)
app.delete('/cart/:id_pengguna/:id_produk', requireCartAuth, asyncHandler(async (req, res) => {
  const idPengguna = parseInt(req.params.id_pengguna, 10);
  if (!idPengguna || idPengguna !== req.authUserId) {
    return res.status(403).json({ status: 'error', message: 'Akses keranjang tidak diizinkan.' });
  }
  await db.query('DELETE FROM keranjang WHERE id_pengguna = ? AND id_produk = ?', [
    idPengguna,
    req.params.id_produk
  ]);
  res.json({ status: 'success', message: 'Item dihapus dari keranjang.' });
}));

attachErrorHandlers(app, 'order-service');

function startServer(port = PORT) {
  return app.listen(port, () => {
    console.log(`🛒 order-service berjalan di http://127.0.0.1:${port} (db_reuse)`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
