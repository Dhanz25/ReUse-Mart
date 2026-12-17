const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');

const PORT = parseInt(process.env.USER_SERVICE_PORT, 10) || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'reuse_market_jwt_secret_2026';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const app = createServiceApp('user-service');

async function ensureSellerProfileTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS profil_penjual (
      id_penjual INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
      id_pengguna INT(11) NOT NULL UNIQUE,
      nama_toko VARCHAR(100) NOT NULL,
      kota_toko VARCHAR(50) NOT NULL DEFAULT 'Purwokerto',
      alamat_toko TEXT NOT NULL,
      no_hp_toko VARCHAR(20) NOT NULL,
      metode_pencairan ENUM('Bank', 'E-Wallet') NOT NULL DEFAULT 'Bank',
      provider_pencairan VARCHAR(50) NOT NULL,
      nomor_rekening VARCHAR(50) NOT NULL,
      atas_nama VARCHAR(100) NOT NULL,
      deskripsi_toko TEXT DEFAULT NULL,
      dibuat_pada DATETIME DEFAULT CURRENT_TIMESTAMP(),
      diperbarui_pada DATETIME DEFAULT CURRENT_TIMESTAMP() ON UPDATE CURRENT_TIMESTAMP(),
      CONSTRAINT profil_penjual_ibfk_1
        FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
}

function signUserToken(user) {
  return jwt.sign({ id_pengguna: user.id_pengguna, email: user.email }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function sanitizeUser(u) {
  return {
    id_pengguna: u.id_pengguna,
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

// POST /auth/register - register new user into db_reuse.pengguna
app.post('/auth/register', asyncHandler(async (req, res) => {
  const nama = String(req.body.nama || req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const no_hp = String(req.body.no_hp || req.body.phone || '').trim();
  const kota = String(req.body.kota || req.body.city || 'Purwokerto').trim() || 'Purwokerto';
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
    'INSERT INTO pengguna (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
    [nama, email, hashed, no_hp, kota, alamat]
  );

  const [rows] = await db.query(
    'SELECT id_pengguna, nama, email, no_hp, kota, alamat FROM pengguna WHERE id_pengguna = ?',
    [result.insertId]
  );
  const user = sanitizeUser(rows[0]);
  const token = signUserToken(user);

  res.status(201).json({
    status: 'success',
    message: 'Registrasi berhasil! Selamat datang di ReUse.',
    token,
    user
  });
}));

// POST /auth/login - authenticate against db_reuse.pengguna
app.post('/auth/login', asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).json({ status: 'error', message: 'Email dan password wajib diisi.' });
  }

  const [rows] = await db.query(
    `SELECT u.*,
            (SELECT COUNT(*) FROM produk p WHERE p.id_pengguna = u.id_pengguna) AS product_count,
            (SELECT COUNT(*) FROM pesanan o WHERE o.id_pengguna = u.id_pengguna) AS order_count
     FROM pengguna u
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

  const userId = payload.id_pengguna || payload.id_user;
  const [rows] = await db.query(
    `SELECT u.id_pengguna, u.nama, u.email, u.no_hp, u.kota, u.alamat,
            COUNT(DISTINCT p.id_produk) AS product_count,
            COUNT(DISTINCT o.id_pesanan) AS order_count
     FROM pengguna u
     LEFT JOIN produk p ON p.id_pengguna = u.id_pengguna
     LEFT JOIN pesanan o ON o.id_pengguna = u.id_pengguna
     WHERE u.id_pengguna = ?
     GROUP BY u.id_pengguna, u.nama, u.email, u.no_hp, u.kota, u.alamat`,
    [userId]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Akun tidak ditemukan.' });
  }

  res.json({ status: 'success', user: sanitizeUser(rows[0]) });
}));

// GET /users - list all pengguna with product & order counts (never expose password)
app.get('/users', asyncHandler(async (req, res) => {
  const { search = '', role = '' } = req.query;
  const q = `%${search.trim()}%`;

  let sql = `
    SELECT
      u.id_pengguna,
      u.nama,
      u.email,
      u.no_hp,
      u.kota,
      u.alamat,
      COUNT(DISTINCT p.id_produk) AS product_count,
      COUNT(DISTINCT o.id_pesanan) AS order_count
    FROM pengguna u
    LEFT JOIN produk p ON p.id_pengguna = u.id_pengguna
    LEFT JOIN pesanan o ON o.id_pengguna = u.id_pengguna
    WHERE (u.nama LIKE ? OR u.email LIKE ? OR COALESCE(u.kota, '') LIKE ? OR COALESCE(u.no_hp, '') LIKE ?)
    GROUP BY u.id_pengguna, u.nama, u.email, u.no_hp, u.kota, u.alamat
  `;

  if (role === 'seller') {
    sql += ' HAVING COUNT(DISTINCT p.id_produk) > 0';
  } else if (role === 'buyer') {
    sql += ' HAVING COUNT(DISTINCT p.id_produk) = 0';
  }

  sql += ' ORDER BY u.id_pengguna DESC';

  const [rows] = await db.query(sql, [q, q, q, q]);
  res.json({ status: 'success', data: rows });
}));

// GET /users/:id - single pengguna detail
app.get('/users/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT u.id_pengguna, u.nama, u.email, u.no_hp, u.kota, u.alamat,
            COUNT(DISTINCT p.id_produk) AS product_count,
            COUNT(DISTINCT o.id_pesanan) AS order_count
     FROM pengguna u
     LEFT JOIN produk p ON p.id_pengguna = u.id_pengguna
     LEFT JOIN pesanan o ON o.id_pengguna = u.id_pengguna
     WHERE u.id_pengguna = ?
     GROUP BY u.id_pengguna, u.nama, u.email, u.no_hp, u.kota, u.alamat`,
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }
  res.json({ status: 'success', data: rows[0] });
}));

// POST /users - create new pengguna
app.post('/users', asyncHandler(async (req, res) => {
  const { nama, email, password, no_hp, kota, alamat } = req.body;
  if (!nama || !email) {
    return res.status(400).json({ status: 'error', message: 'Nama dan email wajib diisi.' });
  }

  const rawPassword = password && String(password).trim() ? String(password).trim() : 'password123';
  const hashedPassword = await bcrypt.hash(rawPassword, 10);

  const [result] = await db.query(
    'INSERT INTO pengguna (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
    [
      nama.trim(),
      email.trim(),
      hashedPassword,
      (no_hp || '').trim(),
      (kota || '').trim() || 'Purwokerto',
      (alamat || '').trim()
    ]
  );

  const [created] = await db.query(
    'SELECT id_pengguna, nama, email, no_hp, kota, alamat FROM pengguna WHERE id_pengguna = ?',
    [result.insertId]
  );

  res.status(201).json({
    status: 'success',
    message: `Pengguna "${nama.trim()}" berhasil ditambahkan.`,
    data: created[0]
  });
}));

// PUT /users/:id - update pengguna
app.put('/users/:id', asyncHandler(async (req, res) => {
  const { nama, email, password, no_hp, kota, alamat } = req.body;
  if (!nama || !email) {
    return res.status(400).json({ status: 'error', message: 'Nama dan email wajib diisi.' });
  }

  const [existing] = await db.query('SELECT id_pengguna FROM pengguna WHERE id_pengguna = ?', [req.params.id]);
  if (!existing.length) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }

  if (password && String(password).trim()) {
    const hashed = await bcrypt.hash(String(password).trim(), 10);
    await db.query(
      'UPDATE pengguna SET nama = ?, email = ?, password = ?, no_hp = ?, kota = ?, alamat = ? WHERE id_pengguna = ?',
      [
        nama.trim(),
        email.trim(),
        hashed,
        (no_hp || '').trim(),
        (kota || '').trim() || 'Purwokerto',
        (alamat || '').trim(),
        req.params.id
      ]
    );
  } else {
    await db.query(
      'UPDATE pengguna SET nama = ?, email = ?, no_hp = ?, kota = ?, alamat = ? WHERE id_pengguna = ?',
      [
        nama.trim(),
        email.trim(),
        (no_hp || '').trim(),
        (kota || '').trim() || 'Purwokerto',
        (alamat || '').trim(),
        req.params.id
      ]
    );
  }

  const [updated] = await db.query(
    'SELECT id_pengguna, nama, email, no_hp, kota, alamat FROM pengguna WHERE id_pengguna = ?',
    [req.params.id]
  );

  res.json({
    status: 'success',
    message: `Pengguna "${nama.trim()}" berhasil diperbarui.`,
    data: updated[0]
  });
}));

// DELETE /users/:id - remove pengguna
app.delete('/users/:id', asyncHandler(async (req, res) => {
  const [result] = await db.query('DELETE FROM pengguna WHERE id_pengguna = ?', [req.params.id]);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }
  res.json({ status: 'success', message: 'Pengguna berhasil dihapus.' });
}));

// GET /sellers - derived from pengguna + produk + detail_pesanan in db_reuse
app.get('/sellers', asyncHandler(async (req, res) => {
  const verified = req.query.terverifikasi ?? req.query.verified ?? '';
  const search = req.query.search ?? '';

  let sql = `
    SELECT
      p.id_pengguna,
      COALESCE(NULLIF(TRIM(p.nama_penjual), ''), MAX(pp.nama_toko), u.nama) AS nama_penjual,
      u.nama AS owner_name,
      u.email,
      COALESCE(NULLIF(MAX(pp.no_hp_toko), ''), u.no_hp) AS no_hp,
      MAX(COALESCE(NULLIF(TRIM(p.kota), ''), pp.kota_toko, u.kota, '-')) AS kota,
      COUNT(DISTINCT p.id_produk) AS total_products,
      SUM(CASE WHEN p.terjual = 0 THEN 1 ELSE 0 END) AS active_products,
      SUM(CASE WHEN p.terjual = 1 THEN 1 ELSE 0 END) AS sold_products,
      MAX(p.terverifikasi) AS terverifikasi,
      GROUP_CONCAT(DISTINCT p.tipe_jual) AS sell_types,
      COALESCE(MAX(s.total_sales), 0) AS total_sales,
      MAX(pp.metode_pencairan) AS metode_pencairan,
      MAX(pp.provider_pencairan) AS provider_pencairan,
      MAX(pp.nomor_rekening) AS nomor_rekening,
      MAX(pp.atas_nama) AS atas_nama
    FROM produk p
    JOIN pengguna u ON u.id_pengguna = p.id_pengguna
    LEFT JOIN profil_penjual pp ON pp.id_pengguna = p.id_pengguna
    LEFT JOIN (
      SELECT
        p2.id_pengguna,
        COALESCE(NULLIF(TRIM(p2.nama_penjual), ''), u2.nama) AS seller_key,
        SUM(dp.harga * dp.jumlah) AS total_sales
      FROM detail_pesanan dp
      JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
      JOIN produk p2 ON p2.id_produk = dp.id_produk
      JOIN pengguna u2 ON u2.id_pengguna = p2.id_pengguna
      WHERE o.status_pesanan != 'Dibatalkan'
      GROUP BY p2.id_pengguna, COALESCE(NULLIF(TRIM(p2.nama_penjual), ''), u2.nama)
    ) s ON s.id_pengguna = p.id_pengguna AND s.seller_key = COALESCE(NULLIF(TRIM(p.nama_penjual), ''), u.nama)
    GROUP BY p.id_pengguna, COALESCE(NULLIF(TRIM(p.nama_penjual), ''), u.nama), u.nama, u.email, u.no_hp
  `;

  const havingClauses = [];
  const params = [];

  if (verified === '1' || verified === '0') {
    havingClauses.push('MAX(p.terverifikasi) = ?');
    params.push(Number(verified));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    havingClauses.push('(nama_penjual LIKE ? OR u.nama LIKE ? OR u.email LIKE ?)');
    params.push(q, q, q);
  }
  if (havingClauses.length) {
    sql += ' HAVING ' + havingClauses.join(' AND ');
  }

  sql += ' ORDER BY total_sales DESC, total_products DESC';

  const [rows] = await db.query(sql, params);
  res.json({ status: 'success', data: rows });
}));

// GET /sellers/profile/:id_pengguna - fetch seller store & payout profile
app.get('/sellers/profile/:id_pengguna', asyncHandler(async (req, res) => {
  await ensureSellerProfileTable();
  const idPengguna = parseInt(req.params.id_pengguna, 10);
  if (!idPengguna) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna tidak valid.' });
  }

  const [userRows] = await db.query(
    'SELECT id_pengguna, nama, email, no_hp, kota, alamat FROM pengguna WHERE id_pengguna = ?',
    [idPengguna]
  );
  if (!userRows.length) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }

  const [profileRows] = await db.query(
    'SELECT * FROM profil_penjual WHERE id_pengguna = ? LIMIT 1',
    [idPengguna]
  );

  const profile = profileRows[0] || null;
  const isRegistered = Boolean(
    profile &&
    profile.nama_toko &&
    profile.provider_pencairan &&
    profile.nomor_rekening &&
    profile.atas_nama
  );

  res.json({
    status: 'success',
    is_registered: isRegistered,
    user: userRows[0],
    data: profile
  });
}));

// PUT /sellers/profile/:id_pengguna - register or update seller store & bank/ewallet payout details
app.put('/sellers/profile/:id_pengguna', asyncHandler(async (req, res) => {
  await ensureSellerProfileTable();
  const idPengguna = parseInt(req.params.id_pengguna, 10);
  if (!idPengguna) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna tidak valid.' });
  }

  const [userRows] = await db.query(
    'SELECT id_pengguna, nama, email, no_hp, kota, alamat FROM pengguna WHERE id_pengguna = ?',
    [idPengguna]
  );
  if (!userRows.length) {
    return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
  }

  const namaToko = String(req.body.nama_toko || '').trim();
  const kotaToko = String(req.body.kota_toko || '').trim() || 'Purwokerto';
  const alamatToko = String(req.body.alamat_toko || '').trim();
  const noHpToko = String(req.body.no_hp_toko || '').trim();
  const metodePencairan = req.body.metode_pencairan === 'E-Wallet' ? 'E-Wallet' : 'Bank';
  const providerPencairan = String(req.body.provider_pencairan || '').trim();
  const nomorRekening = String(req.body.nomor_rekening || '').replace(/[^0-9]/g, '');
  const atasNama = String(req.body.atas_nama || '').trim();
  const deskripsiToko = String(req.body.deskripsi_toko || '').trim();

  if (namaToko.length < 2) {
    return res.status(400).json({ status: 'error', message: 'Nama toko minimal 2 karakter.' });
  }
  if (noHpToko.length < 8) {
    return res.status(400).json({ status: 'error', message: 'Nomor WhatsApp toko minimal 8 digit.' });
  }
  if (alamatToko.length < 5) {
    return res.status(400).json({ status: 'error', message: 'Alamat lengkap toko / penjemputan wajib diisi.' });
  }
  if (!providerPencairan) {
    return res.status(400).json({ status: 'error', message: `Pilih nama ${metodePencairan} pencairan terlebih dahulu.` });
  }
  if (nomorRekening.length < 6) {
    return res.status(400).json({
      status: 'error',
      message: `Nomor ${metodePencairan === 'Bank' ? 'rekening' : 'HP E-Wallet'} minimal 6 digit angka.`
    });
  }
  if (atasNama.length < 2) {
    return res.status(400).json({ status: 'error', message: 'Nama pemilik rekening / akun wajib diisi.' });
  }

  await db.query(
    `INSERT INTO profil_penjual
      (id_pengguna, nama_toko, kota_toko, alamat_toko, no_hp_toko, metode_pencairan, provider_pencairan, nomor_rekening, atas_nama, deskripsi_toko)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      nama_toko = VALUES(nama_toko),
      kota_toko = VALUES(kota_toko),
      alamat_toko = VALUES(alamat_toko),
      no_hp_toko = VALUES(no_hp_toko),
      metode_pencairan = VALUES(metode_pencairan),
      provider_pencairan = VALUES(provider_pencairan),
      nomor_rekening = VALUES(nomor_rekening),
      atas_nama = VALUES(atas_nama),
      deskripsi_toko = VALUES(deskripsi_toko)`,
    [
      idPengguna,
      namaToko,
      kotaToko,
      alamatToko,
      noHpToko,
      metodePencairan,
      providerPencairan,
      nomorRekening,
      atasNama,
      deskripsiToko
    ]
  );

  // Lengkapi data kontak pengguna apabila sebelumnya masih kosong
  const curUser = userRows[0];
  if (!curUser.no_hp || !curUser.alamat || !curUser.kota) {
    await db.query(
      `UPDATE pengguna
       SET no_hp = COALESCE(NULLIF(TRIM(no_hp), ''), ?),
           kota = COALESCE(NULLIF(TRIM(kota), ''), ?),
           alamat = COALESCE(NULLIF(TRIM(alamat), ''), ?)
       WHERE id_pengguna = ?`,
      [noHpToko, kotaToko, alamatToko, idPengguna]
    );
  }

  const [rows] = await db.query('SELECT * FROM profil_penjual WHERE id_pengguna = ? LIMIT 1', [idPengguna]);
  res.json({
    status: 'success',
    is_registered: true,
    message: 'Profil toko & rekening pencairan berhasil disimpan!',
    data: rows[0]
  });
}));

// POST /sellers - register seller (existing or new pengguna) with initial produk in db_reuse
app.post('/sellers', asyncHandler(async (req, res) => {
  const idPenggunaRaw = req.body.id_pengguna ?? req.body.id_user;
  const ownerName = req.body.owner_name;
  const email = req.body.email;
  const password = req.body.password;
  const noHp = req.body.no_hp;
  const kota = req.body.kota ?? req.body.city;
  const namaPenjual = req.body.nama_penjual ?? req.body.seller_name;
  const tipeJual = req.body.tipe_jual ?? req.body.sell_type ?? 'mandiri';
  const terverifikasi = req.body.terverifikasi ?? req.body.verified ?? 1;
  const namaBarang = req.body.nama_barang ?? req.body.product_title;
  const kategori = req.body.kategori ?? req.body.category ?? 'Lainnya';
  const harga = req.body.harga ?? req.body.price;

  if (!namaPenjual || !namaBarang || !harga) {
    return res.status(400).json({
      status: 'error',
      message: 'Nama toko, judul produk awal, dan harga produk wajib diisi.'
    });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    let targetUserId = idPenggunaRaw ? parseInt(idPenggunaRaw, 10) : null;
    let targetCity = (kota || '').trim();

    if (targetUserId) {
      const [uRows] = await conn.query('SELECT id_pengguna, kota FROM pengguna WHERE id_pengguna = ?', [targetUserId]);
      if (!uRows.length) {
        const err = new Error('User pemilik tidak ditemukan.');
        err.statusCode = 404;
        throw err;
      }
      if (!targetCity) targetCity = uRows[0].kota || '';
    } else {
      if (!ownerName || !email) {
        const err = new Error('Nama pemilik dan email wajib diisi untuk akun penjual baru.');
        err.statusCode = 400;
        throw err;
      }
      const hashed = await bcrypt.hash((password && String(password).trim()) || 'password123', 10);
      const [uRes] = await conn.query(
        'INSERT INTO pengguna (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
        [ownerName.trim(), email.trim(), hashed, (noHp || '').trim(), targetCity || 'Purwokerto', targetCity]
      );
      targetUserId = uRes.insertId;
    }

    await conn.query(
      `INSERT INTO produk
        (id_pengguna, nama_barang, kategori, harga, harga_asli, kondisi_persen, kota, nama_penjual, tipe_jual, terverifikasi, terjual, hemat_co2, gambar, deskripsi)
       VALUES (?, ?, ?, ?, 0, 90, ?, ?, ?, ?, 0, 5, 'assets/prod_kursi.jpg', '')`,
      [
        targetUserId,
        namaBarang.trim(),
        kategori,
        parseInt(harga, 10) || 0,
        targetCity || 'Purwokerto',
        namaPenjual.trim(),
        tipeJual === 'titip_jual' ? 'titip_jual' : 'mandiri',
        Number(terverifikasi) ? 1 : 0
      ]
    );

    await conn.commit();
    res.status(201).json({
      status: 'success',
      message: `Penjual "${namaPenjual.trim()}" berhasil ditambahkan.`,
      id_pengguna: targetUserId
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PUT /sellers/:id_pengguna - update seller store details & owner info
app.put('/sellers/:id_pengguna', asyncHandler(async (req, res) => {
  const namaPenjual = req.body.nama_penjual ?? req.body.seller_name;
  const oldNamaPenjual = req.body.old_nama_penjual ?? req.body.old_seller_name;
  const ownerName = req.body.owner_name;
  const noHp = req.body.no_hp;
  const kota = req.body.kota ?? req.body.city;
  const terverifikasi = req.body.terverifikasi ?? req.body.verified;

  if (!namaPenjual || !ownerName) {
    return res.status(400).json({ status: 'error', message: 'Nama toko dan nama pemilik wajib diisi.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [uRes] = await conn.query(
      'UPDATE pengguna SET nama = ?, no_hp = COALESCE(?, no_hp), kota = COALESCE(?, kota) WHERE id_pengguna = ?',
      [
        ownerName.trim(),
        noHp !== undefined ? noHp.trim() : null,
        kota !== undefined ? kota.trim() : null,
        req.params.id_pengguna
      ]
    );
    if (!uRes.affectedRows) {
      const err = new Error('Penjual tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    const params = [namaPenjual.trim()];
    let prodSql = 'UPDATE produk SET nama_penjual = ?';
    if (kota !== undefined && kota.trim()) {
      prodSql += ', kota = ?';
      params.push(kota.trim());
    }
    if (terverifikasi !== undefined) {
      prodSql += ', terverifikasi = ?';
      params.push(Number(terverifikasi) ? 1 : 0);
    }
    prodSql += ' WHERE id_pengguna = ?';
    params.push(req.params.id_pengguna);

    if (oldNamaPenjual) {
      prodSql += ' AND nama_penjual = ?';
      params.push(oldNamaPenjual);
    }

    await conn.query(prodSql, params);
    await conn.commit();

    res.json({ status: 'success', message: `Toko "${namaPenjual.trim()}" berhasil diperbarui.` });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PATCH /sellers/:id_pengguna/verify - toggle verification on seller produk
app.patch('/sellers/:id_pengguna/verify', asyncHandler(async (req, res) => {
  const terverifikasi = req.body.terverifikasi ?? req.body.verified;
  const namaPenjual = req.body.nama_penjual ?? req.body.seller_name;
  const val = Number(terverifikasi) ? 1 : 0;

  let sql = 'UPDATE produk SET terverifikasi = ? WHERE id_pengguna = ?';
  const params = [val, req.params.id_pengguna];

  if (namaPenjual) {
    sql += ' AND nama_penjual = ?';
    params.push(namaPenjual);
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

function startServer(port = PORT) {
  ensureSellerProfileTable().catch((err) => {
    console.error('⚠️ Gagal memastikan tabel profil_penjual:', err.message);
  });
  return app.listen(port, () => {
    console.log(`👤 user-service berjalan di http://127.0.0.1:${port} (db_reuse)`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
