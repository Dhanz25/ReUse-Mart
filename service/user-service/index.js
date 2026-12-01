const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');

const PORT = parseInt(process.env.USER_SERVICE_PORT, 10) || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'reuse_market_jwt_secret_2026';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const app = createServiceApp('user-service');

function signUserToken(user) {
  return jwt.sign({ id_user: user.id_user, email: user.email }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function sanitizeUser(u) {
  return {
    id_user: u.id_user,
    nama: u.nama,
    name: u.nama,
    email: u.email,
    no_hp: u.no_hp || '',
    kota: u.kota || '',
    alamat: u.alamat || '',
    product_count: Number(u.product_count || 0),
    order_count: Number(u.order_count || 0)
  };
}

// POST /auth/register - register new user into db_reuse.users
app.post('/auth/register', asyncHandler(async (req, res) => {
  const nama = String(req.body.nama || req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const no_hp = String(req.body.no_hp || req.body.phone || '').trim();
  const kota = String(req.body.kota || req.body.city || '').trim();
  const alamat = String(req.body.alamat || req.body.address || '').trim();

  if (nama.length < 2) {
    return res.status(400).json({ status: 'error', message: 'Nama lengkap minimal 2 karakter.' });
  }
  if (!email || !email.includes('@')) {
    return res.status(400).json({ status: 'error', message: 'Format email tidak valid.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ status: 'error', message: 'Password minimal 6 karakter.' });
  }

  const hashed = await bcrypt.hash(password, 10);
  const [result] = await db.query(
    'INSERT INTO users (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
    [nama, email, hashed, no_hp, kota, alamat]
  );

  const [rows] = await db.query('SELECT id_user, nama, email, no_hp, kota, alamat FROM users WHERE id_user = ?', [result.insertId]);
  const user = sanitizeUser(rows[0]);
  const token = signUserToken(user);

  res.status(201).json({
    status: 'success',
    message: 'Registrasi berhasil! Selamat datang di ReUse.',
    token,
    user
  });
}));

// POST /auth/login - authenticate against db_reuse.users
app.post('/auth/login', asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).json({ status: 'error', message: 'Email dan password wajib diisi.' });
  }

  const [rows] = await db.query(
    `SELECT u.*,
            (SELECT COUNT(*) FROM products p WHERE p.id_user = u.id_user) AS product_count,
            (SELECT COUNT(*) FROM orders o WHERE o.id_user = u.id_user) AS order_count
     FROM users u
     WHERE LOWER(u.email) = LOWER(?)
     LIMIT 1`,
    [email]
  );
  if (!rows.length) {
    return res.status(401).json({ status: 'error', message: 'Email atau password salah.' });
  }

  const rawUser = rows[0];
  const storedPass = String(rawUser.password || '');
  const isMatch = storedPass.startsWith('$2')
    ? await bcrypt.compare(password, storedPass)
    : password === storedPass;

  if (!isMatch) {
    return res.status(401).json({ status: 'error', message: 'Email atau password salah.' });
  }

  const user = sanitizeUser(rawUser);
  const token = signUserToken(user);

  res.json({
    status: 'success',
    message: `Berhasil login. Halo, ${user.nama}!`,
    token,
    user
  });
}));

// GET /auth/me - get latest user profile from JWT token
app.get('/auth/me', asyncHandler(async (req, res) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ status: 'error', message: 'Token tidak ditemukan.' });
  }
  let payload;
  try {
    payload = jwt.verify(header.slice(7), JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ status: 'error', message: 'Sesi telah kedaluwarsa, silakan login kembali.' });
  }

  const [rows] = await db.query(
    `SELECT u.id_user, u.nama, u.email, u.no_hp, u.kota, u.alamat,
            COUNT(DISTINCT p.id_product) AS product_count,
            COUNT(DISTINCT o.id_order) AS order_count
     FROM users u
     LEFT JOIN products p ON p.id_user = u.id_user
     LEFT JOIN orders o ON o.id_user = u.id_user
     WHERE u.id_user = ?
     GROUP BY u.id_user, u.nama, u.email, u.no_hp, u.kota, u.alamat`,
    [payload.id_user]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Akun tidak ditemukan.' });
  }

  res.json({ status: 'success', user: sanitizeUser(rows[0]) });
}));

// GET /users - list all users with product & order counts (never expose password)
app.get('/users', asyncHandler(async (req, res) => {
  const { search = '', role = '' } = req.query;
  const q = `%${search.trim()}%`;

  let sql = `
    SELECT
      u.id_user,
      u.nama,
      u.email,
      u.no_hp,
      u.kota,
      u.alamat,
      COUNT(DISTINCT p.id_product) AS product_count,
      COUNT(DISTINCT o.id_order) AS order_count
    FROM users u
    LEFT JOIN products p ON p.id_user = u.id_user
    LEFT JOIN orders o ON o.id_user = u.id_user
    WHERE (u.nama LIKE ? OR u.email LIKE ? OR COALESCE(u.kota, '') LIKE ? OR COALESCE(u.no_hp, '') LIKE ?)
    GROUP BY u.id_user, u.nama, u.email, u.no_hp, u.kota, u.alamat
  `;

  if (role === 'seller') {
    sql += ' HAVING COUNT(DISTINCT p.id_product) > 0';
  } else if (role === 'buyer') {
    sql += ' HAVING COUNT(DISTINCT p.id_product) = 0';
  }

  sql += ' ORDER BY u.id_user DESC';

  const [rows] = await db.query(sql, [q, q, q, q]);
  res.json({ status: 'success', data: rows });
}));

// GET /users/:id - single user detail
app.get('/users/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT u.id_user, u.nama, u.email, u.no_hp, u.kota, u.alamat,
            COUNT(DISTINCT p.id_product) AS product_count,
            COUNT(DISTINCT o.id_order) AS order_count
     FROM users u
     LEFT JOIN products p ON p.id_user = u.id_user
     LEFT JOIN orders o ON o.id_user = u.id_user
     WHERE u.id_user = ?
     GROUP BY u.id_user, u.nama, u.email, u.no_hp, u.kota, u.alamat`,
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }
  res.json({ status: 'success', data: rows[0] });
}));

// POST /users - create new user
app.post('/users', asyncHandler(async (req, res) => {
  const { nama, email, password, no_hp, kota, alamat } = req.body;
  if (!nama || !email) {
    return res.status(400).json({ status: 'error', message: 'Nama dan email wajib diisi.' });
  }

  const rawPassword = password && String(password).trim() ? String(password).trim() : 'password123';
  const hashedPassword = await bcrypt.hash(rawPassword, 10);

  const [result] = await db.query(
    'INSERT INTO users (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
    [nama.trim(), email.trim(), hashedPassword, (no_hp || '').trim(), (kota || '').trim(), (alamat || '').trim()]
  );

  const [created] = await db.query(
    'SELECT id_user, nama, email, no_hp, kota, alamat FROM users WHERE id_user = ?',
    [result.insertId]
  );

  res.status(201).json({
    status: 'success',
    message: `Pengguna "${nama.trim()}" berhasil ditambahkan.`,
    data: created[0]
  });
}));

// PUT /users/:id - update user
app.put('/users/:id', asyncHandler(async (req, res) => {
  const { nama, email, password, no_hp, kota, alamat } = req.body;
  if (!nama || !email) {
    return res.status(400).json({ status: 'error', message: 'Nama dan email wajib diisi.' });
  }

  const [existing] = await db.query('SELECT id_user FROM users WHERE id_user = ?', [req.params.id]);
  if (!existing.length) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }

  if (password && String(password).trim()) {
    const hashed = await bcrypt.hash(String(password).trim(), 10);
    await db.query(
      'UPDATE users SET nama = ?, email = ?, password = ?, no_hp = ?, kota = ?, alamat = ? WHERE id_user = ?',
      [nama.trim(), email.trim(), hashed, (no_hp || '').trim(), (kota || '').trim(), (alamat || '').trim(), req.params.id]
    );
  } else {
    await db.query(
      'UPDATE users SET nama = ?, email = ?, no_hp = ?, kota = ?, alamat = ? WHERE id_user = ?',
      [nama.trim(), email.trim(), (no_hp || '').trim(), (kota || '').trim(), (alamat || '').trim(), req.params.id]
    );
  }

  const [updated] = await db.query(
    'SELECT id_user, nama, email, no_hp, kota, alamat FROM users WHERE id_user = ?',
    [req.params.id]
  );

  res.json({
    status: 'success',
    message: `Pengguna "${nama.trim()}" berhasil diperbarui.`,
    data: updated[0]
  });
}));

// DELETE /users/:id - remove user
app.delete('/users/:id', asyncHandler(async (req, res) => {
  const [result] = await db.query('DELETE FROM users WHERE id_user = ?', [req.params.id]);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }
  res.json({ status: 'success', message: 'Pengguna berhasil dihapus.' });
}));

// GET /sellers - derived from users + products + order_items in db_reuse
app.get('/sellers', asyncHandler(async (req, res) => {
  const { verified = '', search = '' } = req.query;

  let sql = `
    SELECT
      p.id_user,
      COALESCE(NULLIF(TRIM(p.seller_name), ''), u.nama) AS seller_name,
      u.nama AS owner_name,
      u.email,
      u.no_hp,
      MAX(COALESCE(NULLIF(TRIM(p.city), ''), u.kota, '-')) AS city,
      COUNT(DISTINCT p.id_product) AS total_products,
      SUM(CASE WHEN p.is_sold_out = 0 THEN 1 ELSE 0 END) AS active_products,
      SUM(CASE WHEN p.is_sold_out = 1 THEN 1 ELSE 0 END) AS sold_products,
      MAX(p.verified) AS verified,
      GROUP_CONCAT(DISTINCT p.sell_type) AS sell_types,
      COALESCE(MAX(s.total_sales), 0) AS total_sales
    FROM products p
    JOIN users u ON u.id_user = p.id_user
    LEFT JOIN (
      SELECT
        p2.id_user,
        COALESCE(NULLIF(TRIM(p2.seller_name), ''), u2.nama) AS seller_key,
        SUM(oi.price * oi.qty) AS total_sales
      FROM order_items oi
      JOIN orders o ON o.id_order = oi.id_order
      JOIN products p2 ON p2.id_product = oi.id_product
      JOIN users u2 ON u2.id_user = p2.id_user
      WHERE o.status != 'Dibatalkan'
      GROUP BY p2.id_user, COALESCE(NULLIF(TRIM(p2.seller_name), ''), u2.nama)
    ) s ON s.id_user = p.id_user AND s.seller_key = COALESCE(NULLIF(TRIM(p.seller_name), ''), u.nama)
    GROUP BY p.id_user, COALESCE(NULLIF(TRIM(p.seller_name), ''), u.nama), u.nama, u.email, u.no_hp
  `;

  const havingClauses = [];
  const params = [];

  if (verified === '1' || verified === '0') {
    havingClauses.push('MAX(p.verified) = ?');
    params.push(Number(verified));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    havingClauses.push('(seller_name LIKE ? OR u.nama LIKE ? OR u.email LIKE ?)');
    params.push(q, q, q);
  }
  if (havingClauses.length) {
    sql += ' HAVING ' + havingClauses.join(' AND ');
  }

  sql += ' ORDER BY total_sales DESC, total_products DESC';

  const [rows] = await db.query(sql, params);
  res.json({ status: 'success', data: rows });
}));

// POST /sellers - register seller (existing or new user) with initial product in db_reuse
app.post('/sellers', asyncHandler(async (req, res) => {
  const {
    id_user,
    owner_name,
    email,
    password,
    no_hp,
    city,
    seller_name,
    sell_type = 'mandiri',
    verified = 1,
    product_title,
    category = 'Lainnya',
    price
  } = req.body;

  if (!seller_name || !product_title || !price) {
    return res.status(400).json({
      status: 'error',
      message: 'Nama toko, judul produk awal, dan harga produk wajib diisi.'
    });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    let targetUserId = id_user ? parseInt(id_user, 10) : null;
    let targetCity = (city || '').trim();

    if (targetUserId) {
      const [uRows] = await conn.query('SELECT id_user, kota FROM users WHERE id_user = ?', [targetUserId]);
      if (!uRows.length) {
        const err = new Error('User pemilik tidak ditemukan.');
        err.statusCode = 404;
        throw err;
      }
      if (!targetCity) targetCity = uRows[0].kota || '';
    } else {
      if (!owner_name || !email) {
        const err = new Error('Nama pemilik dan email wajib diisi untuk akun penjual baru.');
        err.statusCode = 400;
        throw err;
      }
      const hashed = await bcrypt.hash((password && String(password).trim()) || 'password123', 10);
      const [uRes] = await conn.query(
        'INSERT INTO users (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
        [owner_name.trim(), email.trim(), hashed, (no_hp || '').trim(), targetCity, targetCity]
      );
      targetUserId = uRes.insertId;
    }

    await conn.query(
      `INSERT INTO products
        (id_user, title, category, price, original_price, condition_pct, city, seller_name, sell_type, verified, is_sold_out, co2_saved, image, description)
       VALUES (?, ?, ?, ?, 0, 90, ?, ?, ?, ?, 0, 5, 'assets/prod_kursi.jpg', '')`,
      [
        targetUserId,
        product_title.trim(),
        category,
        parseInt(price, 10) || 0,
        targetCity || 'Purwokerto',
        seller_name.trim(),
        sell_type === 'titip_jual' ? 'titip_jual' : 'mandiri',
        Number(verified) ? 1 : 0
      ]
    );

    await conn.commit();
    res.status(201).json({
      status: 'success',
      message: `Penjual "${seller_name.trim()}" berhasil ditambahkan.`,
      id_user: targetUserId
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PUT /sellers/:id_user - update seller store details & owner info
app.put('/sellers/:id_user', asyncHandler(async (req, res) => {
  const { seller_name, old_seller_name, owner_name, no_hp, city, verified } = req.body;
  if (!seller_name || !owner_name) {
    return res.status(400).json({ status: 'error', message: 'Nama toko dan nama pemilik wajib diisi.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [uRes] = await conn.query(
      'UPDATE users SET nama = ?, no_hp = COALESCE(?, no_hp), kota = COALESCE(?, kota) WHERE id_user = ?',
      [owner_name.trim(), no_hp !== undefined ? no_hp.trim() : null, city !== undefined ? city.trim() : null, req.params.id_user]
    );
    if (!uRes.affectedRows) {
      const err = new Error('Penjual tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    const params = [seller_name.trim()];
    let prodSql = 'UPDATE products SET seller_name = ?';
    if (city !== undefined && city.trim()) {
      prodSql += ', city = ?';
      params.push(city.trim());
    }
    if (verified !== undefined) {
      prodSql += ', verified = ?';
      params.push(Number(verified) ? 1 : 0);
    }
    prodSql += ' WHERE id_user = ?';
    params.push(req.params.id_user);

    if (old_seller_name) {
      prodSql += ' AND seller_name = ?';
      params.push(old_seller_name);
    }

    await conn.query(prodSql, params);
    await conn.commit();

    res.json({ status: 'success', message: `Toko "${seller_name.trim()}" berhasil diperbarui.` });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PATCH /sellers/:id_user/verify - toggle verification on seller products
app.patch('/sellers/:id_user/verify', asyncHandler(async (req, res) => {
  const { verified, seller_name } = req.body;
  const val = Number(verified) ? 1 : 0;

  let sql = 'UPDATE products SET verified = ? WHERE id_user = ?';
  const params = [val, req.params.id_user];

  if (seller_name) {
    sql += ' AND seller_name = ?';
    params.push(seller_name);
  }

  const [result] = await db.query(sql, params);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Produk penjual tidak ditemukan.' });
  }

  res.json({
    status: 'success',
    message: val ? 'Penjual berhasil diverifikasi.' : 'Verifikasi penjual dicabut.'
  });
}));

attachErrorHandlers(app, 'user-service');

app.listen(PORT, () => {
  console.log(`👤 user-service berjalan di http://127.0.0.1:${PORT} (db_reuse)`);
});
