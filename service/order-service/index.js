const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const axios = require('axios');
const db = require('../shared/db');
const { createServiceApp, attachErrorHandlers, asyncHandler } = require('../shared/http');
const { getSettings } = require('../shared/settings');
const {
  ensureShippingSchema,
  getQuotaStatus,
  searchDomesticDestinations,
  calculateDomesticShippingCost,
  reverseGeocodeCoordinates,
  searchMapLocations
} = require('../shared/shipping');

const PORT = parseInt(process.env.ORDER_SERVICE_PORT, 10) || 3003;
const JWT_SECRET = process.env.JWT_SECRET || 'reuse_market_jwt_secret_2026';
const app = createServiceApp('order-service');

const UPLOAD_DIR = path.resolve(__dirname, '../../public/uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const proofStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTS.has(ext) ? ext : '.jpg';
    cb(null, `bukti-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  }
});

const uploadProof = multer({
  storage: proofStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isMimeImg = String(file.mimetype || '').startsWith('image/');
    if (!isMimeImg && !ALLOWED_IMAGE_EXTS.has(ext)) {
      const err = new Error('Bukti pembayaran harus berupa gambar (JPG, PNG, WEBP, atau GIF).');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

let paymentColumnsEnsured = false;
async function ensureOrderPaymentColumns() {
  if (paymentColumnsEnsured) return;
  const [cols] = await db.query('SHOW COLUMNS FROM pesanan');
  const colSet = new Set(cols.map((c) => c.Field));
  if (!colSet.has('status_pembayaran')) {
    await db.query("ALTER TABLE pesanan ADD COLUMN status_pembayaran VARCHAR(40) DEFAULT 'Belum Bayar' AFTER status_pesanan");
  }
  if (!colSet.has('bukti_pembayaran')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN bukti_pembayaran VARCHAR(255) DEFAULT NULL AFTER status_pembayaran');
  }
  if (!colSet.has('catatan_pembayaran')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN catatan_pembayaran TEXT DEFAULT NULL AFTER bukti_pembayaran');
  }
  if (!colSet.has('divalidasi_pada')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN divalidasi_pada DATETIME DEFAULT NULL AFTER catatan_pembayaran');
  }
  if (!colSet.has('kota_pembeli')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN kota_pembeli VARCHAR(50) DEFAULT NULL AFTER alamat');
  }
  if (!colSet.has('latitude')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN latitude DECIMAL(10,7) DEFAULT NULL AFTER kota_pembeli');
  }
  if (!colSet.has('longitude')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN longitude DECIMAL(10,7) DEFAULT NULL AFTER latitude');
  }
  if (!colSet.has('lokasi_peta')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN lokasi_peta VARCHAR(255) DEFAULT NULL AFTER longitude');
  }
  if (!colSet.has('approval_code')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN approval_code VARCHAR(40) DEFAULT NULL AFTER kota_pembeli');
  }
  if (!colSet.has('qris_expires_at')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN qris_expires_at DATETIME DEFAULT NULL AFTER approval_code');
  }
  if (!colSet.has('midtrans_url')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN midtrans_url VARCHAR(500) DEFAULT NULL AFTER qris_expires_at');
  }
  if (!colSet.has('qris_url')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN qris_url VARCHAR(500) DEFAULT NULL AFTER midtrans_url');
  }
  if (!colSet.has('qris_string')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN qris_string TEXT DEFAULT NULL AFTER qris_url');
  }
  if (!colSet.has('kurir')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN kurir VARCHAR(60) DEFAULT NULL AFTER opsi_pengiriman');
  }
  if (!colSet.has('no_resi')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN no_resi VARCHAR(100) DEFAULT NULL AFTER kurir');
  }
  if (!colSet.has('subtotal_barang')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN subtotal_barang INT(11) DEFAULT 0 AFTER total_harga');
  }
  if (!colSet.has('ongkos_kirim')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN ongkos_kirim INT(11) DEFAULT 0 AFTER subtotal_barang');
  }
  if (!colSet.has('biaya_layanan')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN biaya_layanan INT(11) DEFAULT 0 AFTER ongkos_kirim');
  }
  if (!colSet.has('komisi_persen')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN komisi_persen DECIMAL(5,2) DEFAULT 0 AFTER biaya_layanan');
  }
  if (!colSet.has('komisi_platform')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN komisi_platform INT(11) DEFAULT 0 AFTER komisi_persen');
  }
  if (!colSet.has('dana_bersih_seller')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN dana_bersih_seller INT(11) DEFAULT 0 AFTER komisi_platform');
  }
  if (!colSet.has('status_pencairan')) {
    await db.query("ALTER TABLE pesanan ADD COLUMN status_pencairan VARCHAR(40) DEFAULT 'Menunggu Selesai' AFTER dana_bersih_seller");
  }
  if (!colSet.has('dicairkan_pada')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN dicairkan_pada DATETIME DEFAULT NULL AFTER status_pencairan');
  }
  if (!colSet.has('catatan_pencairan')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN catatan_pencairan TEXT DEFAULT NULL AFTER dicairkan_pada');
  }
  if (!colSet.has('iris_reference_no')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN iris_reference_no VARCHAR(80) DEFAULT NULL AFTER catatan_pencairan');
  }
  if (!colSet.has('iris_status')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN iris_status VARCHAR(40) DEFAULT NULL AFTER iris_reference_no');
  }
  if (!colSet.has('iris_error')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN iris_error TEXT DEFAULT NULL AFTER iris_status');
  }
  if (!colSet.has('tracking_logs')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN tracking_logs LONGTEXT DEFAULT NULL AFTER no_resi');
  }
  if (!colSet.has('auto_confirm_at')) {
    await db.query('ALTER TABLE pesanan ADD COLUMN auto_confirm_at DATETIME DEFAULT NULL AFTER tracking_logs');
  }
  const [uCols] = await db.query('SHOW COLUMNS FROM pengguna');
  const uColSet = new Set(uCols.map((c) => c.Field));
  if (!uColSet.has('latitude')) {
    await db.query('ALTER TABLE pengguna ADD COLUMN latitude DECIMAL(10,7) DEFAULT NULL AFTER alamat');
  }
  if (!uColSet.has('longitude')) {
    await db.query('ALTER TABLE pengguna ADD COLUMN longitude DECIMAL(10,7) DEFAULT NULL AFTER latitude');
  }
  if (!uColSet.has('lokasi_peta')) {
    await db.query('ALTER TABLE pengguna ADD COLUMN lokasi_peta VARCHAR(255) DEFAULT NULL AFTER longitude');
  }
  if (!uColSet.has('destination_id')) {
    await db.query('ALTER TABLE pengguna ADD COLUMN destination_id INT(11) DEFAULT NULL AFTER lokasi_peta');
  }
  if (!uColSet.has('destination_label')) {
    await db.query('ALTER TABLE pengguna ADD COLUMN destination_label VARCHAR(180) DEFAULT NULL AFTER destination_id');
  }
  await db.query('UPDATE pesanan SET latitude = NULL, longitude = NULL, lokasi_peta = NULL WHERE ABS(COALESCE(latitude, 0)) < 0.0001 AND ABS(COALESCE(longitude, 0)) < 0.0001 AND (latitude IS NOT NULL OR longitude IS NOT NULL)').catch(() => {});
  await db.query('UPDATE pengguna SET latitude = NULL, longitude = NULL, lokasi_peta = NULL WHERE ABS(COALESCE(latitude, 0)) < 0.0001 AND ABS(COALESCE(longitude, 0)) < 0.0001 AND (latitude IS NOT NULL OR longitude IS NOT NULL)').catch(() => {});
  await db.query(`
    CREATE TABLE IF NOT EXISTS notifikasi (
      id_notifikasi INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
      id_pengguna INT(11) NOT NULL,
      judul VARCHAR(150) NOT NULL,
      pesan TEXT NOT NULL,
      ikon VARCHAR(40) DEFAULT 'bell',
      dibaca TINYINT(1) DEFAULT 0,
      tanggal_dibuat DATETIME DEFAULT CURRENT_TIMESTAMP(),
      KEY idx_notif_user (id_pengguna),
      CONSTRAINT notifikasi_ibfk_1
        FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);

  // Ensure existing unpaid non-COD orders have a payment deadline and don't prematurely lock stock as sold out
  await db.query(`
    UPDATE pesanan
    SET qris_expires_at = CASE
      WHEN LOWER(COALESCE(metode_pembayaran, '')) LIKE '%midtrans%' OR LOWER(COALESCE(metode_pembayaran, '')) LIKE '%qris%'
      THEN DATE_ADD(tanggal_pesan, INTERVAL 15 MINUTE)
      ELSE DATE_ADD(tanggal_pesan, INTERVAL 24 HOUR)
    END
    WHERE status_pesanan = 'Menunggu Pembayaran'
      AND COALESCE(status_pembayaran, 'Belum Bayar') = 'Belum Bayar'
      AND qris_expires_at IS NULL
      AND UPPER(COALESCE(metode_pembayaran, '')) NOT LIKE '%COD%'
  `).catch(() => {});

  await db.query(`
    UPDATE produk p
    SET p.terjual = 0
    WHERE p.terjual = 1
      AND EXISTS (SELECT 1 FROM detail_pesanan dp_any WHERE dp_any.id_produk = p.id_produk)
      AND NOT EXISTS (
        SELECT 1
        FROM detail_pesanan dp_act
        JOIN pesanan o_act ON o_act.id_pesanan = dp_act.id_pesanan
        WHERE dp_act.id_produk = p.id_produk
          AND o_act.status_pesanan != 'Dibatalkan'
          AND COALESCE(o_act.status_pembayaran, '') != 'Kedaluwarsa'
          AND (
            o_act.status_pembayaran IN ('Menunggu Validasi', 'Tervalidasi', 'COD')
            OR UPPER(COALESCE(o_act.metode_pembayaran, '')) LIKE '%COD%'
          )
      )
  `).catch(() => {});

  await db.query(`
    UPDATE pesanan
    SET auto_confirm_at = DATE_ADD(NOW(), INTERVAL ? SECOND)
    WHERE status_pesanan = 'Dalam Pengiriman'
      AND auto_confirm_at IS NULL
      AND tracking_logs LIKE '%"arrived":true%'
  `, [getOrderAutoCompleteSeconds()]).catch(() => {});

  paymentColumnsEnsured = true;
}

async function createDbNotification(idPengguna, judul, pesan, ikon = 'bell') {
  const targetUser = parseInt(idPengguna, 10);
  if (!targetUser || !judul) return;
  try {
    await ensureOrderPaymentColumns();
    await db.query(
      'INSERT INTO notifikasi (id_pengguna, judul, pesan, ikon) VALUES (?, ?, ?, ?)',
      [targetUser, String(judul).slice(0, 150), String(pesan || ''), String(ikon || 'bell').slice(0, 40)]
    );
  } catch (err) {
    console.warn('⚠️ Gagal menulis notifikasi DB:', err.message);
  }
}

function getOptionalAuthUserId(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const id = Number(payload.id_pengguna || payload.id_user || 0);
    return id || null;
  } catch {
    return null;
  }
}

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

function isCodPaymentMethod(method) {
  return String(method || '').toUpperCase().includes('COD');
}

function isGatewayPaymentMethod(method) {
  const lower = String(method || '').toLowerCase();
  return lower.includes('midtrans') || lower.includes('qris');
}

function isShippingSimulationEnabled() {
  return process.env.SHIPPING_SIMULATION !== 'false';
}

function getShippingSimStageSeconds() {
  return Math.max(5, parseInt(process.env.SHIPPING_SIM_STAGE_SECONDS, 10) || 15);
}

function getOrderAutoCompleteSeconds() {
  const envVal = parseInt(process.env.ORDER_AUTO_COMPLETE_SECONDS, 10);
  if (Number.isFinite(envVal) && envVal > 0) return envVal;
  return isShippingSimulationEnabled() ? 120 : 172800;
}

function formatWibTimeLabel(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }) + ' WIB';
}

function parseTrackingLogs(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function buildCourierWaybillCode(courierName) {
  const raw = String(courierName || 'REUSE').toUpperCase();
  let prefix = 'RSE';
  if (raw.includes('JNE')) prefix = 'JNE';
  else if (raw.includes('SICEPAT')) prefix = 'SCP';
  else if (raw.includes('J&T') || raw.includes('JNT')) prefix = 'JNT';
  else if (raw.includes('POS')) prefix = 'POS';
  else if (raw.includes('ANTERAJA')) prefix = 'ANT';
  else if (raw.includes('GOSEND') || raw.includes('GRAB')) prefix = 'INST';
  const rand = Math.floor(100000 + Math.random() * 900000);
  const stamp = Date.now().toString().slice(-4);
  return `${prefix}-SIM-${stamp}${rand}`;
}

function buildLogisticsTimeline({ courier, waybill, originCity, destinationCity, initialStage = 0, simulation = true }) {
  const curName = String(courier || 'Kurir ReUse').trim();
  const resi = String(waybill || '-').trim();
  const orig = String(originCity || 'Kota Penjual').trim();
  const dest = String(destinationCity || 'Kota Pembeli').trim();
  const nowIso = new Date().toISOString();
  const nowLabel = formatWibTimeLabel(nowIso);
  const clampedStage = Math.max(0, Math.min(4, Number(initialStage) || 0));

  const defs = [
    {
      stage: 0,
      title: 'Menunggu Penjemputan Kurir',
      desc: `Resi ${resi} diterbitkan. Permintaan pick-up dikirim ke ${curName} (${orig}).`,
      location: orig
    },
    {
      stage: 1,
      title: 'Paket Dijemput Kurir',
      desc: `Kurir ${curName} telah mengambil paket dari penjual di ${orig}.`,
      location: `Agen ${orig}`
    },
    {
      stage: 2,
      title: 'Dalam Perjalanan (Sortir Hub)',
      desc: `Paket diproses di Hub Sortir ${orig} menuju rute ${dest}.`,
      location: `Transit Hub ${orig} → ${dest}`
    },
    {
      stage: 3,
      title: 'Kurir Mengantar ke Alamat',
      desc: `Paket tiba di Hub ${dest} dan sedang dibawa kurir menuju alamat penerima.`,
      location: dest
    },
    {
      stage: 4,
      title: 'Paket Tiba di Tujuan',
      desc: `Paket (${resi}) telah sampai di lokasi penerima (${dest}). Silakan klik Konfirmasi Pesanan Diterima.`,
      location: dest
    }
  ];

  const steps = defs.map((d) => ({
    ...d,
    done: d.stage <= clampedStage,
    time: d.stage <= clampedStage ? nowLabel : null
  }));

  return {
    simulation: Boolean(simulation),
    courier: curName,
    waybill: resi,
    origin_city: orig,
    destination_city: dest,
    current_stage: clampedStage,
    arrived: clampedStage >= 4,
    last_advanced_at: nowIso,
    steps
  };
}

async function resolveOrderRouteCities(order) {
  const [itemRows] = await db.query(
    `SELECT COALESCE(NULLIF(TRIM(pp.kota_toko), ''), NULLIF(TRIM(p.kota), ''), 'Purwokerto') AS origin_city
     FROM detail_pesanan dp
     LEFT JOIN produk p ON p.id_produk = dp.id_produk
     LEFT JOIN profil_penjual pp ON pp.id_pengguna = p.id_pengguna
     WHERE dp.id_pesanan = ?
     LIMIT 1`,
    [order.id_pesanan]
  );
  const originCity = itemRows[0]?.origin_city || 'Purwokerto';
  const destinationCity = String(order.kota_pembeli || '').trim() || 'Kota Tujuan';
  return { originCity, destinationCity };
}

async function advanceOrderTrackingTimeline(order, mode = 'next') {
  let tl = parseTrackingLogs(order.tracking_logs);
  const { originCity, destinationCity } = await resolveOrderRouteCities(order);
  const courier = order.kurir || tl?.courier || 'Kurir Ekspedisi';
  const waybill = order.no_resi || tl?.waybill || buildCourierWaybillCode(courier);

  if (!tl || !Array.isArray(tl.steps)) {
    tl = buildLogisticsTimeline({
      courier,
      waybill,
      originCity,
      destinationCity,
      initialStage: 0,
      simulation: isShippingSimulationEnabled()
    });
  }

  const prevStage = Number(tl.current_stage || 0);
  const nextStage = mode === 'deliver' ? 4 : Math.min(4, prevStage + 1);
  const nowIso = new Date().toISOString();
  const nowLabel = formatWibTimeLabel(nowIso);

  const autoSec = getOrderAutoCompleteSeconds();
  tl.current_stage = nextStage;
  tl.arrived = nextStage >= 4;
  if (tl.arrived) {
    tl.arrived_at = tl.arrived_at || nowIso;
  }
  tl.last_advanced_at = nowIso;
  tl.steps = tl.steps.map((s) => {
    if (s.stage <= nextStage) {
      return { ...s, done: true, time: s.time || nowLabel };
    }
    return s;
  });

  if (tl.arrived) {
    await db.query(
      'UPDATE pesanan SET no_resi = COALESCE(no_resi, ?), kurir = COALESCE(kurir, ?), tracking_logs = ?, auto_confirm_at = COALESCE(auto_confirm_at, DATE_ADD(NOW(), INTERVAL ? SECOND)) WHERE id_pesanan = ?',
      [waybill, courier, JSON.stringify(tl), autoSec, order.id_pesanan]
    );
  } else {
    await db.query(
      'UPDATE pesanan SET no_resi = COALESCE(no_resi, ?), kurir = COALESCE(kurir, ?), tracking_logs = ? WHERE id_pesanan = ?',
      [waybill, courier, JSON.stringify(tl), order.id_pesanan]
    );
  }

  if (prevStage < 4 && nextStage >= 4) {
    const deadlineText = autoSec >= 3600
      ? `${Math.round(autoSec / 3600)} jam`
      : `${Math.max(1, Math.round(autoSec / 60))} menit`;
    await createDbNotification(
      order.id_pengguna,
      `Paket ${order.kode_pesanan} Telah Tiba!`,
      `Kurir ${courier} (${waybill}) melaporkan paket telah tiba di ${tl.destination_city}. Cek paketmu lalu klik Pesanan Diterima (otomatis selesai dalam ${deadlineText}).`,
      'package'
    );
  }

  return tl;
}

async function autoCompleteArrivedOrders(targetOrderIdentifier = null) {
  await ensureOrderPaymentColumns();
  let sql = `
    SELECT * FROM pesanan
    WHERE status_pesanan = 'Dalam Pengiriman'
      AND auto_confirm_at IS NOT NULL
      AND auto_confirm_at <= NOW()
  `;
  const params = [];
  if (targetOrderIdentifier !== null && targetOrderIdentifier !== undefined && String(targetOrderIdentifier).trim() !== '') {
    sql += ' AND (id_pesanan = ? OR kode_pesanan = ?)';
    params.push(targetOrderIdentifier, String(targetOrderIdentifier));
  }
  const [dueRows] = await db.query(sql, params);
  if (!dueRows.length) return [];

  const completedIds = [];
  for (const ord of dueRows) {
    const isCod = isCodPaymentMethod(ord.metode_pembayaran);
    const isPaid = isCod || ord.status_pembayaran === 'Tervalidasi';
    if (!isPaid) continue;

    const nextPayoutStatus = isCod
      ? 'COD'
      : (ord.status_pencairan === 'Sudah Dicairkan' ? 'Sudah Dicairkan' : 'Siap Dicairkan');

    let nextTrackingLogs = ord.tracking_logs || null;
    const existingTl = parseTrackingLogs(ord.tracking_logs);
    if (existingTl && Array.isArray(existingTl.steps)) {
      const nowIso = new Date().toISOString();
      const nowLabel = formatWibTimeLabel(nowIso);
      existingTl.current_stage = 4;
      existingTl.arrived = true;
      existingTl.arrived_at = existingTl.arrived_at || nowIso;
      existingTl.last_advanced_at = nowIso;
      existingTl.steps = existingTl.steps.map((s) => ({ ...s, done: true, time: s.time || nowLabel }));
      nextTrackingLogs = JSON.stringify(existingTl);
    }

    const [upd] = await db.query(
      `UPDATE pesanan
       SET status_pesanan = 'Selesai',
           status_pencairan = ?,
           tracking_logs = COALESCE(?, tracking_logs)
       WHERE id_pesanan = ? AND status_pesanan = 'Dalam Pengiriman'`,
      [nextPayoutStatus, nextTrackingLogs, ord.id_pesanan]
    );
    if (!upd.affectedRows) continue;

    completedIds.push(ord.id_pesanan);

    const [hRows] = await db.query(
      'SELECT o.*, u.nama AS user_name, u.email AS user_email FROM pesanan o LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna WHERE o.id_pesanan = ?',
      [ord.id_pesanan]
    );
    const [hydrated] = await hydrateOrders(hRows);

    let irisResult = null;
    if (!isCod && isGatewayPaymentMethod(ord.metode_pembayaran)) {
      irisResult = await executeIrisDisbursementForOrder(ord.id_pesanan).catch((e) => ({ ok: false, error: e.message }));
    }

    await createDbNotification(
      ord.id_pengguna,
      `Pesanan ${ord.kode_pesanan} Selesai Otomatis`,
      `Batas waktu konfirmasi pembeli berakhir, sehingga pesanan ${ord.kode_pesanan} diselesaikan otomatis dan dana diteruskan ke penjual.`,
      'check-circle'
    );

    if (!isCod && (!irisResult || (!irisResult.ok && irisResult.status_pencairan !== 'Sudah Dicairkan'))) {
      const sellerIds = [...new Set((hydrated?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
      for (const sId of sellerIds) {
        if (Number(sId) !== Number(ord.id_pengguna)) {
          await createDbNotification(
            sId,
            `Pesanan ${ord.kode_pesanan} Selesai Otomatis`,
            `Batas waktu konfirmasi pembeli berakhir. Dana bersih Rp${Number(hydrated?.dana_bersih_seller || 0).toLocaleString('id-ID')} siap dicairkan ke rekening pencairanmu.`,
            'wallet'
          );
        }
      }
    }
  }
  return completedIds;
}

async function autoAdvanceSimulatedShipments() {
  if (!isShippingSimulationEnabled()) return [];
  await ensureOrderPaymentColumns();
  const stageMs = getShippingSimStageSeconds() * 1000;
  const [rows] = await db.query(
    `SELECT * FROM pesanan
     WHERE status_pesanan = 'Dalam Pengiriman'
       AND tracking_logs IS NOT NULL`
  );
  const advancedIds = [];
  const nowMs = Date.now();
  for (const ord of rows) {
    const tl = parseTrackingLogs(ord.tracking_logs);
    if (!tl || !tl.simulation || tl.arrived || Number(tl.current_stage) >= 4) continue;
    const lastMs = tl.last_advanced_at ? new Date(tl.last_advanced_at).getTime() : 0;
    if (!lastMs || nowMs - lastMs >= stageMs) {
      await advanceOrderTrackingTimeline(ord, 'next');
      advancedIds.push(ord.id_pesanan);
    }
  }
  return advancedIds;
}

async function expireUnpaidOrders(targetOrderIdentifier = null, graceSeconds = 0) {
  await ensureOrderPaymentColumns();
  const safeGrace = Math.max(0, Math.min(30, parseInt(graceSeconds, 10) || 0));
  let sql = `
    SELECT * FROM pesanan
    WHERE status_pesanan = 'Menunggu Pembayaran'
      AND status_pembayaran = 'Belum Bayar'
      AND COALESCE(
        qris_expires_at,
        CASE
          WHEN LOWER(metode_pembayaran) LIKE '%midtrans%' OR LOWER(metode_pembayaran) LIKE '%qris%'
          THEN DATE_ADD(tanggal_pesan, INTERVAL 15 MINUTE)
          ELSE DATE_ADD(tanggal_pesan, INTERVAL 24 HOUR)
        END
      ) <= DATE_ADD(NOW(), INTERVAL ? SECOND)
  `;
  const params = [safeGrace];
  if (targetOrderIdentifier !== null && targetOrderIdentifier !== undefined && String(targetOrderIdentifier).trim() !== '') {
    sql += ' AND (id_pesanan = ? OR kode_pesanan = ?)';
    params.push(targetOrderIdentifier, String(targetOrderIdentifier));
  }

  const [expiredRows] = await db.query(sql, params);
  if (!expiredRows.length) return [];

  const cancelledIds = [];
  for (const ord of expiredRows) {
    const [upd] = await db.query(
      `UPDATE pesanan
       SET status_pesanan = 'Dibatalkan',
           status_pembayaran = 'Kedaluwarsa',
           catatan_pembayaran = COALESCE(NULLIF(catatan_pembayaran, ''), 'Pesanan otomatis dibatalkan karena batas waktu pembayaran telah habis.')
       WHERE id_pesanan = ? AND status_pesanan = 'Menunggu Pembayaran' AND status_pembayaran = 'Belum Bayar'`,
      [ord.id_pesanan]
    );
    if (!upd.affectedRows) continue;
    cancelledIds.push(ord.id_pesanan);

    const [items] = await db.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [ord.id_pesanan]);
    for (const it of items) {
      const [[otherActive]] = await db.query(
        `SELECT COUNT(*) AS cnt
         FROM detail_pesanan dp
         JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
         WHERE dp.id_produk = ?
           AND o.id_pesanan != ?
           AND o.status_pesanan != 'Dibatalkan'
           AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'
           AND NOT (
             COALESCE(o.status_pembayaran, 'Belum Bayar') IN ('Belum Bayar', 'Ditolak')
             AND UPPER(COALESCE(o.metode_pembayaran, '')) NOT LIKE '%COD%'
           )`,
        [it.id_produk, ord.id_pesanan]
      );
      if (Number(otherActive.cnt) === 0) {
        await db.query('UPDATE produk SET terjual = 0 WHERE id_produk = ?', [it.id_produk]);
      }
    }

    await createDbNotification(
      ord.id_pengguna,
      `Pesanan ${ord.kode_pesanan} Otomatis Dibatalkan`,
      `Batas waktu pembayaran untuk ${ord.kode_pesanan} telah habis. Pesanan otomatis dibatalkan dan barang tetap tersedia.`,
      'clock'
    );
  }
  return cancelledIds;
}

const ALLOWED_STATUSES = [
  'Menunggu Pembayaran',
  'Menunggu Validasi Pembayaran',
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
    `SELECT dp.*,
            p.id_pengguna AS seller_id_pengguna,
            p.nama_penjual,
            p.kategori,
            p.gambar,
            COALESCE(p.berat_gram, 500) AS berat_gram,
            pp.nama_toko AS seller_store_name,
            pp.metode_pencairan AS seller_payout_method,
            pp.provider_pencairan AS seller_payout_provider,
            pp.nomor_rekening AS seller_payout_number,
            pp.atas_nama AS seller_payout_holder
     FROM detail_pesanan dp
     LEFT JOIN produk p ON p.id_produk = dp.id_produk
     LEFT JOIN profil_penjual pp ON pp.id_pengguna = p.id_pengguna
     WHERE dp.id_pesanan IN (?)
     ORDER BY dp.id_detail ASC`,
    [orderIds]
  );

  const itemsByOrder = new Map();
  for (const item of itemRows) {
    if (!itemsByOrder.has(item.id_pesanan)) itemsByOrder.set(item.id_pesanan, []);
    itemsByOrder.get(item.id_pesanan).push(item);
  }

  const sellerIds = [...new Set(itemRows.map((it) => it.seller_id_pengguna).filter(Boolean))];
  const sellerAccountsMap = new Map();
  if (sellerIds.length) {
    try {
      const [accRows] = await db.query(
        `SELECT id_rekening, id_pengguna, metode_pencairan, provider_pencairan, nomor_rekening, atas_nama, is_utama
         FROM rekening_penjual
         WHERE id_pengguna IN (?)
         ORDER BY is_utama DESC, id_rekening ASC`,
        [sellerIds]
      );
      for (const a of accRows) {
        if (!sellerAccountsMap.has(a.id_pengguna)) sellerAccountsMap.set(a.id_pengguna, []);
        sellerAccountsMap.get(a.id_pengguna).push({ ...a, is_utama: Number(a.is_utama) ? 1 : 0 });
      }
    } catch (err) {
      if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
    }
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

    const payoutMap = new Map();
    for (const it of items) {
      if (it.seller_id_pengguna && !payoutMap.has(it.seller_id_pengguna)) {
        let accounts = sellerAccountsMap.get(it.seller_id_pengguna) || [];
        if (!accounts.length && it.seller_payout_number && it.seller_payout_provider) {
          accounts = [{
            id_rekening: null,
            id_pengguna: it.seller_id_pengguna,
            metode_pencairan: it.seller_payout_method || 'Bank',
            provider_pencairan: it.seller_payout_provider,
            nomor_rekening: it.seller_payout_number,
            atas_nama: it.seller_payout_holder || it.nama_penjual || '',
            is_utama: 1
          }];
        }
        const primary = accounts.find((a) => a.is_utama === 1) || accounts[0] || null;
        payoutMap.set(it.seller_id_pengguna, {
          id_pengguna: it.seller_id_pengguna,
          nama_toko: it.seller_store_name || it.nama_penjual || 'Penjual ReUse',
          metode_pencairan: primary?.metode_pencairan || it.seller_payout_method || null,
          provider_pencairan: primary?.provider_pencairan || it.seller_payout_provider || null,
          nomor_rekening: primary?.nomor_rekening || it.seller_payout_number || null,
          atas_nama: primary?.atas_nama || it.seller_payout_holder || null,
          accounts
        });
      }
    }

    const isCod = isCodPaymentMethod(order.metode_pembayaran);
    const fallbackPayStatus = isCod ? 'COD' : 'Belum Bayar';
    const itemsSum = items.reduce((s, it) => s + Number(it.harga || 0) * Number(it.jumlah || 1), 0);
    const subtotalBarang = Number(order.subtotal_barang || 0) > 0 ? Number(order.subtotal_barang) : itemsSum;
    const biayaLayanan = Number(order.biaya_layanan || 0);
    const ongkosKirim = Number(order.ongkos_kirim || 0) > 0
      ? Number(order.ongkos_kirim)
      : (isCod ? 0 : Math.max(0, Number(order.total_harga || 0) - subtotalBarang - biayaLayanan));
    const komisiPersen = Number(order.komisi_persen || 0);
    const komisiPlatform = Number(order.komisi_platform || 0);
    const danaBersihSeller = Number(order.dana_bersih_seller || 0) > 0
      ? Number(order.dana_bersih_seller)
      : Math.max(0, subtotalBarang - komisiPlatform + ongkosKirim);
    const pendapatanAdmin = komisiPlatform + biayaLayanan;
    let statusPencairan = order.status_pencairan || (isCod ? 'COD' : 'Menunggu Selesai');
    if (order.status_pesanan === 'Dibatalkan') statusPencairan = 'Dibatalkan';
    else if (isCod) statusPencairan = 'COD';

    const timelineObj = parseTrackingLogs(order.tracking_logs);
    const hasCoords = order.latitude !== null && order.latitude !== undefined &&
      order.longitude !== null && order.longitude !== undefined &&
      !(Math.abs(Number(order.latitude)) < 0.0001 && Math.abs(Number(order.longitude)) < 0.0001);

    return {
      ...order,
      latitude: hasCoords ? Number(order.latitude) : null,
      longitude: hasCoords ? Number(order.longitude) : null,
      lokasi_peta: hasCoords ? (order.lokasi_peta || null) : null,
      status_pembayaran: order.status_pembayaran || fallbackPayStatus,
      subtotal_barang: subtotalBarang,
      ongkos_kirim: ongkosKirim,
      biaya_layanan: biayaLayanan,
      komisi_persen: komisiPersen,
      komisi_platform: komisiPlatform,
      dana_bersih_seller: danaBersihSeller,
      pendapatan_admin: pendapatanAdmin,
      status_pencairan: statusPencairan,
      tracking_timeline: timelineObj,
      tracking_stage: timelineObj ? Number(timelineObj.current_stage ?? 0) : -1,
      tracking_arrived: Boolean(timelineObj && (timelineObj.arrived || Number(timelineObj.current_stage) >= 4)),
      tracking_sim_enabled: isShippingSimulationEnabled(),
      auto_confirm_at: order.auto_confirm_at || null,
      auto_confirm_seconds: getOrderAutoCompleteSeconds(),
      items,
      seller_payouts: [...payoutMap.values()],
      total_qty: totalQty || 1,
      product_summary: productSummary,
      seller_names: sellerNames
    };
  });
}

// GET /orders - list all pesanan with detail_pesanan
app.get('/orders', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  await expireUnpaidOrders();
  await autoAdvanceSimulatedShipments();
  await autoCompleteArrivedOrders();
  const status = req.query.status_pesanan ?? req.query.status ?? '';
  const paymentStatus = req.query.status_pembayaran ?? '';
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
  if (paymentStatus) {
    sql += ' AND o.status_pembayaran = ?';
    params.push(paymentStatus);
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
  await ensureOrderPaymentColumns();
  await expireUnpaidOrders(req.params.id);
  await autoAdvanceSimulatedShipments();
  await autoCompleteArrivedOrders(req.params.id);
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
  await ensureOrderPaymentColumns();
  await expireUnpaidOrders();
  const idPengguna = req.body.id_pengguna ?? req.body.id_user;
  const namaPenerima = req.body.nama_penerima ?? req.body.customer_name;
  const noHp = req.body.no_hp ?? req.body.phone ?? '';
  const alamat = req.body.alamat ?? req.body.address ?? '';
  const kotaPembeli = String(req.body.kota_pembeli ?? req.body.buyer_city ?? '').trim();
  const latNum = req.body.latitude !== undefined && req.body.latitude !== null && String(req.body.latitude).trim() !== '' ? Number(req.body.latitude) : NaN;
  const lngNum = req.body.longitude !== undefined && req.body.longitude !== null && String(req.body.longitude).trim() !== '' ? Number(req.body.longitude) : NaN;
  const validCoords = Number.isFinite(latNum) && Number.isFinite(lngNum) && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180 && !(Math.abs(latNum) < 0.0001 && Math.abs(lngNum) < 0.0001);
  const latitude = validCoords ? Number(latNum.toFixed(7)) : null;
  const longitude = validCoords ? Number(lngNum.toFixed(7)) : null;
  const lokasiPeta = (latitude !== null && longitude !== null)
    ? (String(req.body.lokasi_peta ?? req.body.map_label ?? '').trim().slice(0, 255) || `${latitude}, ${longitude}`)
    : null;
  const destinationIdRaw = parseInt(req.body.destination_id, 10);
  const destinationId = destinationIdRaw > 0 ? destinationIdRaw : null;
  const destinationLabel = destinationId ? String(req.body.destination_label || '').trim().slice(0, 180) || null : null;
  const opsiPengiriman = req.body.opsi_pengiriman ?? req.body.shipping_label ?? 'Kurir ReUse Reguler';
  const kurirPilihan = String(req.body.kurir ?? req.body.courier_name ?? '').trim().slice(0, 60) || null;
  const metodePembayaran = req.body.metode_pembayaran ?? req.body.payment_method ?? 'Transfer Bank';
  const kodeVoucher = req.body.kode_voucher ?? req.body.voucher_code ?? '';
  const totalHargaRaw = req.body.total_harga ?? req.body.total_price;
  const items = req.body.items || [];

  if (!idPengguna || !Array.isArray(items) || !items.length) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna dan minimal 1 item pesanan wajib diisi.' });
  }

  const isCod = isCodPaymentMethod(metodePembayaran);
  const isGateway = isGatewayPaymentMethod(metodePembayaran);
  const initialOrderStatus = isCod ? 'Menunggu diproses' : 'Menunggu Pembayaran';
  const initialPayStatus = isCod ? 'COD' : 'Belum Bayar';

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [uRows] = await conn.query('SELECT id_pengguna, nama, no_hp, kota, alamat FROM pengguna WHERE id_pengguna = ?', [idPengguna]);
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

    const settings = getSettings();
    const subtotalBarang = computedTotal;
    const ongkirRaw = req.body.ongkos_kirim ?? req.body.shipping_cost;
    let ongkosKirim = 0;
    if (!isCod) {
      if (ongkirRaw !== undefined && !Number.isNaN(Number(ongkirRaw))) {
        ongkosKirim = Math.max(0, parseInt(ongkirRaw, 10));
      } else if (totalHargaRaw !== undefined && !Number.isNaN(Number(totalHargaRaw))) {
        ongkosKirim = Math.max(0, parseInt(totalHargaRaw, 10) - subtotalBarang);
      }
    }
    const biayaLayanan = isCod ? 0 : Math.max(0, parseInt(settings.buyerServiceFee, 10) || 0);
    const komisiPersen = isCod ? 0 : Math.max(0, Math.min(50, Number(settings.commissionPercent || 0)));
    const komisiPlatform = isCod ? 0 : Math.round((subtotalBarang * komisiPersen) / 100);
    const danaBersihSeller = isCod ? subtotalBarang : Math.max(0, subtotalBarang - komisiPlatform + ongkosKirim);
    const authoritativeTotal = subtotalBarang + ongkosKirim + biayaLayanan;
    const initialPayoutStatus = isCod ? 'COD' : 'Menunggu Selesai';
    const expiresSqlExpr = isGateway
      ? 'DATE_ADD(NOW(), INTERVAL 15 MINUTE)'
      : (!isCod ? 'DATE_ADD(NOW(), INTERVAL 24 HOUR)' : 'NULL');

    const kodePesanan = `RU-${Date.now().toString().slice(-6)}`;
    const resolvedBuyerCity = kotaPembeli || (uRows[0].kota || '').trim() || null;
    const [ordRes] = await conn.query(
      `INSERT INTO pesanan
        (kode_pesanan, id_pengguna, nama_penerima, no_hp, alamat, kota_pembeli, latitude, longitude, lokasi_peta, opsi_pengiriman, kurir, metode_pembayaran, kode_voucher, total_harga, subtotal_barang, ongkos_kirim, biaya_layanan, komisi_persen, komisi_platform, dana_bersih_seller, status_pencairan, status_pesanan, status_pembayaran, qris_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${expiresSqlExpr})`,
      [
        kodePesanan,
        idPengguna,
        (namaPenerima || uRows[0].nama).trim(),
        (noHp || uRows[0].no_hp || '').trim(),
        (alamat || uRows[0].alamat || '').trim(),
        resolvedBuyerCity,
        latitude,
        longitude,
        lokasiPeta,
        opsiPengiriman,
        kurirPilihan,
        metodePembayaran,
        kodeVoucher,
        authoritativeTotal,
        subtotalBarang,
        ongkosKirim,
        biayaLayanan,
        komisiPersen,
        komisiPlatform,
        danaBersihSeller,
        initialPayoutStatus,
        initialOrderStatus,
        initialPayStatus
      ]
    );

    for (const it of resolvedItems) {
      await conn.query(
        'INSERT INTO detail_pesanan (id_pesanan, id_produk, nama_barang, harga, jumlah) VALUES (?, ?, ?, ?, ?)',
        [ordRes.insertId, it.id_produk, it.nama_barang, it.harga, it.jumlah]
      );
      if (isCod) {
        await conn.query('UPDATE produk SET terjual = 1 WHERE id_produk = ?', [it.id_produk]);
      }
      await conn.query('DELETE FROM keranjang WHERE id_pengguna = ? AND id_produk = ?', [idPengguna, it.id_produk]);
    }

    // Simpan otomatis alamat, kota, wilayah RajaOngkir & koordinat peta ke profil pengguna agar checkout berikutnya tidak perlu mengisi ulang
    const savedHp = (noHp || uRows[0].no_hp || '').trim();
    const savedCity = resolvedBuyerCity || uRows[0].kota || 'Purwokerto';
    const savedAlamat = (alamat || uRows[0].alamat || '').trim();
    await conn.query(
      `UPDATE pengguna
       SET no_hp = COALESCE(NULLIF(?, ''), no_hp),
           kota = COALESCE(NULLIF(?, ''), kota),
           alamat = COALESCE(NULLIF(?, ''), alamat),
           latitude = ?,
           longitude = ?,
           lokasi_peta = ?,
           destination_id = ?,
           destination_label = ?
       WHERE id_pengguna = ?`,
      [savedHp, savedCity, savedAlamat, latitude, longitude, lokasiPeta, destinationId, destinationLabel, idPengguna]
    );

    await conn.commit();

    const [createdRows] = await db.query(
      `SELECT o.*, u.nama AS user_name, u.email AS user_email
       FROM pesanan o
       LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
       WHERE o.id_pesanan = ?`,
      [ordRes.insertId]
    );
    const [hydratedOrder] = await hydrateOrders(createdRows);

    const sellerIdsToNotify = [...new Set((hydratedOrder?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
    for (const sId of sellerIdsToNotify) {
      if (Number(sId) !== Number(idPengguna)) {
        await createDbNotification(
          sId,
          `Pesanan Baru ${kodePesanan}`,
          `Ada pesanan masuk untuk ${hydratedOrder.product_summary} (${metodePembayaran}). Cek di Seller Center.`,
          'shopping-bag'
        );
      }
    }

    res.status(201).json({
      status: 'success',
      message: `Pesanan ${kodePesanan} berhasil dibuat.`,
      id_pesanan: ordRes.insertId,
      kode_pesanan: kodePesanan,
      data: hydratedOrder
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// POST /orders/:id/payment-proof - buyer uploads transfer payment proof image
app.post('/orders/:id/payment-proof', (req, res, next) => {
  const uploader = uploadProof.fields([
    { name: 'proof', maxCount: 1 },
    { name: 'bukti', maxCount: 1 },
    { name: 'image', maxCount: 1 }
  ]);
  uploader(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ status: 'error', message: 'Ukuran bukti pembayaran maksimal 5 MB.' });
      }
      return res.status(err.statusCode || 400).json({
        status: 'error',
        message: err.message || 'Gagal mengunggah bukti pembayaran.'
      });
    }
    return next();
  });
}, asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const uploaded = (req.files && (req.files.proof?.[0] || req.files.bukti?.[0] || req.files.image?.[0])) || null;
  if (!uploaded) {
    return res.status(400).json({ status: 'error', message: 'Pilih foto / screenshot bukti transfer terlebih dahulu.' });
  }

  const removeTempFile = () => {
    try {
      if (uploaded.path && fs.existsSync(uploaded.path)) fs.unlinkSync(uploaded.path);
    } catch {}
  };

  const [rows] = await db.query('SELECT * FROM pesanan WHERE id_pesanan = ?', [req.params.id]);
  if (!rows.length) {
    removeTempFile();
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }

  const order = rows[0];
  const authUserId = getOptionalAuthUserId(req);
  if (authUserId && Number(order.id_pengguna) !== authUserId) {
    removeTempFile();
    return res.status(403).json({ status: 'error', message: 'Anda tidak berhak mengunggah bukti untuk pesanan ini.' });
  }
  if (order.status_pesanan === 'Dibatalkan') {
    removeTempFile();
    return res.status(400).json({ status: 'error', message: 'Pesanan sudah dibatalkan.' });
  }
  if (isCodPaymentMethod(order.metode_pembayaran)) {
    removeTempFile();
    return res.status(400).json({ status: 'error', message: 'Pesanan COD tidak memerlukan upload bukti transfer.' });
  }
  if (order.status_pembayaran === 'Tervalidasi') {
    removeTempFile();
    return res.status(400).json({ status: 'error', message: 'Pembayaran pesanan ini sudah divalidasi oleh penjual.' });
  }

  const relPath = `public/uploads/${uploaded.filename}`;
  const note = String(req.body.catatan_pembayaran ?? req.body.note ?? '').trim();

  const [orderItems] = await db.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [req.params.id]);
  for (const it of orderItems) {
    const [[claimed]] = await db.query(
      `SELECT COUNT(*) AS cnt
       FROM detail_pesanan dp
       JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
       WHERE dp.id_produk = ?
         AND o.id_pesanan != ?
         AND o.status_pesanan != 'Dibatalkan'
         AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'
         AND (
           o.status_pembayaran IN ('Menunggu Validasi', 'Tervalidasi', 'COD')
           OR UPPER(COALESCE(o.metode_pembayaran, '')) LIKE '%COD%'
         )`,
      [it.id_produk, req.params.id]
    );
    if (Number(claimed.cnt) > 0) {
      removeTempFile();
      await db.query(
        `UPDATE pesanan
         SET status_pesanan = 'Dibatalkan',
             catatan_pembayaran = 'Produk pada pesanan ini sudah lebih dulu dibeli dan dibayar pengguna lain.'
         WHERE id_pesanan = ?`,
        [req.params.id]
      );
      return res.status(400).json({
        status: 'error',
        message: 'Maaf, produk pada pesanan ini sudah lebih dulu dibeli dan dibayar pengguna lain.'
      });
    }
  }

  await db.query(
    `UPDATE pesanan
     SET bukti_pembayaran = ?,
         catatan_pembayaran = ?,
         status_pembayaran = 'Menunggu Validasi',
         status_pesanan = 'Menunggu Validasi Pembayaran',
         divalidasi_pada = NULL
     WHERE id_pesanan = ?`,
    [relPath, note || null, req.params.id]
  );

  for (const it of orderItems) {
    await db.query('UPDATE produk SET terjual = 1 WHERE id_produk = ?', [it.id_produk]);
  }

  const [updatedRows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ?`,
    [req.params.id]
  );
  const [hydrated] = await hydrateOrders(updatedRows);

  const sellerIdsToNotify = [...new Set((hydrated?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
  for (const sId of sellerIdsToNotify) {
    if (Number(sId) !== Number(order.id_pengguna)) {
      await createDbNotification(
        sId,
        `Bukti Pembayaran ${order.kode_pesanan} Diterima`,
        `Pembeli telah mengirim bukti transfer untuk ${order.kode_pesanan}. Menunggu verifikasi Admin ReUse Market.`,
        'receipt'
      );
    }
  }

  res.json({
    status: 'success',
    message: `Bukti pembayaran untuk ${order.kode_pesanan} berhasil dikirim dan sedang diverifikasi Admin.`,
    data: hydrated
  });
}));

// PATCH /orders/:id/payment-validation - Admin validates or rejects buyer's transfer proof
app.patch('/orders/:id/payment-validation', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const decision = String(req.body.decision || req.body.aksi || '').trim().toLowerCase();
  const reason = String(req.body.reason ?? req.body.catatan ?? '').trim();
  const isApprove = decision === 'approve' || decision === 'terima' || decision === 'valid';
  const isReject = decision === 'reject' || decision === 'tolak';

  if (!isApprove && !isReject) {
    return res.status(400).json({ status: 'error', message: 'Keputusan validasi harus "approve" atau "reject".' });
  }

  const isAdminReq = req.headers['x-admin-panel'] === 'true';
  if (!isAdminReq) {
    return res.status(403).json({
      status: 'error',
      message: 'Verifikasi bukti transfer dilakukan oleh Admin melalui Admin Panel.'
    });
  }

  const [rows] = await db.query('SELECT * FROM pesanan WHERE id_pesanan = ?', [req.params.id]);
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const order = rows[0];

  if (order.status_pesanan === 'Dibatalkan') {
    return res.status(400).json({ status: 'error', message: 'Pesanan yang sudah dibatalkan tidak dapat divalidasi.' });
  }
  if (!order.bukti_pembayaran) {
    return res.status(400).json({ status: 'error', message: 'Pembeli belum mengunggah bukti pembayaran.' });
  }

  const [valItems] = await db.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [req.params.id]);
  if (isApprove) {
    await db.query(
      `UPDATE pesanan
       SET status_pembayaran = 'Tervalidasi',
           status_pesanan = 'Diproses',
           divalidasi_pada = NOW()
       WHERE id_pesanan = ?`,
      [req.params.id]
    );
    for (const it of valItems) {
      await db.query('UPDATE produk SET terjual = 1 WHERE id_produk = ?', [it.id_produk]);
    }
  } else {
    const rejectMsg = reason || 'Bukti transfer tidak sesuai atau tidak terbaca. Silakan kirim ulang bukti pembayaran.';
    await db.query(
      `UPDATE pesanan
       SET status_pembayaran = 'Ditolak',
           status_pesanan = 'Menunggu Pembayaran',
           catatan_pembayaran = ?,
           divalidasi_pada = NULL
       WHERE id_pesanan = ?`,
      [rejectMsg, req.params.id]
    );
    for (const it of valItems) {
      const [[otherClaim]] = await db.query(
        `SELECT COUNT(*) AS cnt
         FROM detail_pesanan dp
         JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
         WHERE dp.id_produk = ?
           AND o.id_pesanan != ?
           AND o.status_pesanan != 'Dibatalkan'
           AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'
           AND (
             o.status_pembayaran IN ('Menunggu Validasi', 'Tervalidasi', 'COD')
             OR UPPER(COALESCE(o.metode_pembayaran, '')) LIKE '%COD%'
           )`,
        [it.id_produk, req.params.id]
      );
      if (Number(otherClaim.cnt) === 0) {
        await db.query('UPDATE produk SET terjual = 0 WHERE id_produk = ?', [it.id_produk]);
      }
    }
  }

  const [updatedRows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ?`,
    [req.params.id]
  );
  const [hydrated] = await hydrateOrders(updatedRows);

  await createDbNotification(
    order.id_pengguna,
    isApprove ? `Pembayaran ${order.kode_pesanan} Terverifikasi` : `Bukti Transfer ${order.kode_pesanan} Ditolak`,
    isApprove
      ? `Admin telah memverifikasi pembayaran untuk pesanan ${order.kode_pesanan}. Penjual akan segera mengemas barangmu.`
      : `Bukti transfer untuk ${order.kode_pesanan} ditolak Admin (${reason || 'silakan kirim ulang bukti transfer'}).`,
    isApprove ? 'check-circle' : 'alert-circle'
  );

  if (isApprove) {
    const sellerIds = [...new Set((hydrated?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
    for (const sId of sellerIds) {
      if (Number(sId) !== Number(order.id_pengguna)) {
        await createDbNotification(
          sId,
          `Pembayaran Terkonfirmasi • Kemas ${order.kode_pesanan}`,
          `Pembayaran ${order.kode_pesanan} sudah diverifikasi Admin (hak pencairan Rp${Number(hydrated.dana_bersih_seller || 0).toLocaleString('id-ID')}). Segera kemas & input No. Resi.`,
          'package'
        );
      }
    }
  }

  res.json({
    status: 'success',
    message: isApprove
      ? `Pembayaran ${order.kode_pesanan} tervalidasi! Penjual telah diberitahu untuk mengemas pesanan.`
      : `Bukti pembayaran ${order.kode_pesanan} ditolak. Pembeli diminta mengirim ulang bukti transfer.`,
    data: hydrated
  });
}));

// PATCH /orders/:id/status - update status_pesanan (supports kurir + no_resi & marks Siap Dicairkan on Selesai)
app.patch('/orders/:id/status', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const status = req.body.status_pesanan ?? req.body.status;
  const kurir = req.body.kurir ? String(req.body.kurir).trim().slice(0, 60) : null;
  const noResi = req.body.no_resi ? String(req.body.no_resi).trim().slice(0, 100) : null;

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
    const order = existing[0];

    const isAdminReq = req.headers['x-admin-panel'] === 'true';
    const isCod = isCodPaymentMethod(order.metode_pembayaran);
    const needsValidation = !isCod &&
      order.status_pembayaran !== 'Tervalidasi' &&
      ['Diproses', 'Dikonfirmasi & Dikemas', 'Dalam Pengiriman', 'Selesai', 'Pesanan Selesai'].includes(status);

    if (needsValidation && !isAdminReq) {
      const err = new Error('Pembayaran belum tervalidasi. Tunggu konfirmasi Admin / Midtrans terlebih dahulu sebelum mengemas atau mengirim.');
      err.statusCode = 400;
      throw err;
    }

    const isCompleting = status === 'Selesai' || status === 'Pesanan Selesai';
    let nextPayoutStatus = order.status_pencairan || (isCod ? 'COD' : 'Menunggu Selesai');
    if (status === 'Dibatalkan') {
      nextPayoutStatus = 'Dibatalkan';
    } else if (isCompleting) {
      nextPayoutStatus = isCod
        ? 'COD'
        : (order.status_pembayaran === 'Tervalidasi' && nextPayoutStatus !== 'Sudah Dicairkan' ? 'Siap Dicairkan' : nextPayoutStatus);
    }

    let nextTrackingLogs = order.tracking_logs || null;
    if (status === 'Dalam Pengiriman' && !parseTrackingLogs(order.tracking_logs)) {
      const { originCity, destinationCity } = await resolveOrderRouteCities(order);
      const effectiveCourier = kurir || order.kurir || 'Kurir Ekspedisi';
      const effectiveResi = noResi || order.no_resi || buildCourierWaybillCode(effectiveCourier);
      const initTl = buildLogisticsTimeline({
        courier: effectiveCourier,
        waybill: effectiveResi,
        originCity,
        destinationCity,
        initialStage: 1,
        simulation: isShippingSimulationEnabled()
      });
      nextTrackingLogs = JSON.stringify(initTl);
    } else if (isCompleting) {
      const existingTl = parseTrackingLogs(order.tracking_logs);
      if (existingTl && Array.isArray(existingTl.steps)) {
        const nowIso = new Date().toISOString();
        const nowLabel = formatWibTimeLabel(nowIso);
        existingTl.current_stage = 4;
        existingTl.arrived = true;
        existingTl.last_advanced_at = nowIso;
        existingTl.steps = existingTl.steps.map((s) => ({ ...s, done: true, time: s.time || nowLabel }));
        nextTrackingLogs = JSON.stringify(existingTl);
      }
    }

    await conn.query(
      `UPDATE pesanan
       SET status_pesanan = ?,
           kurir = COALESCE(?, kurir),
           no_resi = COALESCE(?, no_resi),
           tracking_logs = COALESCE(?, tracking_logs),
           status_pencairan = ?
       WHERE id_pesanan = ?`,
      [status, kurir, noResi, nextTrackingLogs, nextPayoutStatus, req.params.id]
    );

    if (status === 'Dibatalkan') {
      const [items] = await conn.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [req.params.id]);
      for (const it of items) {
        const [[otherActive]] = await conn.query(
          `SELECT COUNT(*) AS cnt
           FROM detail_pesanan dp
           JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
           WHERE dp.id_produk = ?
             AND o.id_pesanan != ?
             AND o.status_pesanan != 'Dibatalkan'
             AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'
             AND NOT (
               COALESCE(o.status_pembayaran, 'Belum Bayar') IN ('Belum Bayar', 'Ditolak')
               AND UPPER(COALESCE(o.metode_pembayaran, '')) NOT LIKE '%COD%'
             )`,
          [it.id_produk, req.params.id]
        );
        if (otherActive.cnt === 0) {
          await conn.query('UPDATE produk SET terjual = 0 WHERE id_produk = ?', [it.id_produk]);
        }
      }
    }

    await conn.commit();

    const shippingSuffix = noResi ? ` (${kurir || 'Kurir'} • Resi: ${noResi})` : '';
    await createDbNotification(
      order.id_pengguna,
      `Update Pesanan ${order.kode_pesanan}`,
      `Status pesanan ${order.kode_pesanan} kini: ${status}${shippingSuffix}.`,
      'truck'
    );

    if (isCompleting && nextPayoutStatus === 'Siap Dicairkan') {
      const [hRows] = await db.query(
        'SELECT o.*, u.nama AS user_name, u.email AS user_email FROM pesanan o LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna WHERE o.id_pesanan = ?',
        [req.params.id]
      );
      const [hydratedDone] = await hydrateOrders(hRows);

      // Untuk pesanan Midtrans QRIS, langsung jalankan Auto-Payout ke rekening seller via Midtrans Iris
      let irisResult = null;
      if (isGatewayPaymentMethod(order.metode_pembayaran)) {
        irisResult = await executeIrisDisbursementForOrder(order.id_pesanan).catch((e) => ({
          ok: false,
          error: e.message
        }));
      }

      if (!irisResult || (!irisResult.ok && irisResult.status_pencairan !== 'Sudah Dicairkan')) {
        const sellerIds = [...new Set((hydratedDone?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
        for (const sId of sellerIds) {
          if (Number(sId) !== Number(order.id_pengguna)) {
            await createDbNotification(
              sId,
              `Dana ${order.kode_pesanan} Siap Dicairkan!`,
              `Pembeli mengonfirmasi pesanan diterima. Dana bersih Rp${Number(hydratedDone.dana_bersih_seller || 0).toLocaleString('id-ID')} siap dicairkan ke rekening pencairanmu.`,
              'wallet'
            );
          }
        }
      }

      return res.json({
        status: 'success',
        message: irisResult?.ok
          ? `Pesanan ${order.kode_pesanan} selesai! Dana penjual Rp${Number(hydratedDone.dana_bersih_seller || 0).toLocaleString('id-ID')} otomatis diproses via Midtrans Iris (${irisResult.reference_no}).`
          : `Status pesanan ${order.kode_pesanan} diperbarui menjadi "${status}".`,
        iris_payout: irisResult
      });
    }

    res.json({
      status: 'success',
      message: `Status pesanan ${order.kode_pesanan} diperbarui menjadi "${status}".`
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// PATCH /orders/:id/payout - Admin disburses escrow funds to seller's registered bank/ewallet account
app.patch('/orders/:id/payout', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const isAdminReq = req.headers['x-admin-panel'] === 'true';
  if (!isAdminReq) {
    return res.status(403).json({ status: 'error', message: 'Hanya Admin yang dapat melakukan pencairan dana ke penjual.' });
  }

  const [rows] = await db.query('SELECT * FROM pesanan WHERE id_pesanan = ? LIMIT 1', [req.params.id]);
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const order = rows[0];
  if (!['Selesai', 'Pesanan Selesai'].includes(order.status_pesanan)) {
    return res.status(400).json({ status: 'error', message: 'Pesanan harus berstatus Selesai (diterima pembeli) sebelum dana dicairkan.' });
  }
  if (isCodPaymentMethod(order.metode_pembayaran)) {
    return res.status(400).json({ status: 'error', message: 'Pesanan COD dibayar tunai langsung ke penjual dan tidak memerlukan pencairan.' });
  }
  if (order.status_pembayaran !== 'Tervalidasi') {
    return res.status(400).json({ status: 'error', message: 'Pembayaran pesanan belum berstatus Tervalidasi.' });
  }
  if (order.status_pencairan === 'Sudah Dicairkan') {
    return res.status(400).json({ status: 'error', message: 'Dana pesanan ini sudah dicairkan sebelumnya.' });
  }

  const note = req.body.catatan_pencairan ? String(req.body.catatan_pencairan).trim() : 'Dana telah ditransfer Admin ke rekening penjual.';
  await db.query(
    `UPDATE pesanan
     SET status_pencairan = 'Sudah Dicairkan',
         dicairkan_pada = NOW(),
         catatan_pencairan = ?
     WHERE id_pesanan = ?`,
    [note, order.id_pesanan]
  );

  const [updatedRows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ?`,
    [order.id_pesanan]
  );
  const [hydrated] = await hydrateOrders(updatedRows);

  const sellerIds = [...new Set((hydrated?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
  for (const sId of sellerIds) {
    if (Number(sId) !== Number(order.id_pengguna)) {
      await createDbNotification(
        sId,
        `Pencairan Dana ${order.kode_pesanan} Berhasil!`,
        `Admin telah mentransfer dana bersih Rp${Number(hydrated.dana_bersih_seller || 0).toLocaleString('id-ID')} ke rekening pencairan tokomu.`,
        'wallet'
      );
    }
  }

  res.json({
    status: 'success',
    message: `Dana Rp${Number(hydrated.dana_bersih_seller || 0).toLocaleString('id-ID')} berhasil dicairkan ke penjual.`,
    data: hydrated
  });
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

// GET /notifications/:id_pengguna - fetch user notifications from db_reuse.notifikasi
app.get('/notifications/:id_pengguna', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const idPengguna = parseInt(req.params.id_pengguna, 10);
  if (!idPengguna) return res.json({ status: 'success', data: [] });
  const [rows] = await db.query(
    'SELECT * FROM notifikasi WHERE id_pengguna = ? ORDER BY id_notifikasi DESC LIMIT 50',
    [idPengguna]
  );
  res.json({ status: 'success', data: rows });
}));

// POST /notifications - create user notification in DB
app.post('/notifications', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const { id_pengguna, judul, pesan, ikon } = req.body;
  if (!id_pengguna || !judul) {
    return res.status(400).json({ status: 'error', message: 'id_pengguna dan judul wajib diisi.' });
  }
  const [result] = await db.query(
    'INSERT INTO notifikasi (id_pengguna, judul, pesan, ikon) VALUES (?, ?, ?, ?)',
    [parseInt(id_pengguna, 10), String(judul).slice(0, 150), String(pesan || ''), String(ikon || 'bell').slice(0, 40)]
  );
  res.status(201).json({ status: 'success', id_notifikasi: result.insertId });
}));

// PATCH /notifications/:id/read - mark 1 notification as read
app.patch('/notifications/:id/read', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  await db.query('UPDATE notifikasi SET dibaca = 1 WHERE id_notifikasi = ?', [req.params.id]);
  res.json({ status: 'success' });
}));

// PATCH /notifications/user/:id_pengguna/read-all - mark all notifications read
app.patch('/notifications/user/:id_pengguna/read-all', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  await db.query('UPDATE notifikasi SET dibaca = 1 WHERE id_pengguna = ?', [req.params.id_pengguna]);
  res.json({ status: 'success' });
}));

function getMidtransConfig() {
  const serverKey = String(process.env.MIDTRANS_SERVER_KEY || '').trim();
  const isProd = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  return {
    serverKey,
    isProd,
    snapUrl: isProd
      ? 'https://app.midtrans.com/snap/v1/transactions'
      : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    chargeUrl: isProd
      ? 'https://api.midtrans.com/v2/charge'
      : 'https://api.sandbox.midtrans.com/v2/charge',
    statusBaseUrl: isProd
      ? 'https://api.midtrans.com/v2'
      : 'https://api.sandbox.midtrans.com/v2'
  };
}

async function applyGatewayStatusUpdate(orderCode, transactionStatus, approvalCode, fraudStatus = 'accept') {
  await ensureOrderPaymentColumns();
  const txLower = String(transactionStatus || '').toLowerCase();
  const fraudLower = String(fraudStatus || '').toLowerCase();

  let newOrderStatus = null;
  let newPayStatus = null;
  if ((txLower === 'settlement' || (txLower === 'capture' && fraudLower !== 'challenge')) && fraudLower !== 'deny') {
    newOrderStatus = 'Menunggu diproses';
    newPayStatus = 'Tervalidasi';
  } else if (['expire', 'cancel', 'deny'].includes(txLower)) {
    newOrderStatus = 'Dibatalkan';
  }

  const [rows] = await db.query(
    'SELECT * FROM pesanan WHERE kode_pesanan = ? OR id_pesanan = ? LIMIT 1',
    [orderCode, orderCode]
  );
  if (!rows.length) {
    return { updated: false, order: null, newOrderStatus, newPayStatus };
  }
  const order = rows[0];

  if (newPayStatus === 'Tervalidasi' && order.status_pembayaran !== 'Tervalidasi') {
    const resolvedApproval = approvalCode || `MIDTRANS-${txLower.toUpperCase()}`;
    await db.query(
      `UPDATE pesanan
       SET status_pesanan = CASE WHEN status_pesanan IN ('Pending', 'Menunggu Pembayaran') THEN 'Menunggu diproses' ELSE status_pesanan END,
           status_pembayaran = 'Tervalidasi',
           approval_code = COALESCE(?, approval_code),
           divalidasi_pada = COALESCE(divalidasi_pada, NOW())
       WHERE id_pesanan = ?`,
      [resolvedApproval, order.id_pesanan]
    );
    const [paidItems] = await db.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [order.id_pesanan]);
    for (const it of paidItems) {
      await db.query('UPDATE produk SET terjual = 1 WHERE id_produk = ?', [it.id_produk]);
    }
    await createDbNotification(
      order.id_pengguna,
      `Pembayaran ${order.kode_pesanan} Berhasil`,
      `Pembayaran QRIS Midtrans untuk pesanan ${order.kode_pesanan} telah terkonfirmasi (${resolvedApproval}). Pesananmu segera diproses.`,
      'check-circle'
    );
    const [hydratedList] = await hydrateOrders([order]);
    const sellerIds = [...new Set((hydratedList?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
    for (const sId of sellerIds) {
      if (Number(sId) !== Number(order.id_pengguna)) {
        await createDbNotification(
          sId,
          `Pembayaran Masuk ${order.kode_pesanan}`,
          `Pesanan ${order.kode_pesanan} sudah lunas melalui QRIS Midtrans dan siap dikemas.`,
          'check-circle'
        );
      }
    }
  } else if (newOrderStatus === 'Dibatalkan' && order.status_pesanan !== 'Dibatalkan') {
    await db.query(
      `UPDATE pesanan
       SET status_pesanan = 'Dibatalkan',
           status_pembayaran = CASE WHEN ? = 'expire' THEN 'Kedaluwarsa' ELSE status_pembayaran END,
           approval_code = COALESCE(?, approval_code)
       WHERE id_pesanan = ?`,
      [txLower, approvalCode || `MIDTRANS-${txLower.toUpperCase()}`, order.id_pesanan]
    );
    const [items] = await db.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [order.id_pesanan]);
    for (const it of items) {
      const [[otherActive]] = await db.query(
        `SELECT COUNT(*) AS cnt
         FROM detail_pesanan dp
         JOIN pesanan o ON o.id_pesanan = dp.id_pesanan
         WHERE dp.id_produk = ?
           AND o.id_pesanan != ?
           AND o.status_pesanan != 'Dibatalkan'
           AND COALESCE(o.status_pembayaran, '') != 'Kedaluwarsa'`,
        [it.id_produk, order.id_pesanan]
      );
      if (Number(otherActive.cnt) === 0) {
        await db.query('UPDATE produk SET terjual = 0 WHERE id_produk = ?', [it.id_produk]);
      }
    }
    await createDbNotification(
      order.id_pengguna,
      `Pesanan ${order.kode_pesanan} Dibatalkan`,
      `Transaksi QRIS untuk ${order.kode_pesanan} berstatus ${txLower} dan barang kembali tersedia.`,
      'x-circle'
    );
  }

  const [refetched] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ?`,
    [order.id_pesanan]
  );
  const [hydratedOrder] = await hydrateOrders(refetched);
  return { updated: Boolean(newOrderStatus), order: hydratedOrder, newOrderStatus, newPayStatus };
}

// POST /orders/:id/expire - mark expired unpaid order as cancelled and ensure product stays available
app.post('/orders/:id/expire', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const idOrCode = req.params.id;
  await expireUnpaidOrders(idOrCode, 10);
  const [rows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ? OR o.kode_pesanan = ?
     LIMIT 1`,
    [idOrCode, idOrCode]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const [hydrated] = await hydrateOrders(rows);
  res.json({
    status: 'success',
    expired: hydrated.status_pesanan === 'Dibatalkan',
    data: hydrated
  });
}));

// POST /orders/:id/pay-qris - verify QRIS payment and mark order as paid
app.post('/orders/:id/pay-qris', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const idOrCode = req.params.id;
  const approvalCode = req.body.approval_code || ('EDC-' + Math.floor(100000 + Math.random() * 900000));
  const [rows] = await db.query(
    'SELECT * FROM pesanan WHERE id_pesanan = ? OR kode_pesanan = ? LIMIT 1',
    [idOrCode, idOrCode]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const order = rows[0];
  await db.query(
    `UPDATE pesanan
     SET status_pesanan = 'Menunggu diproses',
         status_pembayaran = 'Tervalidasi',
         approval_code = ?,
         divalidasi_pada = NOW()
     WHERE id_pesanan = ?`,
    [approvalCode, order.id_pesanan]
  );
  const [paidItems] = await db.query('SELECT id_produk FROM detail_pesanan WHERE id_pesanan = ?', [order.id_pesanan]);
  for (const it of paidItems) {
    await db.query('UPDATE produk SET terjual = 1 WHERE id_produk = ?', [it.id_produk]);
  }

  await createDbNotification(
    order.id_pengguna,
    `Pembayaran QRIS ${order.kode_pesanan} Berhasil`,
    `Pembayaran QRIS (${approvalCode}) untuk pesanan ${order.kode_pesanan} telah terverifikasi.`,
    'check-circle'
  );

  const [updatedRows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ?`,
    [order.id_pesanan]
  );
  const [hydrated] = await hydrateOrders(updatedRows);

  const sellerIds = [...new Set((hydrated?.seller_payouts || []).map((s) => s.id_pengguna).filter(Boolean))];
  for (const sId of sellerIds) {
    if (Number(sId) !== Number(order.id_pengguna)) {
      await createDbNotification(
        sId,
        `Pembayaran QRIS Masuk ${order.kode_pesanan}`,
        `Pesanan ${order.kode_pesanan} telah lunas via QRIS (${approvalCode}) dan siap dikemas.`,
        'check-circle'
      );
    }
  }

  res.json({
    status: 'success',
    message: 'Pembayaran QRIS terverifikasi.',
    kode_pesanan: order.kode_pesanan,
    approval_code: approvalCode,
    status_pesanan: 'Menunggu diproses',
    status_pembayaran: 'Tervalidasi',
    data: hydrated
  });
}));

async function ensureMidtransQrisForOrder({ orderId, grossAmount, customerName, customerEmail, customerPhone }) {
  await ensureOrderPaymentColumns();
  const { serverKey, chargeUrl } = getMidtransConfig();
  if (!serverKey) {
    const err = new Error('MIDTRANS_SERVER_KEY belum diatur di file .env.');
    err.statusCode = 400;
    throw err;
  }

  const cleanOrderId = String(orderId || '').trim();
  const [existingOrd] = await db.query(
    'SELECT id_pesanan, total_harga, status_pesanan, qris_url, qris_string, qris_expires_at, nama_penerima, no_hp FROM pesanan WHERE kode_pesanan = ? LIMIT 1',
    [cleanOrderId]
  );
  const orderRow = existingOrd[0] || null;
  if (orderRow && orderRow.status_pesanan === 'Dibatalkan') {
    const err = new Error('Pesanan ini sudah dibatalkan atau kedaluwarsa.');
    err.statusCode = 400;
    throw err;
  }

  const amount = Math.max(1000, parseInt(grossAmount || orderRow?.total_harga, 10) || 0);
  if (!cleanOrderId || !amount) {
    const err = new Error('order_id dan gross_amount wajib valid.');
    err.statusCode = 400;
    throw err;
  }

  if (orderRow && orderRow.qris_url && orderRow.qris_string) {
    return {
      order_id: cleanOrderId,
      gross_amount: amount,
      qris_url: orderRow.qris_url,
      qris_string: orderRow.qris_string,
      image_url: `/api/payment/midtrans/qris/${encodeURIComponent(cleanOrderId)}/image`,
      download_url: `/api/payment/midtrans/qris/${encodeURIComponent(cleanOrderId)}/image?download=1`,
      qris_expires_at: orderRow.qris_expires_at || null,
      cached: true
    };
  }

  const auth = Buffer.from(`${serverKey}:`).toString('base64');
  let response;
  try {
    response = await axios.post(
      chargeUrl,
      {
        payment_type: 'qris',
        transaction_details: {
          order_id: cleanOrderId,
          gross_amount: amount
        },
        qris: {
          acquirer: 'gopay'
        },
        custom_expiry: {
          expiry_duration: 15,
          unit: 'minute'
        },
        customer_details: {
          first_name: customerName || orderRow?.nama_penerima || 'Pembeli ReUse',
          email: customerEmail || 'pembeli@reuse.id',
          phone: customerPhone || orderRow?.no_hp || ''
        }
      },
      {
        timeout: 15000,
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        }
      }
    );
  } catch (err) {
    const apiErr = new Error(err.response?.data?.status_message || err.response?.data?.error_messages?.[0] || err.message || 'Gagal generate QRIS Midtrans.');
    apiErr.statusCode = Number(err.response?.status || err.response?.data?.status_code) || 502;
    throw apiErr;
  }

  const data = response.data || {};
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const qrAction = actions.find((a) => a.name === 'generate-qr-code') || actions.find((a) => a.name === 'generate-qr-code-v2');
  const qrUrl = qrAction?.url || '';
  const qrString = data.qr_string || '';
  if (!qrUrl) {
    const err = new Error('Midtrans Core API tidak mengembalikan URL gambar QRIS.');
    err.statusCode = 502;
    throw err;
  }

  if (orderRow) {
    await db.query(
      `UPDATE pesanan
       SET qris_url = ?,
           qris_string = ?,
           qris_expires_at = COALESCE(qris_expires_at, DATE_ADD(NOW(), INTERVAL 15 MINUTE))
       WHERE id_pesanan = ?`,
      [qrUrl, qrString || null, orderRow.id_pesanan]
    );
  }

  const [[refreshedOrd]] = orderRow
    ? await db.query('SELECT qris_expires_at FROM pesanan WHERE id_pesanan = ?', [orderRow.id_pesanan])
    : [{ qris_expires_at: null }];

  return {
    order_id: cleanOrderId,
    gross_amount: amount,
    transaction_id: data.transaction_id || null,
    qris_url: qrUrl,
    qris_string: qrString,
    image_url: `/api/payment/midtrans/qris/${encodeURIComponent(cleanOrderId)}/image`,
    download_url: `/api/payment/midtrans/qris/${encodeURIComponent(cleanOrderId)}/image?download=1`,
    expiry_time: data.expiry_time || null,
    qris_expires_at: refreshedOrd?.qris_expires_at || null,
    cached: false
  };
}

// POST /payment/midtrans/qris - generate real scannable dynamic QRIS for exact order amount via Midtrans Core API
app.post('/payment/midtrans/qris', asyncHandler(async (req, res) => {
  const { order_id, gross_amount, customer_name, customer_email, customer_phone } = req.body;
  const qrisData = await ensureMidtransQrisForOrder({
    orderId: order_id,
    grossAmount: gross_amount,
    customerName: customer_name,
    customerEmail: customer_email,
    customerPhone: customer_phone
  });
  res.json({
    status: 'success',
    ...qrisData
  });
}));

// GET /payment/midtrans/qris/:order_id/image - stream PNG QRIS image (supports ?download=1 attachment)
app.get('/payment/midtrans/qris/:order_id/image', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const orderCode = String(req.params.order_id || '').trim();
  if (!orderCode) {
    return res.status(400).json({ status: 'error', message: 'order_id wajib diisi.' });
  }
  await expireUnpaidOrders(orderCode);

  const [rows] = await db.query(
    'SELECT id_pesanan, kode_pesanan, total_harga, status_pesanan, qris_url, nama_penerima, no_hp FROM pesanan WHERE kode_pesanan = ? LIMIT 1',
    [orderCode]
  );
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const orderRow = rows[0];
  if (orderRow.status_pesanan === 'Dibatalkan') {
    return res.status(410).json({ status: 'error', message: 'QRIS kedaluwarsa karena pesanan telah dibatalkan.' });
  }

  let qrisUrl = orderRow.qris_url;
  if (!qrisUrl) {
    const qrisData = await ensureMidtransQrisForOrder({
      orderId: orderRow.kode_pesanan,
      grossAmount: orderRow.total_harga,
      customerName: orderRow.nama_penerima,
      customerPhone: orderRow.no_hp
    });
    qrisUrl = qrisData.qris_url;
  }

  const imgRes = await axios.get(qrisUrl, { responseType: 'arraybuffer', timeout: 15000 });
  const pngBuffer = Buffer.from(imgRes.data);
  const safeName = orderCode.replace(/[^A-Za-z0-9_-]/g, '');

  res.setHeader('Content-Type', imgRes.headers['content-type'] || 'image/png');
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="QRIS-${safeName}.png"`);
  }
  return res.send(pngBuffer);
}));

// POST /payment/midtrans/token - create Midtrans Snap transaction token & redirect URL
app.post('/payment/midtrans/token', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const { serverKey, snapUrl } = getMidtransConfig();
  if (!serverKey) {
    return res.status(400).json({
      status: 'error',
      message: 'MIDTRANS_SERVER_KEY belum diatur di file .env.'
    });
  }
  const { order_id, gross_amount, customer_name, customer_email, customer_phone } = req.body;
  const amount = Math.max(1000, parseInt(gross_amount, 10) || 0);
  if (!order_id || !amount) {
    return res.status(400).json({ status: 'error', message: 'order_id dan gross_amount wajib valid.' });
  }

  // Return saved Midtrans redirect_url if already generated for this order
  const [existingOrd] = await db.query(
    'SELECT id_pesanan, midtrans_url FROM pesanan WHERE kode_pesanan = ? LIMIT 1',
    [String(order_id)]
  );
  if (existingOrd.length && existingOrd[0].midtrans_url) {
    return res.json({
      status: 'success',
      token: null,
      redirect_url: existingOrd[0].midtrans_url,
      cached: true
    });
  }

  const auth = Buffer.from(`${serverKey}:`).toString('base64');
  try {
    const response = await axios.post(
      snapUrl,
      {
        transaction_details: {
          order_id: String(order_id),
          gross_amount: amount
        },
        customer_details: {
          first_name: customer_name || 'Pembeli ReUse',
          email: customer_email || 'pembeli@reuse.id',
          phone: customer_phone || ''
        }
      },
      {
        timeout: 15000,
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        }
      }
    );
    if (existingOrd.length && response.data?.redirect_url) {
      await db.query(
        'UPDATE pesanan SET midtrans_url = ?, qris_expires_at = COALESCE(qris_expires_at, DATE_ADD(NOW(), INTERVAL 15 MINUTE)) WHERE id_pesanan = ?',
        [response.data.redirect_url, existingOrd[0].id_pesanan]
      );
    }
    return res.json({
      status: 'success',
      token: response.data.token,
      redirect_url: response.data.redirect_url
    });
  } catch (err) {
    const status = err.response?.status || 502;
    const msg = err.response?.data?.error_messages?.[0] || err.message || 'Gagal menghubungi Midtrans.';
    return res.status(status).json({ status: 'error', message: msg });
  }
}));

// GET /payment/midtrans/status/:order_id - query live Midtrans transaction status and sync DB
app.get('/payment/midtrans/status/:order_id', asyncHandler(async (req, res) => {
  const { serverKey, statusBaseUrl } = getMidtransConfig();
  const orderId = String(req.params.order_id || '').trim();
  if (!serverKey) {
    return res.status(400).json({ status: 'error', message: 'MIDTRANS_SERVER_KEY belum diatur di file .env.' });
  }
  if (!orderId) {
    return res.status(400).json({ status: 'error', message: 'order_id wajib diisi.' });
  }

  const auth = Buffer.from(`${serverKey}:`).toString('base64');
  try {
    const response = await axios.get(`${statusBaseUrl}/${encodeURIComponent(orderId)}/status`, {
      timeout: 12000,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json'
      }
    });
    const txStatus = response.data?.transaction_status || 'pending';
    const fraudStatus = response.data?.fraud_status || 'accept';
    const approvalCode = response.data?.approval_code || response.data?.transaction_id || null;
    const syncRes = await applyGatewayStatusUpdate(orderId, txStatus, approvalCode, fraudStatus);
    return res.json({
      status: 'success',
      transaction_status: txStatus,
      payment_type: response.data?.payment_type || null,
      order: syncRes.order,
      updated: syncRes.updated
    });
  } catch (err) {
    const status = err.response?.status || 502;
    const msg = err.response?.data?.status_message || err.message || 'Gagal memeriksa status Midtrans.';
    return res.status(status).json({ status: 'error', message: msg });
  }
}));

// POST /payment/midtrans/webhook - receive Midtrans notification callback
app.post('/payment/midtrans/webhook', asyncHandler(async (req, res) => {
  const { order_id, transaction_status, approval_code, fraud_status, transaction_id } = req.body;
  if (!order_id) return res.status(400).json({ status: 'error', message: 'order_id kosong.' });

  const syncRes = await applyGatewayStatusUpdate(
    order_id,
    transaction_status,
    approval_code || transaction_id || null,
    fraud_status || 'accept'
  );
  res.json({
    status: 'success',
    order_id,
    updated_status: syncRes.newOrderStatus,
    payment_status: syncRes.newPayStatus
  });
}));

// ==================== MIDTRANS IRIS AUTO-PAYOUT (DISBURSEMENT KE SELLER) ====================
const IRIS_BANK_CODES = {
  bca: 'bca',
  bri: 'bri',
  bni: 'bni',
  mandiri: 'mandiri',
  bsi: 'bsi',
  'cimb niaga': 'cimb',
  cimb: 'cimb',
  permata: 'permata',
  danamon: 'danamon',
  gopay: 'gopay',
  ovo: 'ovo'
};

function getIrisConfig() {
  const creatorKey = String(process.env.IRIS_CREATOR_KEY || '').trim();
  const approverKey = String(process.env.IRIS_APPROVER_KEY || '').trim();
  const isProd = process.env.IRIS_IS_PRODUCTION === 'true'
    || (process.env.IRIS_IS_PRODUCTION === undefined && process.env.MIDTRANS_IS_PRODUCTION === 'true');
  const baseUrl = isProd
    ? 'https://app.midtrans.com/iris/api/v1'
    : 'https://app.sandbox.midtrans.com/iris/api/v1';
  return { creatorKey, approverKey, isProd, baseUrl };
}

function mapProviderToIrisBank(provider) {
  const key = String(provider || '').trim().toLowerCase();
  return IRIS_BANK_CODES[key] || null;
}

function resolveSellerIrisRecipient(hydratedOrder) {
  const payouts = Array.isArray(hydratedOrder?.seller_payouts) ? hydratedOrder.seller_payouts : [];
  for (const sp of payouts) {
    const accounts = Array.isArray(sp.accounts) && sp.accounts.length ? sp.accounts : [sp];
    const candidates = accounts
      .map((acc) => ({
        acc,
        irisBank: mapProviderToIrisBank(acc?.provider_pencairan),
        cleanAcct: String(acc?.nomor_rekening || '').replace(/[^0-9]/g, '')
      }))
      .filter((c) => Boolean(c.irisBank) && c.cleanAcct.length >= 6);

    if (!candidates.length) continue;

    candidates.sort((a, b) => {
      const score = (item) =>
        (item.acc.metode_pencairan === 'Bank' ? 4 : 0) +
        (Number(item.acc.is_utama) === 1 ? 2 : 0);
      return score(b) - score(a);
    });

    const best = candidates[0];
    return {
      id_pengguna: sp.id_pengguna,
      nama_toko: sp.nama_toko || 'Penjual ReUse',
      name: String(best.acc.atas_nama || sp.nama_toko || 'Penjual ReUse').trim().slice(0, 100),
      account: best.cleanAcct,
      bank: best.irisBank,
      provider: best.acc.provider_pencairan || best.irisBank.toUpperCase()
    };
  }
  return null;
}

async function applyIrisPayoutResult(order, { statusPencairan, referenceNo, irisStatus, irisError, note }) {
  await db.query(
    `UPDATE pesanan
     SET status_pencairan = ?,
         dicairkan_pada = ${statusPencairan === 'Sudah Dicairkan' ? 'COALESCE(dicairkan_pada, NOW())' : 'dicairkan_pada'},
         catatan_pencairan = COALESCE(?, catatan_pencairan),
         iris_reference_no = COALESCE(?, iris_reference_no),
         iris_status = ?,
         iris_error = ?
     WHERE id_pesanan = ?`,
    [statusPencairan, note || null, referenceNo || null, irisStatus || null, irisError || null, order.id_pesanan]
  );
}

async function executeIrisDisbursementForOrder(orderId) {
  await ensureOrderPaymentColumns();
  const [rows] = await db.query(
    `SELECT o.*, u.nama AS user_name, u.email AS user_email
     FROM pesanan o
     LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna
     WHERE o.id_pesanan = ? OR o.kode_pesanan = ?
     LIMIT 1`,
    [orderId, orderId]
  );
  if (!rows.length) {
    return { ok: false, error: 'Pesanan tidak ditemukan.' };
  }
  const [order] = await hydrateOrders(rows);

  if (order.status_pencairan === 'Sudah Dicairkan') {
    return {
      ok: true,
      already_disbursed: true,
      reference_no: order.iris_reference_no || null,
      iris_status: order.iris_status || 'completed',
      status_pencairan: 'Sudah Dicairkan',
      order
    };
  }
  if (!['Selesai', 'Pesanan Selesai'].includes(order.status_pesanan)) {
    return { ok: false, error: 'Pesanan belum berstatus Selesai (diterima pembeli).' };
  }
  if (order.status_pembayaran !== 'Tervalidasi' || isCodPaymentMethod(order.metode_pembayaran)) {
    return { ok: false, error: 'Pesanan belum memiliki pembayaran tervalidasi untuk pencairan otomatis.' };
  }

  const recipient = resolveSellerIrisRecipient(order);
  const amount = Math.max(1000, Math.round(Number(order.dana_bersih_seller || 0)));
  if (!recipient) {
    const errMsg = 'Penjual belum memiliki rekening Bank (BCA/BRI/BNI/Mandiri/dll) atau GoPay/OVO yang didukung Midtrans Iris.';
    await applyIrisPayoutResult(order, {
      statusPencairan: 'Siap Dicairkan',
      referenceNo: null,
      irisStatus: 'failed',
      irisError: errMsg,
      note: null
    });
    return { ok: false, error: errMsg, status_pencairan: 'Siap Dicairkan' };
  }

  const { creatorKey, approverKey, isProd, baseUrl } = getIrisConfig();

  // Simulation fallback in non-production when IRIS_CREATOR_KEY is not configured yet
  if (!creatorKey) {
    if (isProd) {
      const errMsg = 'IRIS_CREATOR_KEY belum diatur di file .env untuk mode Production.';
      await applyIrisPayoutResult(order, {
        statusPencairan: 'Siap Dicairkan',
        referenceNo: null,
        irisStatus: 'failed',
        irisError: errMsg,
        note: null
      });
      return { ok: false, error: errMsg, status_pencairan: 'Siap Dicairkan' };
    }

    const simRef = `IRIS-SBX-${Date.now().toString().slice(-8)}`;
    const simNote = `Auto-Payout Simulasi Sandbox Iris ke ${recipient.provider} ${recipient.account} a.n. ${recipient.name}`;
    await applyIrisPayoutResult(order, {
      statusPencairan: 'Sudah Dicairkan',
      referenceNo: simRef,
      irisStatus: 'simulated',
      irisError: null,
      note: simNote
    });

    await createDbNotification(
      recipient.id_pengguna,
      `Dana ${order.kode_pesanan} Otomatis Cair via Midtrans Iris!`,
      `Hak pencairan Rp${amount.toLocaleString('id-ID')} otomatis ditransfer (Simulasi Sandbox Iris: ${simRef}) ke ${recipient.provider} ${recipient.account}.`,
      'wallet'
    );

    const [freshRows] = await db.query(
      'SELECT o.*, u.nama AS user_name, u.email AS user_email FROM pesanan o LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna WHERE o.id_pesanan = ?',
      [order.id_pesanan]
    );
    const [hydratedFresh] = await hydrateOrders(freshRows);
    return {
      ok: true,
      simulated: true,
      reference_no: simRef,
      iris_status: 'simulated',
      status_pencairan: 'Sudah Dicairkan',
      recipient,
      amount,
      order: hydratedFresh
    };
  }

  // Real Midtrans Iris API call: 1) Create Payout (Creator Key), 2) Approve Payout (Approver Key)
  const creatorAuth = Buffer.from(`${creatorKey}:`).toString('base64');
  let refNo = order.iris_reference_no || null;
  let irisStatus = order.iris_status || 'queued';

  try {
    if (!refNo || irisStatus === 'failed') {
      const createRes = await axios.post(
        `${baseUrl}/payouts`,
        {
          payouts: [
            {
              beneficiary_name: recipient.name,
              beneficiary_account: recipient.account,
              beneficiary_bank: recipient.bank,
              amount: String(amount),
              notes: `Pencairan ReUse Market ${order.kode_pesanan}`
            }
          ]
        },
        {
          timeout: 15000,
          headers: {
            Authorization: `Basic ${creatorAuth}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          }
        }
      );
      const payoutObj = Array.isArray(createRes.data?.payouts) ? createRes.data.payouts[0] : null;
      refNo = payoutObj?.reference_no || null;
      irisStatus = String(payoutObj?.status || 'queued').toLowerCase();
      if (!refNo) {
        throw new Error('Midtrans Iris tidak mengembalikan reference_no.');
      }
    }

    if (approverKey && irisStatus === 'queued') {
      const approverAuth = Buffer.from(`${approverKey}:`).toString('base64');
      const approveBody = { reference_nos: [refNo] };
      if (process.env.IRIS_APPROVER_OTP) {
        approveBody.otp = String(process.env.IRIS_APPROVER_OTP).trim();
      }
      await axios.post(`${baseUrl}/payouts/approve`, approveBody, {
        timeout: 15000,
        headers: {
          Authorization: `Basic ${approverAuth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        }
      });

      const checkRes = await axios.get(`${baseUrl}/payouts/${encodeURIComponent(refNo)}`, {
        timeout: 12000,
        headers: {
          Authorization: `Basic ${approverAuth}`,
          Accept: 'application/json'
        }
      });
      irisStatus = String(checkRes.data?.status || 'processed').toLowerCase();
    }

    const isDone = ['completed', 'processed'].includes(irisStatus);
    const nextPayoutStatus = isDone ? 'Sudah Dicairkan' : 'Diproses Iris';
    const okNote = `Auto-Payout Midtrans Iris (${refNo}) ke ${recipient.provider} ${recipient.account} a.n. ${recipient.name} [status: ${irisStatus}]`;

    await applyIrisPayoutResult(order, {
      statusPencairan: nextPayoutStatus,
      referenceNo: refNo,
      irisStatus,
      irisError: null,
      note: okNote
    });

    await createDbNotification(
      recipient.id_pengguna,
      isDone ? `Dana ${order.kode_pesanan} Otomatis Cair via Midtrans Iris!` : `Pencairan ${order.kode_pesanan} Sedang Diproses Iris`,
      `Transfer otomatis Rp${amount.toLocaleString('id-ID')} ke ${recipient.provider} ${recipient.account} (Ref Iris: ${refNo}, status: ${irisStatus}).`,
      'wallet'
    );

    const [freshRows] = await db.query(
      'SELECT o.*, u.nama AS user_name, u.email AS user_email FROM pesanan o LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna WHERE o.id_pesanan = ?',
      [order.id_pesanan]
    );
    const [hydratedFresh] = await hydrateOrders(freshRows);

    return {
      ok: true,
      simulated: false,
      reference_no: refNo,
      iris_status: irisStatus,
      status_pencairan: nextPayoutStatus,
      recipient,
      amount,
      order: hydratedFresh
    };
  } catch (err) {
    const errMsg = err.response?.data?.errors?.[0]
      || err.response?.data?.error_message
      || err.response?.data?.message
      || err.message
      || 'Gagal mengirim payout via Midtrans Iris.';
    await applyIrisPayoutResult(order, {
      statusPencairan: 'Siap Dicairkan',
      referenceNo: refNo,
      irisStatus: 'failed',
      irisError: String(errMsg).slice(0, 500),
      note: null
    });
    return {
      ok: false,
      reference_no: refNo,
      iris_status: 'failed',
      status_pencairan: 'Siap Dicairkan',
      error: String(errMsg)
    };
  }
}

// POST /orders/:id/iris-payout - Admin manually triggers or retries Midtrans Iris payout
app.post('/orders/:id/iris-payout', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const isAdminReq = req.headers['x-admin-panel'] === 'true';
  if (!isAdminReq) {
    return res.status(403).json({ status: 'error', message: 'Hanya Admin yang dapat memicu payout Midtrans Iris.' });
  }
  const result = await executeIrisDisbursementForOrder(req.params.id);
  if (!result.ok) {
    return res.status(400).json({ status: 'error', message: result.error, data: result });
  }
  res.json({
    status: 'success',
    message: result.simulated
      ? `Simulasi Auto-Payout Midtrans Iris berhasil (${result.reference_no}).`
      : `Payout Midtrans Iris diproses (${result.reference_no}, status: ${result.iris_status}).`,
    data: result.order,
    iris: result
  });
}));

// GET /payment/midtrans/iris/status/:reference_no - sync payout status from Midtrans Iris
app.get('/payment/midtrans/iris/status/:reference_no', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const refNo = String(req.params.reference_no || '').trim();
  const { creatorKey, approverKey, baseUrl } = getIrisConfig();
  const keyToUse = approverKey || creatorKey;
  if (!keyToUse) {
    return res.status(400).json({ status: 'error', message: 'IRIS_CREATOR_KEY / IRIS_APPROVER_KEY belum diatur di .env.' });
  }
  const auth = Buffer.from(`${keyToUse}:`).toString('base64');
  const checkRes = await axios.get(`${baseUrl}/payouts/${encodeURIComponent(refNo)}`, {
    timeout: 12000,
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' }
  });
  const st = String(checkRes.data?.status || '').toLowerCase();
  const [ordRows] = await db.query('SELECT * FROM pesanan WHERE iris_reference_no = ? LIMIT 1', [refNo]);
  if (ordRows.length) {
    const isDone = ['completed', 'processed'].includes(st);
    const nextPayoutStatus = isDone ? 'Sudah Dicairkan' : (st === 'failed' ? 'Siap Dicairkan' : 'Diproses Iris');
    await applyIrisPayoutResult(ordRows[0], {
      statusPencairan: nextPayoutStatus,
      referenceNo: refNo,
      irisStatus: st,
      irisError: st === 'failed' ? (checkRes.data?.error_message || 'Iris transfer gagal') : null,
      note: null
    });
  }
  res.json({ status: 'success', reference_no: refNo, iris_status: st, raw: checkRes.data });
}));

// POST /payment/midtrans/iris-webhook - receive Midtrans Iris async payout callback
app.post('/payment/midtrans/iris-webhook', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  const refNo = String(req.body.reference_no || '').trim();
  const st = String(req.body.status || '').toLowerCase();
  if (!refNo || !st) {
    return res.status(400).json({ status: 'error', message: 'reference_no dan status wajib diisi.' });
  }
  const [rows] = await db.query('SELECT * FROM pesanan WHERE iris_reference_no = ? LIMIT 1', [refNo]);
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Order dengan reference_no tersebut tidak ditemukan.' });
  }
  const order = rows[0];
  const isDone = ['completed', 'processed'].includes(st);
  const nextPayoutStatus = isDone ? 'Sudah Dicairkan' : (st === 'failed' ? 'Siap Dicairkan' : 'Diproses Iris');
  await applyIrisPayoutResult(order, {
    statusPencairan: nextPayoutStatus,
    referenceNo: refNo,
    irisStatus: st,
    irisError: st === 'failed' ? (req.body.error_message || 'Transfer Iris gagal') : null,
    note: null
  });
  res.json({ status: 'success', reference_no: refNo, iris_status: st, status_pencairan: nextPayoutStatus });
}));

// ==================== RAJAONGKIR V2 SHIPPING API (CACHED & QUOTA-GUARDED) ====================
app.get('/shipping/quota', asyncHandler(async (req, res) => {
  const quota = await getQuotaStatus();
  res.json({ status: 'success', data: quota });
}));

app.get('/shipping/destinations', asyncHandler(async (req, res) => {
  const search = String(req.query.search ?? req.query.q ?? '').trim();
  const limit = parseInt(req.query.limit, 10) || 8;
  if (search.length < 2) {
    return res.status(400).json({ status: 'error', message: 'Kata kunci wilayah minimal 2 karakter.' });
  }
  const result = await searchDomesticDestinations(search, limit);
  res.json({ status: 'success', ...result });
}));

app.get('/shipping/geocode', asyncHandler(async (req, res) => {
  const data = await reverseGeocodeCoordinates(req.query.lat, req.query.lon);
  res.json({ status: 'success', data });
}));

app.get('/shipping/geocode-search', asyncHandler(async (req, res) => {
  const q = String(req.query.q ?? req.query.search ?? '').trim();
  const limit = parseInt(req.query.limit, 10) || 6;
  const data = await searchMapLocations(q, limit);
  res.json({ status: 'success', data });
}));

app.post('/shipping/cost', asyncHandler(async (req, res) => {
  const originId = req.body.origin_id ?? null;
  const originCity = String(req.body.origin_city ?? '').trim();
  const destinationId = req.body.destination_id ?? null;
  const destinationCity = String(req.body.destination_city ?? '').trim();
  const weightGram = Math.max(100, parseInt(req.body.weight_gram ?? req.body.total_weight ?? 500, 10) || 500);

  if (!originId && !originCity) {
    return res.status(400).json({ status: 'error', message: 'origin_id atau origin_city wajib diisi.' });
  }
  if (!destinationId && !destinationCity) {
    return res.status(400).json({ status: 'error', message: 'destination_id atau destination_city wajib diisi.' });
  }

  const result = await calculateDomesticShippingCost({
    originId,
    originCity,
    destinationId,
    destinationCity,
    weightGram
  });
  res.json({ status: 'success', ...result });
}));

// ==================== SIMULASI PICK-UP KURIR & TRACKING BERTAHAP ====================
// POST /orders/:id/pickup - seller requests automated courier pick-up & auto-generates resi
app.post('/orders/:id/pickup', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  if (!isShippingSimulationEnabled()) {
    return res.status(400).json({
      status: 'error',
      message: 'Simulasi pick-up kurir dinonaktifkan (SHIPPING_SIMULATION=false). Gunakan input resi manual dari kurir.'
    });
  }

  const [rows] = await db.query('SELECT * FROM pesanan WHERE id_pesanan = ? OR kode_pesanan = ? LIMIT 1', [req.params.id, req.params.id]);
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const order = rows[0];
  if (['Dibatalkan', 'Selesai', 'Pesanan Selesai'].includes(order.status_pesanan)) {
    return res.status(400).json({ status: 'error', message: `Pesanan berstatus ${order.status_pesanan} tidak dapat di-pick-up.` });
  }

  const isCod = isCodPaymentMethod(order.metode_pembayaran);
  if (!isCod && order.status_pembayaran !== 'Tervalidasi') {
    return res.status(400).json({
      status: 'error',
      message: 'Pembayaran pembeli belum tervalidasi. Tunggu pembayaran lunas sebelum request pick-up.'
    });
  }

  const requestedCourier = String(req.body.kurir || order.kurir || '').trim();
  const courier = requestedCourier || (isCod ? 'Kurir Lokal ReUse' : 'JNE');
  const waybill = order.no_resi || buildCourierWaybillCode(courier);
  const { originCity, destinationCity } = await resolveOrderRouteCities(order);

  const tl = parseTrackingLogs(order.tracking_logs) || buildLogisticsTimeline({
    courier,
    waybill,
    originCity,
    destinationCity,
    initialStage: 0,
    simulation: true
  });

  await db.query(
    `UPDATE pesanan
     SET status_pesanan = 'Dalam Pengiriman',
         kurir = ?,
         no_resi = ?,
         tracking_logs = ?
     WHERE id_pesanan = ?`,
    [courier, waybill, JSON.stringify(tl), order.id_pesanan]
  );

  await createDbNotification(
    order.id_pengguna,
    `Pick-up Kurir ${order.kode_pesanan} Dijadwalkan`,
    `Penjual telah me-request pick-up ${courier}. No. Resi otomatis: ${waybill}. Pantau perjalanan paket di Lacak Detail.`,
    'truck'
  );

  const [updatedRows] = await db.query(
    'SELECT o.*, u.nama AS user_name, u.email AS user_email FROM pesanan o LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna WHERE o.id_pesanan = ?',
    [order.id_pesanan]
  );
  const [hydrated] = await hydrateOrders(updatedRows);

  res.json({
    status: 'success',
    message: `Pick-up kurir ${courier} berhasil! Resi otomatis: ${waybill}`,
    kurir: courier,
    no_resi: waybill,
    data: hydrated
  });
}));

// POST /orders/:id/simulate-delivery - advance courier tracking checkpoint (next step or mark arrived)
app.post('/orders/:id/simulate-delivery', asyncHandler(async (req, res) => {
  await ensureOrderPaymentColumns();
  if (!isShippingSimulationEnabled()) {
    return res.status(400).json({
      status: 'error',
      message: 'Simulasi tracking kurir dinonaktifkan (SHIPPING_SIMULATION=false).'
    });
  }

  const [rows] = await db.query('SELECT * FROM pesanan WHERE id_pesanan = ? OR kode_pesanan = ? LIMIT 1', [req.params.id, req.params.id]);
  if (!rows.length) {
    return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
  }
  const order = rows[0];
  if (order.status_pesanan !== 'Dalam Pengiriman') {
    return res.status(400).json({
      status: 'error',
      message: `Hanya pesanan berstatus "Dalam Pengiriman" yang dapat disimulasikan pergerakan kurirnya (status saat ini: ${order.status_pesanan}).`
    });
  }

  const action = String(req.body.action || 'next').toLowerCase() === 'deliver' ? 'deliver' : 'next';
  const updatedTl = await advanceOrderTrackingTimeline(order, action);

  const [updatedRows] = await db.query(
    'SELECT o.*, u.nama AS user_name, u.email AS user_email FROM pesanan o LEFT JOIN pengguna u ON u.id_pengguna = o.id_pengguna WHERE o.id_pesanan = ?',
    [order.id_pesanan]
  );
  const [hydrated] = await hydrateOrders(updatedRows);
  const currentStep = updatedTl.steps.find((s) => s.stage === updatedTl.current_stage) || updatedTl.steps[updatedTl.steps.length - 1];

  res.json({
    status: 'success',
    message: `Status kurir: ${currentStep?.title || 'Diperbarui'}${updatedTl.arrived ? ' (Paket sudah tiba!)' : ''}`,
    current_stage: updatedTl.current_stage,
    arrived: updatedTl.arrived,
    data: hydrated
  });
}));

attachErrorHandlers(app, 'order-service');

function startServer(port = PORT) {
  ensureShippingSchema().catch((err) => {
    console.error('⚠️ Gagal memastikan tabel cache ongkir RajaOngkir:', err.message);
  });
  ensureOrderPaymentColumns()
    .then(() => Promise.all([expireUnpaidOrders(), autoAdvanceSimulatedShipments(), autoCompleteArrivedOrders()]))
    .catch((err) => {
      console.error('⚠️ Gagal memastikan kolom pembayaran pesanan:', err.message);
    });
  const expireTimer = setInterval(() => {
    expireUnpaidOrders().catch(() => {});
    autoAdvanceSimulatedShipments().catch(() => {});
    autoCompleteArrivedOrders().catch(() => {});
  }, 15000);
  if (typeof expireTimer.unref === 'function') expireTimer.unref();

  return app.listen(port, () => {
    console.log(`🛒 order-service berjalan di http://127.0.0.1:${port} (db_reuse)`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
