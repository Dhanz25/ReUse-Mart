const fs = require('fs');
const path = require('path');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');
const { getSettings } = require('../shared/settings');

const PORT = parseInt(process.env.PRODUCT_SERVICE_PORT, 10) || 3002;
const JWT_SECRET = process.env.JWT_SECRET || 'reuse_market_jwt_secret_2026';
const app = createServiceApp('product-service');

let qaTableReadyPromise = null;

async function ensureQATable() {
  if (!qaTableReadyPromise) {
    qaTableReadyPromise = db.query(`
      CREATE TABLE IF NOT EXISTS tanya_jawab (
        id_qa INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_produk INT(11) NOT NULL,
        id_penanya INT(11) DEFAULT NULL,
        nama_penanya VARCHAR(100) NOT NULL,
        pertanyaan TEXT NOT NULL,
        jawaban TEXT DEFAULT NULL,
        dijawab_oleh VARCHAR(100) DEFAULT NULL,
        id_penjawab INT(11) DEFAULT NULL,
        dibuat_pada DATETIME DEFAULT CURRENT_TIMESTAMP(),
        dijawab_pada DATETIME DEFAULT NULL,
        KEY idx_qa_produk (id_produk),
        KEY idx_qa_penanya (id_penanya),
        CONSTRAINT tanya_jawab_ibfk_1
          FOREIGN KEY (id_produk) REFERENCES produk(id_produk)
          ON DELETE CASCADE,
        CONSTRAINT tanya_jawab_ibfk_2
          FOREIGN KEY (id_penanya) REFERENCES pengguna(id_pengguna)
          ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `).catch((err) => {
      qaTableReadyPromise = null;
      throw err;
    });
  }
  return qaTableReadyPromise;
}

function getOptionalAuthUserId(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    return Number(payload.id_pengguna || payload.id_user || 0) || null;
  } catch (err) {
    return null;
  }
}

async function createQANotification(userId, title, message, icon = 'message-circle-question') {
  if (!userId) return;
  try {
    await db.query(
      'INSERT INTO notifikasi (id_pengguna, judul, pesan, ikon) VALUES (?, ?, ?, ?)',
      [Number(userId), String(title).slice(0, 150), String(message), icon]
    );
  } catch (err) {
    // Ignore notification failure so Q&A request still succeeds
  }
}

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

let productWeightReady = false;
async function ensureProductWeightColumn() {
  if (productWeightReady) return;
  const [cols] = await db.query('SHOW COLUMNS FROM produk');
  const colSet = new Set(cols.map((c) => c.Field));
  if (!colSet.has('berat_gram')) {
    await db.query('ALTER TABLE produk ADD COLUMN berat_gram INT(11) NOT NULL DEFAULT 500 AFTER hemat_co2');
  }
  try {
    const [spCols] = await db.query('SHOW COLUMNS FROM profil_penjual');
    const spColSet = new Set(spCols.map((c) => c.Field));
    if (!spColSet.has('origin_destination_id')) {
      await db.query('ALTER TABLE profil_penjual ADD COLUMN origin_destination_id INT(11) DEFAULT NULL AFTER deskripsi_toko');
    }
    if (!spColSet.has('origin_label')) {
      await db.query('ALTER TABLE profil_penjual ADD COLUMN origin_label VARCHAR(180) DEFAULT NULL AFTER origin_destination_id');
    }
  } catch (err) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
  productWeightReady = true;
}

// GET /products - list produk with owner info and sold count
app.get('/products', asyncHandler(async (req, res) => {
  await ensureProductWeightColumn();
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
      pp.nama_toko AS seller_store_name,
      pp.origin_destination_id AS seller_origin_id,
      pp.origin_label AS seller_origin_label,
      COALESCE(s.sold_qty, 0) AS sold_qty
    FROM produk p
    LEFT JOIN pengguna u ON u.id_pengguna = p.id_pengguna
    LEFT JOIN profil_penjual pp ON pp.id_pengguna = p.id_pengguna
    LEFT JOIN (
      SELECT dp.id_produk, SUM(dp.jumlah) AS sold_qty
      FROM detail_pesanan dp
      JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
      WHERE o.status_pesanan != 'Dibatalkan' AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'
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

// GET /products/qa/seller/:id_pengguna - daftar semua Q&A pada produk milik penjual
app.get('/products/qa/seller/:id_pengguna', asyncHandler(async (req, res) => {
  await ensureQATable();
  const idPengguna = parseInt(req.params.id_pengguna, 10);
  if (!idPengguna) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna penjual tidak valid.' });
  }

  const [rows] = await db.query(
    `SELECT
       q.*,
       p.nama_barang,
       p.kategori,
       p.harga,
       p.gambar,
       p.terjual,
       p.nama_penjual,
       p.id_pengguna AS seller_id
     FROM tanya_jawab q
     JOIN produk p ON p.id_produk = q.id_produk
     WHERE p.id_pengguna = ?
     ORDER BY (q.jawaban IS NULL OR TRIM(q.jawaban) = '') DESC, q.id_qa DESC`,
    [idPengguna]
  );
  res.json({ status: 'success', data: rows });
}));

// POST /products/qa/:id_qa/reply - balas pertanyaan pembeli (khusus penjual pemilik produk)
app.post('/products/qa/:id_qa/reply', asyncHandler(async (req, res) => {
  await ensureQATable();
  const idQa = parseInt(req.params.id_qa, 10);
  const authUserId = getOptionalAuthUserId(req);
  const bodyUserId = parseInt(req.body.id_pengguna ?? req.body.id_user, 10) || null;
  const actorUserId = authUserId || bodyUserId;
  const jawaban = String(req.body.jawaban ?? req.body.answer ?? '').trim();

  if (!idQa) {
    return res.status(400).json({ status: 'error', message: 'id_qa tidak valid.' });
  }
  if (!actorUserId) {
    return res.status(401).json({ status: 'error', message: 'Login sebagai penjual terlebih dahulu.' });
  }
  if (jawaban.length < 2) {
    return res.status(400).json({ status: 'error', message: 'Balasan minimal 2 karakter.' });
  }

  const [rows] = await db.query(
    `SELECT q.*, p.id_pengguna AS seller_id, p.nama_barang, p.nama_penjual, u.nama AS seller_account_name
     FROM tanya_jawab q
     JOIN produk p ON p.id_produk = q.id_produk
     LEFT JOIN pengguna u ON u.id_pengguna = p.id_pengguna
     WHERE q.id_qa = ?
     LIMIT 1`,
    [idQa]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pertanyaan tidak ditemukan.' });
  }

  const row = rows[0];
  if (Number(row.seller_id) !== Number(actorUserId)) {
    return res.status(403).json({
      status: 'error',
      message: 'Hanya penjual produk ini yang dapat membalas pertanyaan pembeli.'
    });
  }

  const rawSellerName = String(req.body.nama_penjawab || row.seller_account_name || row.nama_penjual || 'Penjual')
    .trim()
    .replace(/\s*\(Penjual\)$/i, '');
  const answeredBy = `${rawSellerName} (Penjual)`.slice(0, 100);

  await db.query(
    'UPDATE tanya_jawab SET jawaban = ?, dijawab_oleh = ?, id_penjawab = ?, dijawab_pada = NOW() WHERE id_qa = ?',
    [jawaban, answeredBy, actorUserId, idQa]
  );

  const [updated] = await db.query('SELECT * FROM tanya_jawab WHERE id_qa = ?', [idQa]);
  if (row.id_penanya && Number(row.id_penanya) !== Number(actorUserId)) {
    await createQANotification(
      row.id_penanya,
      'Pertanyaanmu Dibalas Penjual',
      `${rawSellerName} membalas di "${row.nama_barang}": "${jawaban.slice(0, 90)}"`,
      'message-circle-check'
    );
  }

  res.json({
    status: 'success',
    message: 'Jawaban penjual berhasil dipublikasikan.',
    data: updated[0]
  });
}));

// GET /products/:id/qa - ambil daftar tanya jawab publik produk
app.get('/products/:id/qa', asyncHandler(async (req, res) => {
  await ensureQATable();
  const idProduk = parseInt(req.params.id, 10);
  if (!idProduk) {
    return res.status(400).json({ status: 'error', message: 'id_produk tidak valid.' });
  }
  const [rows] = await db.query(
    'SELECT * FROM tanya_jawab WHERE id_produk = ? ORDER BY id_qa DESC',
    [idProduk]
  );
  res.json({ status: 'success', data: rows });
}));

// POST /products/:id/qa - kirim pertanyaan pembeli untuk produk
app.post('/products/:id/qa', asyncHandler(async (req, res) => {
  await ensureQATable();
  const idProduk = parseInt(req.params.id, 10);
  const authUserId = getOptionalAuthUserId(req);
  const bodyUserId = parseInt(req.body.id_pengguna ?? req.body.id_user, 10) || null;
  const actorUserId = authUserId || bodyUserId;
  const syncFromLocal = Boolean(req.body.sync_from_local);
  const pertanyaan = String(req.body.pertanyaan ?? req.body.question ?? '').trim();

  if (!idProduk) {
    return res.status(400).json({ status: 'error', message: 'id_produk tidak valid.' });
  }
  if (pertanyaan.length < 3) {
    return res.status(400).json({ status: 'error', message: 'Pertanyaan minimal 3 karakter.' });
  }
  if (!syncFromLocal && !actorUserId) {
    return res.status(401).json({ status: 'error', message: 'Silakan login terlebih dahulu untuk bertanya.' });
  }

  const [prodRows] = await db.query(
    'SELECT id_produk, id_pengguna, nama_barang FROM produk WHERE id_produk = ? LIMIT 1',
    [idProduk]
  );
  if (!prodRows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }
  const prod = prodRows[0];

  if (!syncFromLocal && actorUserId && Number(prod.id_pengguna) === Number(actorUserId)) {
    return res.status(403).json({
      status: 'error',
      message: 'Kamu adalah penjual produk ini. Gunakan kolom Balas pada pertanyaan pembeli.'
    });
  }

  if (syncFromLocal) {
    const [existing] = await db.query(
      'SELECT * FROM tanya_jawab WHERE id_produk = ? AND LOWER(TRIM(pertanyaan)) = LOWER(TRIM(?)) LIMIT 1',
      [idProduk, pertanyaan]
    );
    if (existing.length) {
      return res.json({ status: 'success', deduplicated: true, data: existing[0] });
    }
  }

  let namaPenanya = String(req.body.nama_penanya ?? req.body.asker ?? '').trim();
  let finalAskerId = syncFromLocal ? (bodyUserId || null) : actorUserId;
  if (!syncFromLocal && actorUserId) {
    const [uRows] = await db.query('SELECT id_pengguna, nama FROM pengguna WHERE id_pengguna = ? LIMIT 1', [actorUserId]);
    if (uRows.length) {
      namaPenanya = uRows[0].nama;
    }
  }
  if (syncFromLocal && finalAskerId) {
    const [uRows] = await db.query('SELECT id_pengguna FROM pengguna WHERE id_pengguna = ? LIMIT 1', [finalAskerId]);
    if (!uRows.length) finalAskerId = null;
  }
  if (!namaPenanya) namaPenanya = 'Pembeli ReUse';

  const jawabanSync = syncFromLocal && req.body.jawaban ? String(req.body.jawaban).trim() : null;
  const dijawabOlehSync = syncFromLocal && req.body.dijawab_oleh ? String(req.body.dijawab_oleh).trim().slice(0, 100) : null;

  const [result] = await db.query(
    `INSERT INTO tanya_jawab (id_produk, id_penanya, nama_penanya, pertanyaan, jawaban, dijawab_oleh, dijawab_pada)
     VALUES (?, ?, ?, ?, ?, ?, ${jawabanSync ? 'NOW()' : 'NULL'})`,
    [idProduk, finalAskerId, namaPenanya.slice(0, 100), pertanyaan, jawabanSync, dijawabOlehSync]
  );

  const [inserted] = await db.query('SELECT * FROM tanya_jawab WHERE id_qa = ?', [result.insertId]);
  if (!syncFromLocal && prod.id_pengguna && Number(prod.id_pengguna) !== Number(finalAskerId)) {
    await createQANotification(
      prod.id_pengguna,
      'Pertanyaan Pembeli Baru',
      `${namaPenanya} bertanya pada "${prod.nama_barang}": "${pertanyaan.slice(0, 90)}"`,
      'message-circle-question'
    );
  }

  res.status(201).json({
    status: 'success',
    message: 'Pertanyaan publik berhasil dikirim.',
    data: inserted[0]
  });
}));

// GET /products/:id - single produk
app.get('/products/:id', asyncHandler(async (req, res) => {
  await ensureProductWeightColumn();
  const [rows] = await db.query(
    `SELECT p.*, u.nama AS owner_name, u.email AS owner_email,
            pp.nama_toko AS seller_store_name,
            pp.origin_destination_id AS seller_origin_id,
            pp.origin_label AS seller_origin_label
     FROM produk p
     LEFT JOIN pengguna u ON u.id_pengguna = p.id_pengguna
     LEFT JOIN profil_penjual pp ON pp.id_pengguna = p.id_pengguna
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
  await ensureProductWeightColumn();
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
  const beratGramRaw = req.body.berat_gram ?? req.body.weight_gram ?? 500;
  const beratGram = Math.max(100, Math.min(100000, parseInt(beratGramRaw, 10) || 500));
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
    let payoutCount = 0;
    try {
      const [cntRows] = await db.query(
        'SELECT COUNT(*) AS cnt FROM rekening_penjual WHERE id_pengguna = ?',
        [idPengguna]
      );
      payoutCount = Number(cntRows[0]?.cnt || 0);
    } catch (err) {
      if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
    }

    const hasLegacyPayout = Boolean(
      sellerProfile && sellerProfile.provider_pencairan && sellerProfile.nomor_rekening && sellerProfile.atas_nama
    );
    if (!sellerProfile || !sellerProfile.nama_toko || (!payoutCount && !hasLegacyPayout)) {
      return res.status(403).json({
        status: 'error',
        code: 'SELLER_PROFILE_REQUIRED',
        message: 'Lengkapi profil toko dan minimal 1 rekening Bank atau E-Wallet pencairan dana terlebih dahulu sebelum menjual barang.'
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
      (id_pengguna, nama_barang, kategori, harga, harga_asli, kondisi_persen, kota, nama_penjual, tipe_jual, terverifikasi, terjual, hemat_co2, berat_gram, gambar, deskripsi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      beratGram,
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
  await ensureProductWeightColumn();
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
  const beratGramRaw = req.body.berat_gram ?? req.body.weight_gram ?? cur.berat_gram ?? 500;
  const beratGram = Math.max(100, Math.min(100000, parseInt(beratGramRaw, 10) || 500));
  const gambar = req.body.gambar ?? req.body.image ?? cur.gambar;
  const deskripsi = req.body.deskripsi ?? req.body.description ?? cur.deskripsi;

  if (!namaBarang || harga === undefined) {
    return res.status(400).json({ status: 'error', message: 'Nama barang dan harga wajib diisi.' });
  }

  await db.query(
    `UPDATE produk
     SET id_pengguna = ?, nama_barang = ?, kategori = ?, harga = ?, harga_asli = ?, kondisi_persen = ?,
         kota = ?, nama_penjual = ?, tipe_jual = ?, terverifikasi = ?, terjual = ?, hemat_co2 = ?,
         berat_gram = ?, gambar = ?, deskripsi = ?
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
      beratGram,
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

// DELETE /products/:id - delete produk (tolak jika sudah terjual atau terkait pesanan aktif/selesai)
app.delete('/products/:id', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    'SELECT id_produk, nama_barang, terjual FROM produk WHERE id_produk = ? LIMIT 1',
    [req.params.id]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Produk tidak ditemukan.' });
  }

  const product = rows[0];
  if (Number(product.terjual) === 1) {
    return res.status(409).json({
      status: 'error',
      message: 'Produk yang sudah habis terjual tidak dapat dihapus agar riwayat pesanan dan transaksi tetap terjaga.'
    });
  }

  const [[orderRef]] = await db.query(
    `SELECT COUNT(*) AS cnt
     FROM detail_pesanan dp
     JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
     WHERE dp.id_produk = ?
       AND COALESCE(o.status_pesanan, '') != 'Dibatalkan'
       AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'`,
    [req.params.id]
  );
  if (Number(orderRef?.cnt || 0) > 0) {
    return res.status(409).json({
      status: 'error',
      message: 'Produk yang sedang diproses atau sudah memiliki transaksi pesanan tidak dapat dihapus.'
    });
  }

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
  ensureProductWeightColumn().catch((err) => {
    console.error('[product-service] Gagal inisialisasi kolom berat_gram:', err.message);
  });
  ensureQATable().catch((err) => {
    console.error('[product-service] Gagal inisialisasi tabel tanya_jawab:', err.message);
  });
  return app.listen(port, () => {
    console.log(`📦 product-service berjalan di http://127.0.0.1:${port} (db_reuse)`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
