const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');
const { getSettings } = require('../shared/settings');

const PORT = parseInt(process.env.PRODUCT_SERVICE_PORT, 10) || 3002;
const app = createServiceApp('product-service');

const UPLOAD_DIR = path.resolve(__dirname, '../../public/uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTS.has(ext) ? ext : '.jpg';
    cb(null, `produk-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isMimeImg = String(file.mimetype || '').startsWith('image/');
    if (!isMimeImg && !ALLOWED_IMAGE_EXTS.has(ext)) {
      const err = new Error('Format file harus berupa gambar (JPG, PNG, WEBP, atau GIF).');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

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

// POST /products/upload - upload foto produk ke public/uploads/
app.post('/products/upload', (req, res, next) => {
  const uploader = upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'gambar', maxCount: 1 }
  ]);
  uploader(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ status: 'error', message: 'Ukuran foto maksimal 5 MB.' });
      }
      return res.status(err.statusCode || 400).json({ status: 'error', message: err.message || 'Gagal mengunggah gambar.' });
    }
    const uploaded = (req.files && (req.files.image?.[0] || req.files.gambar?.[0])) || null;
    if (!uploaded) {
      return res.status(400).json({ status: 'error', message: 'Pilih file foto/gambar terlebih dahulu.' });
    }
    const relPath = `public/uploads/${uploaded.filename}`;
    return res.status(201).json({
      status: 'success',
      message: 'Foto produk berhasil diunggah.',
      path: relPath,
      url: `/${relPath}`,
      filename: uploaded.filename
    });
  });
});

// GET /products - list produk with owner info and sold count
app.get('/products', asyncHandler(async (req, res) => {
  const category = req.query.kategori ?? req.query.category ?? '';
  const status = req.query.status ?? '';
  const verified = req.query.terverifikasi ?? req.query.verified ?? '';
  const sellType = req.query.tipe_jual ?? req.query.sell_type ?? '';
  const search = req.query.search ?? '';
  const idPengguna = req.query.id_pengguna ?? req.query.id_user ?? '';

  let sql = `
    SELECT
      p.*,
      u.nama AS owner_name,
      u.email AS owner_email,
      COALESCE(s.sold_qty, 0) AS sold_qty
    FROM produk p
    LEFT JOIN pengguna u ON u.id_pengguna = p.id_pengguna
    LEFT JOIN (
      SELECT dp.id_produk, SUM(dp.jumlah) AS sold_qty
      FROM detail_pesanan dp
      JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
      WHERE o.status_pesanan != 'Dibatalkan'
      GROUP BY dp.id_produk
    ) s ON s.id_produk = p.id_produk
    WHERE 1=1
  `;
  const params = [];

  if (category) {
    sql += ' AND p.kategori = ?';
    params.push(category);
  }
  if (status === 'available' || status === 'Aktif') {
    sql += ' AND p.terjual = 0';
  } else if (status === 'sold_out' || status === 'Habis') {
    sql += ' AND p.terjual = 1';
  }
  if (verified === '1' || verified === '0') {
    sql += ' AND p.terverifikasi = ?';
    params.push(Number(verified));
  }
  if (sellType) {
    sql += ' AND p.tipe_jual = ?';
    params.push(sellType);
  }
  if (idPengguna) {
    sql += ' AND p.id_pengguna = ?';
    params.push(parseInt(idPengguna, 10));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    sql += ' AND (p.nama_barang LIKE ? OR COALESCE(p.nama_penjual, "") LIKE ? OR COALESCE(p.kota, "") LIKE ?)';
    params.push(q, q, q);
  }

  sql += ' ORDER BY p.id_produk DESC';

  const [rows] = await db.query(sql, params);
  res.json({ status: 'success', data: rows });
}));

// GET /products/:id - single produk
app.get('/products/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT p.*, u.nama AS owner_name, u.email AS owner_email
     FROM produk p
     LEFT JOIN pengguna u ON u.id_pengguna = p.id_pengguna
     WHERE p.id_produk = ?`,
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  res.json({ status: 'success', data: rows[0] });
}));

// POST /products - create produk
app.post('/products', asyncHandler(async (req, res) => {
  const idPengguna = req.body.id_pengguna ?? req.body.id_user;
  const namaBarang = req.body.nama_barang ?? req.body.title;
  const kategori = req.body.kategori ?? req.body.category ?? 'Lainnya';
  const harga = req.body.harga ?? req.body.price;
  const hargaAsli = req.body.harga_asli ?? req.body.original_price ?? 0;
  const kondisiPersen = req.body.kondisi_persen ?? req.body.condition_pct ?? 90;
  const kota = req.body.kota ?? req.body.city;
  const namaPenjual = req.body.nama_penjual ?? req.body.seller_name;
  const tipeJual = req.body.tipe_jual ?? req.body.sell_type ?? 'mandiri';
  const terverifikasi = req.body.terverifikasi ?? req.body.verified ?? 0;
  const terjual = req.body.terjual ?? req.body.is_sold_out ?? 0;
  const hematCo2 = req.body.hemat_co2 ?? req.body.co2_saved ?? 6;
  const gambar = req.body.gambar ?? req.body.image;
  const deskripsi = req.body.deskripsi ?? req.body.description ?? '';

  if (!idPengguna || !namaBarang || harga === undefined || harga === '') {
    return res.status(400).json({ status: 'error', message: 'id_pengguna, nama barang, dan harga wajib diisi.' });
  }

  const [userRows] = await db.query('SELECT id_pengguna, nama, kota FROM pengguna WHERE id_pengguna = ?', [idPengguna]);
  if (!userRows.length) {
    return res.status(404).json({ status: 'error', message: 'Pemilik (pengguna) tidak ditemukan.' });
  }

  const isAdminReq = req.headers['x-admin-panel'] === 'true';
  let sellerProfile = null;
  if (!isAdminReq) {
    const [spRows] = await db.query(
      `SELECT id_penjual, nama_toko, kota_toko, metode_pencairan, provider_pencairan, nomor_rekening, atas_nama
       FROM profil_penjual
       WHERE id_pengguna = ?
       LIMIT 1`,
      [idPengguna]
    );
    sellerProfile = spRows[0] || null;
    if (!sellerProfile || !sellerProfile.nama_toko || !sellerProfile.provider_pencairan || !sellerProfile.nomor_rekening || !sellerProfile.atas_nama) {
      return res.status(403).json({
        status: 'error',
        code: 'SELLER_PROFILE_REQUIRED',
        message: 'Lengkapi profil toko dan nomor rekening / e-wallet pencairan dana terlebih dahulu sebelum menjual barang.'
      });
    }
  }

  const resolvedSeller = (namaPenjual || '').trim() || sellerProfile?.nama_toko || userRows[0].nama;
  const resolvedCity = (kota || '').trim() || sellerProfile?.kota_toko || userRows[0].kota || 'Purwokerto';
  const resolvedImage = (gambar || '').trim() || CATEGORY_IMAGES[kategori] || 'assets/prod_kursi.jpg';
  const resolvedVerified = isAdminReq && (req.body.terverifikasi !== undefined || req.body.verified !== undefined)
    ? (Number(terverifikasi) ? 1 : 0)
    : (getSettings().manualSellerApproval ? 0 : 1);

  const [result] = await db.query(
    `INSERT INTO produk
      (id_pengguna, nama_barang, kategori, harga, harga_asli, kondisi_persen, kota, nama_penjual, tipe_jual, terverifikasi, terjual, hemat_co2, gambar, deskripsi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      parseInt(idPengguna, 10),
      namaBarang.trim(),
      kategori,
      parseInt(harga, 10) || 0,
      parseInt(hargaAsli, 10) || 0,
      parseInt(kondisiPersen, 10) || 90,
      resolvedCity,
      resolvedSeller,
      tipeJual === 'titip_jual' ? 'titip_jual' : 'mandiri',
      resolvedVerified,
      Number(terjual) ? 1 : 0,
      parseInt(hematCo2, 10) || 0,
      resolvedImage,
      deskripsi.trim()
    ]
  );

  const [created] = await db.query('SELECT * FROM produk WHERE id_produk = ?', [result.insertId]);
  res.status(201).json({
    status: 'success',
    message: `Produk "${namaBarang.trim()}" berhasil ditambahkan.`,
    data: created[0]
  });
}));

// PUT /products/:id - update produk
app.put('/products/:id', asyncHandler(async (req, res) => {
  const [existingRows] = await db.query('SELECT * FROM produk WHERE id_produk = ?', [req.params.id]);
  if (!existingRows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  const cur = existingRows[0];

  const idPengguna = req.body.id_pengguna ?? req.body.id_user ?? cur.id_pengguna;
  const namaBarang = req.body.nama_barang ?? req.body.title ?? cur.nama_barang;
  const kategori = req.body.kategori ?? req.body.category ?? cur.kategori;
  const harga = req.body.harga ?? req.body.price ?? cur.harga;
  const hargaAsli = req.body.harga_asli ?? req.body.original_price ?? cur.harga_asli;
  const kondisiPersen = req.body.kondisi_persen ?? req.body.condition_pct ?? cur.kondisi_persen;
  const kota = req.body.kota ?? req.body.city ?? cur.kota;
  const namaPenjual = req.body.nama_penjual ?? req.body.seller_name ?? cur.nama_penjual;
  const tipeJual = req.body.tipe_jual ?? req.body.sell_type ?? cur.tipe_jual;
  const terverifikasi = req.body.terverifikasi ?? req.body.verified ?? cur.terverifikasi;
  const terjual = req.body.terjual ?? req.body.is_sold_out ?? cur.terjual;
  const hematCo2 = req.body.hemat_co2 ?? req.body.co2_saved ?? cur.hemat_co2;
  const gambar = req.body.gambar ?? req.body.image ?? cur.gambar;
  const deskripsi = req.body.deskripsi ?? req.body.description ?? cur.deskripsi;

  if (!namaBarang || harga === undefined) {
    return res.status(400).json({ status: 'error', message: 'Nama barang dan harga wajib diisi.' });
  }

  await db.query(
    `UPDATE produk
     SET id_pengguna = ?, nama_barang = ?, kategori = ?, harga = ?, harga_asli = ?, kondisi_persen = ?,
         kota = ?, nama_penjual = ?, tipe_jual = ?, terverifikasi = ?, terjual = ?, hemat_co2 = ?,
         gambar = ?, deskripsi = ?
     WHERE id_produk = ?`,
    [
      idPengguna ? parseInt(idPengguna, 10) : null,
      String(namaBarang).trim(),
      kategori,
      parseInt(harga, 10) || 0,
      parseInt(hargaAsli, 10) || 0,
      parseInt(kondisiPersen, 10) || 90,
      (kota || '').trim(),
      (namaPenjual || '').trim(),
      tipeJual === 'titip_jual' ? 'titip_jual' : 'mandiri',
      Number(terverifikasi) ? 1 : 0,
      Number(terjual) ? 1 : 0,
      parseInt(hematCo2, 10) || 0,
      (gambar || '').trim() || CATEGORY_IMAGES[kategori] || 'assets/prod_kursi.jpg',
      (deskripsi || '').trim(),
      req.params.id
    ]
  );

  const [updated] = await db.query('SELECT * FROM produk WHERE id_produk = ?', [req.params.id]);
  res.json({
    status: 'success',
    message: `Produk "${String(namaBarang).trim()}" berhasil diperbarui.`,
    data: updated[0]
  });
}));

// PATCH /products/:id/status - toggle terjual / terverifikasi
app.patch('/products/:id/status', asyncHandler(async (req, res) => {
  const terjual = req.body.terjual ?? req.body.is_sold_out;
  const terverifikasi = req.body.terverifikasi ?? req.body.verified;
  const fields = [];
  const params = [];

  if (terjual !== undefined) {
    fields.push('terjual = ?');
    params.push(Number(terjual) ? 1 : 0);
  }
  if (terverifikasi !== undefined) {
    fields.push('terverifikasi = ?');
    params.push(Number(terverifikasi) ? 1 : 0);
  }
  if (!fields.length) {
    return res.status(400).json({ status: 'error', message: 'Minimal satu field status wajib diisi.' });
  }

  params.push(req.params.id);
  const [result] = await db.query(`UPDATE produk SET ${fields.join(', ')} WHERE id_produk = ?`, params);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }

  const [updated] = await db.query('SELECT * FROM produk WHERE id_produk = ?', [req.params.id]);
  res.json({ status: 'success', message: 'Status produk diperbarui.', data: updated[0] });
}));

// DELETE /products/:id - delete produk
app.delete('/products/:id', asyncHandler(async (req, res) => {
  const [result] = await db.query('DELETE FROM produk WHERE id_produk = ?', [req.params.id]);
  if (!result.affectedRows) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  res.json({ status: 'success', message: 'Produk berhasil dihapus.' });
}));

// GET /favorites?id_pengguna=... - list user favorit
app.get('/favorites', asyncHandler(async (req, res) => {
  const idPengguna = parseInt(req.query.id_pengguna ?? req.query.id_user, 10);
  if (!idPengguna) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna wajib diisi.' });
  }
  const [rows] = await db.query(
    `SELECT f.id_favorit, f.id_pengguna, f.id_produk, p.nama_barang, p.harga, p.gambar, p.terjual
     FROM favorit f
     JOIN produk p ON p.id_produk = f.id_produk
     WHERE f.id_pengguna = ?
     ORDER BY f.id_favorit DESC`,
    [idPengguna]
  );
  res.json({ status: 'success', data: rows });
}));

// POST /favorites/toggle - toggle item in favorit
app.post('/favorites/toggle', asyncHandler(async (req, res) => {
  const idPengguna = parseInt(req.body.id_pengguna ?? req.body.id_user, 10);
  const idProduk = parseInt(req.body.id_produk ?? req.body.id_product, 10);
  if (!idPengguna || !idProduk) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna dan id_produk wajib diisi.' });
  }

  const [existing] = await db.query(
    'SELECT id_favorit FROM favorit WHERE id_pengguna = ? AND id_produk = ?',
    [idPengguna, idProduk]
  );
  if (existing.length) {
    await db.query('DELETE FROM favorit WHERE id_favorit = ?', [existing[0].id_favorit]);
    return res.json({ status: 'success', favorited: false, message: 'Dihapus dari favorit.' });
  }

  const [result] = await db.query(
    'INSERT INTO favorit (id_pengguna, id_produk) VALUES (?, ?)',
    [idPengguna, idProduk]
  );
  res.status(201).json({ status: 'success', favorited: true, id_favorit: result.insertId, message: 'Disimpan ke favorit.' });
}));

attachErrorHandlers(app, 'product-service');

function startServer(port = PORT) {
  return app.listen(port, () => {
    console.log(`📦 product-service berjalan di http://127.0.0.1:${port} (db_reuse)`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
