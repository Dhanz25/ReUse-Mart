const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');
const { getSettings } = require('../shared/settings');

const PORT = parseInt(process.env.PRODUCT_SERVICE_PORT, 10) || 3002;
const app = createServiceApp('product-service');

const CATEGORY_IMAGES = {
  Furnitur: 'assets/prod_kursi.jpg',
  Mebel: 'assets/prod_kursi.jpg',
  Fashion: 'assets/prod_jaket.jpg',
  Pakaian: 'assets/prod_jaket.jpg',
  Elektronik: 'assets/prod_laptop.jpg',
  Dekorasi: 'assets/prod_lampu.jpg',
  Kamera: 'assets/prod_kamera.jpg',
  Buku: 'assets/prod_buku.jpg',
  Sepatu: 'assets/prod_sepatu.jpg',
  Sepeda: 'assets/prod_sepeda.jpg',
  Kendaraan: 'assets/prod_sepeda.jpg'
};

// GET /products - list products with owner info and sold count
app.get('/products', asyncHandler(async (req, res) => {
  const { category = '', status = '', verified = '', sell_type = '', search = '', id_user = '' } = req.query;

  let sql = `
    SELECT
      p.*,
      u.nama AS owner_name,
      u.email AS owner_email,
      COALESCE(s.sold_qty, 0) AS sold_qty
    FROM products p
    LEFT JOIN users u ON u.id_user = p.id_user
    LEFT JOIN (
      SELECT oi.id_product, SUM(oi.qty) AS sold_qty
      FROM order_items oi
      JOIN orders o ON o.id_order = oi.id_order
      WHERE o.status != 'Dibatalkan'
      GROUP BY oi.id_product
    ) s ON s.id_product = p.id_product
    WHERE 1=1
  `;
  const params = [];

  if (category) {
    sql += ' AND p.category = ?';
    params.push(category);
  }
  if (status === 'available' || status === 'Aktif') {
    sql += ' AND p.is_sold_out = 0';
  } else if (status === 'sold_out' || status === 'Habis') {
    sql += ' AND p.is_sold_out = 1';
  }
  if (verified === '1' || verified === '0') {
    sql += ' AND p.verified = ?';
    params.push(Number(verified));
  }
  if (sell_type) {
    sql += ' AND p.sell_type = ?';
    params.push(sell_type);
  }
  if (id_user) {
    sql += ' AND p.id_user = ?';
    params.push(parseInt(id_user, 10));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    sql += ' AND (p.title LIKE ? OR COALESCE(p.seller_name, "") LIKE ? OR COALESCE(p.city, "") LIKE ?)';
    params.push(q, q, q);
  }

  sql += ' ORDER BY p.id_product DESC';

  const [rows] = await db.query(sql, params);
  res.json({ status: 'success', data: rows });
}));

// GET /products/:id - single product
app.get('/products/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT p.*, u.nama AS owner_name, u.email AS owner_email
     FROM products p
     LEFT JOIN users u ON u.id_user = p.id_user
     WHERE p.id_product = ?`,
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  res.json({ status: 'success', data: rows[0] });
}));

// POST /products - create product
app.post('/products', asyncHandler(async (req, res) => {
  const {
    id_user,
    title,
    category = 'Lainnya',
    price,
    original_price = 0,
    condition_pct = 90,
    city,
    seller_name,
    sell_type = 'mandiri',
    verified = 0,
    is_sold_out = 0,
    co2_saved = 5,
    image,
    description = ''
  } = req.body;

  if (!id_user || !title || price === undefined || price === '') {
    return res.status(400).json({ status: 'error', message: 'id_user, judul produk, dan harga wajib diisi.' });
  }

  const [userRows] = await db.query('SELECT id_user, nama, kota FROM users WHERE id_user = ?', [id_user]);
  if (!userRows.length) {
    return res.status(404).json({ status: 'error', message: 'Pemilik (user) tidak ditemukan.' });
  }

  const resolvedSeller = (seller_name || '').trim() || userRows[0].nama;
  const resolvedCity = (city || '').trim() || userRows[0].kota || 'Purwokerto';
  const resolvedImage = (image || '').trim() || CATEGORY_IMAGES[category] || 'assets/prod_kursi.jpg';
  const isAdminReq = req.headers['x-admin-panel'] === 'true';
  const resolvedVerified = isAdminReq && req.body.verified !== undefined
    ? (Number(verified) ? 1 : 0)
    : (getSettings().manualSellerApproval ? 0 : 1);

  const [result] = await db.query(
    `INSERT INTO products
      (id_user, title, category, price, original_price, condition_pct, city, seller_name, sell_type, verified, is_sold_out, co2_saved, image, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      parseInt(id_user, 10),
      title.trim(),
      category,
      parseInt(price, 10) || 0,
      parseInt(original_price, 10) || 0,
      parseInt(condition_pct, 10) || 90,
      resolvedCity,
      resolvedSeller,
      sell_type === 'titip_jual' ? 'titip_jual' : 'mandiri',
      resolvedVerified,
      Number(is_sold_out) ? 1 : 0,
      parseInt(co2_saved, 10) || 0,
      resolvedImage,
      description.trim()
    ]
  );

  const [created] = await db.query('SELECT * FROM products WHERE id_product = ?', [result.insertId]);
  res.status(201).json({
    status: 'success',
    message: `Produk "${title.trim()}" berhasil ditambahkan.`,
    data: created[0]
  });
}));

// PUT /products/:id - update product
app.put('/products/:id', asyncHandler(async (req, res) => {
  const [existingRows] = await db.query('SELECT * FROM products WHERE id_product = ?', [req.params.id]);
  if (!existingRows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  const cur = existingRows[0];

  const {
    id_user = cur.id_user,
    title = cur.title,
    category = cur.category,
    price = cur.price,
    original_price = cur.original_price,
    condition_pct = cur.condition_pct,
    city = cur.city,
    seller_name = cur.seller_name,
    sell_type = cur.sell_type,
    verified = cur.verified,
    is_sold_out = cur.is_sold_out,
    co2_saved = cur.co2_saved,
    image = cur.image,
    description = cur.description
  } = req.body;

  if (!title || price === undefined) {
    return res.status(400).json({ status: 'error', message: 'Judul dan harga wajib diisi.' });
  }

  await db.query(
    `UPDATE products
     SET id_user = ?, title = ?, category = ?, price = ?, original_price = ?, condition_pct = ?,
         city = ?, seller_name = ?, sell_type = ?, verified = ?, is_sold_out = ?, co2_saved = ?,
         image = ?, description = ?
     WHERE id_product = ?`,
    [
      parseInt(id_user, 10),
      String(title).trim(),
      category,
      parseInt(price, 10) || 0,
      parseInt(original_price, 10) || 0,
      parseInt(condition_pct, 10) || 90,
      (city || '').trim(),
      (seller_name || '').trim(),
      sell_type === 'titip_jual' ? 'titip_jual' : 'mandiri',
      Number(verified) ? 1 : 0,
      Number(is_sold_out) ? 1 : 0,
      parseInt(co2_saved, 10) || 0,
      (image || '').trim() || CATEGORY_IMAGES[category] || 'assets/prod_kursi.jpg',
      (description || '').trim(),
      req.params.id
    ]
  );

  const [updated] = await db.query('SELECT * FROM products WHERE id_product = ?', [req.params.id]);
  res.json({
    status: 'success',
    message: `Produk "${String(title).trim()}" berhasil diperbarui.`,
    data: updated[0]
  });
}));

// PATCH /products/:id/status - toggle is_sold_out / verified
app.patch('/products/:id/status', asyncHandler(async (req, res) => {
  const { is_sold_out, verified } = req.body;
  const fields = [];
  const params = [];

  if (is_sold_out !== undefined) {
    fields.push('is_sold_out = ?');
    params.push(Number(is_sold_out) ? 1 : 0);
  }
  if (verified !== undefined) {
    fields.push('verified = ?');
    params.push(Number(verified) ? 1 : 0);
  }
  if (!fields.length) {
    return res.status(400).json({ status: 'error', message: 'Minimal satu field status wajib diisi.' });
  }

  params.push(req.params.id);
  const [result] = await db.query(`UPDATE products SET ${fields.join(', ')} WHERE id_product = ?`, params);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }

  const [updated] = await db.query('SELECT * FROM products WHERE id_product = ?', [req.params.id]);
  res.json({ status: 'success', message: 'Status produk diperbarui.', data: updated[0] });
}));

// DELETE /products/:id - delete product
app.delete('/products/:id', asyncHandler(async (req, res) => {
  const [result] = await db.query('DELETE FROM products WHERE id_product = ?', [req.params.id]);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  res.json({ status: 'success', message: 'Produk berhasil dihapus.' });
}));

attachErrorHandlers(app, 'product-service');

app.listen(PORT, () => {
  console.log(`📦 product-service berjalan di http://127.0.0.1:${PORT} (db_reuse)`);
});
