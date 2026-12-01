const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');

const PORT = parseInt(process.env.ORDER_SERVICE_PORT, 10) || 3003;
const app = createServiceApp('order-service');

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
  const orderIds = orderRows.map((o) => o.id_order);
  const [itemRows] = await db.query(
    `SELECT oi.*, p.id_user AS seller_id_user, p.seller_name, p.category, p.image
     FROM order_items oi
     LEFT JOIN products p ON p.id_product = oi.id_product
     WHERE oi.id_order IN (?)
     ORDER BY oi.id_item ASC`,
    [orderIds]
  );

  const itemsByOrder = new Map();
  for (const item of itemRows) {
    if (!itemsByOrder.has(item.id_order)) itemsByOrder.set(item.id_order, []);
    itemsByOrder.get(item.id_order).push(item);
  }

  return orderRows.map((order) => {
    const items = itemsByOrder.get(order.id_order) || [];
    const totalQty = items.reduce((sum, it) => sum + Number(it.qty || 1), 0);
    const productSummary = items.length === 0
      ? '-'
      : items.length === 1
        ? items[0].title
        : `${items[0].title} (+${items.length - 1} lainnya)`;
    const sellerNames = [...new Set(items.map((it) => it.seller_name).filter(Boolean))];
    return {
      ...order,
      items,
      total_qty: totalQty || 1,
      product_summary: productSummary,
      seller_names: sellerNames
    };
  });
}

// GET /orders - list all orders with items
app.get('/orders', asyncHandler(async (req, res) => {
  const { status = '', search = '', id_user = '', seller_id = '' } = req.query;

  let sql = `
    SELECT o.*, u.nama AS user_name, u.email AS user_email
    FROM orders o
    LEFT JOIN users u ON u.id_user = o.id_user
    WHERE 1=1
  `;
  const params = [];

  if (status) {
    sql += ' AND o.status = ?';
    params.push(status);
  }
  if (id_user) {
    sql += ' AND o.id_user = ?';
    params.push(parseInt(id_user, 10));
  }
  if (seller_id) {
    sql += ` AND EXISTS (
      SELECT 1 FROM order_items oi_s
      JOIN products p_s ON p_s.id_product = oi_s.id_product
      WHERE oi_s.id_order = o.id_order AND p_s.id_user = ?
    )`;
    params.push(parseInt(seller_id, 10));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    sql += ` AND (
      o.order_code LIKE ?
      OR COALESCE(o.customer_name, '') LIKE ?
      OR COALESCE(u.nama, '') LIKE ?
      OR EXISTS (
        SELECT 1 FROM order_items oi2
        WHERE oi2.id_order = o.id_order AND oi2.title LIKE ?
      )
    )`;
    params.push(q, q, q, q);
  }

  sql += ' ORDER BY o.created_at DESC, o.id_order DESC';

  const [orderRows] = await db.query(sql, params);
  const hydrated = await hydrateOrders(orderRows);
  res.json({ status: 'success', data: hydrated });
}));

// GET /orders/:id - single order detail
app.get('/orders/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM orders o
     LEFT JOIN users u ON u.id_user = o.id_user
     WHERE o.id_order = ?`,
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const [order] = await hydrateOrders(rows);
  res.json({ status: 'success', data: order });
}));

// POST /orders - transactional order creation
app.post('/orders', asyncHandler(async (req, res) => {
  const {
    id_user,
    customer_name,
    phone = '',
    address = '',
    shipping_label = 'Kurir ReUse Reguler',
    payment_method = 'QRIS',
    voucher_code = '',
    items = []
  } = req.body;

  if (!id_user || !Array.isArray(items) || !items.length) {
    return res.status(400).json({ status: 'error', message: 'id_user dan minimal 1 item pesanan wajib diisi.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [uRows] = await conn.query('SELECT id_user, nama, no_hp, alamat FROM users WHERE id_user = ?', [id_user]);
    if (!uRows.length) {
      const err = new Error('User tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    let computedTotal = 0;
    const resolvedItems = [];

    for (const item of items) {
      const [pRows] = await conn.query('SELECT * FROM products WHERE id_product = ? FOR UPDATE', [item.id_product]);
      if (!pRows.length) {
        const err = new Error(`Produk #${item.id_product} tidak ditemukan.`);
        err.statusCode = 404;
        throw err;
      }
      const prod = pRows[0];
      if (prod.is_sold_out) {
        const err = new Error(`Produk "${prod.title}" sudah terjual / habis.`);
        err.statusCode = 400;
        throw err;
      }
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      computedTotal += prod.price * qty;
      resolvedItems.push({ id_product: prod.id_product, title: prod.title, price: prod.price, qty });
    }

    const orderCode = `RU-${Date.now().toString().slice(-6)}`;
    const [ordRes] = await conn.query(
      `INSERT INTO orders
        (order_code, id_user, customer_name, phone, address, shipping_label, payment_method, voucher_code, total_price, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        orderCode,
        id_user,
        (customer_name || uRows[0].nama).trim(),
        (phone || uRows[0].no_hp || '').trim(),
        (address || uRows[0].alamat || '').trim(),
        shipping_label,
        payment_method,
        voucher_code,
        req.body.total_price ? parseInt(req.body.total_price, 10) : computedTotal
      ]
    );

    for (const it of resolvedItems) {
      await conn.query(
        'INSERT INTO order_items (id_order, id_product, title, price, qty) VALUES (?, ?, ?, ?, ?)',
        [ordRes.insertId, it.id_product, it.title, it.price, it.qty]
      );
      await conn.query('UPDATE products SET is_sold_out = 1 WHERE id_product = ?', [it.id_product]);
    }

    await conn.commit();
    res.status(201).json({
      status: 'success',
      message: `Pesanan ${orderCode} berhasil dibuat.`,
      id_order: ordRes.insertId,
      order_code: orderCode
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PATCH /orders/:id/status - update order status
app.patch('/orders/:id/status', asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({
      status: 'error',
      message: `Status tidak valid. Pilih salah satu: ${ALLOWED_STATUSES.join(', ')}.`
    });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT * FROM orders WHERE id_order = ? FOR UPDATE', [req.params.id]);
    if (!existing.length) {
      const err = new Error('Pesanan tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    await conn.query('UPDATE orders SET status = ? WHERE id_order = ?', [status, req.params.id]);

    if (status === 'Dibatalkan') {
      const [items] = await conn.query('SELECT id_product FROM order_items WHERE id_order = ?', [req.params.id]);
      for (const it of items) {
        const [[otherActive]] = await conn.query(
          `SELECT COUNT(*) AS cnt
           FROM order_items oi
           JOIN orders o ON o.id_order = oi.id_order
           WHERE oi.id_product = ? AND o.id_order != ? AND o.status != 'Dibatalkan'`,
          [it.id_product, req.params.id]
        );
        if (otherActive.cnt === 0) {
          await conn.query('UPDATE products SET is_sold_out = 0 WHERE id_product = ?', [it.id_product]);
        }
      }
    }

    await conn.commit();
    res.json({
      status: 'success',
      message: `Status pesanan ${existing[0].order_code} diperbarui menjadi "${status}".`
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// DELETE /orders/:id - delete order
app.delete('/orders/:id', asyncHandler(async (req, res) => {
  const [result] = await db.query('DELETE FROM orders WHERE id_order = ?', [req.params.id]);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  res.json({ status: 'success', message: 'Pesanan berhasil dihapus.' });
}));

attachErrorHandlers(app, 'order-service');

app.listen(PORT, () => {
  console.log(`🛒 order-service berjalan di http://127.0.0.1:${PORT} (db_reuse)`);
});
