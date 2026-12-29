const mysql = require('mysql2/promise');
require('dotenv').config();

async function setupDatabase() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || ''
  });

  try {
    const dbName = process.env.DB_NAME || 'db_reuse';

    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`
    );
    await connection.query(`USE \`${dbName}\``);

    // 1. Tabel pengguna
    await connection.query(`
      CREATE TABLE IF NOT EXISTS pengguna (
        id_pengguna INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        nama VARCHAR(100) NOT NULL,
        email VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(100) NOT NULL,
        no_hp VARCHAR(20) DEFAULT NULL,
        kota VARCHAR(50) DEFAULT 'Purwokerto',
        alamat TEXT DEFAULT NULL,
        latitude DECIMAL(10,7) DEFAULT NULL,
        longitude DECIMAL(10,7) DEFAULT NULL,
        lokasi_peta VARCHAR(255) DEFAULT NULL,
        destination_id INT(11) DEFAULT NULL,
        destination_label VARCHAR(180) DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    const [userCols] = await connection.query('SHOW COLUMNS FROM pengguna');
    const userColSet = new Set(userCols.map((c) => c.Field));
    if (!userColSet.has('latitude')) {
      await connection.query('ALTER TABLE pengguna ADD COLUMN latitude DECIMAL(10,7) DEFAULT NULL AFTER alamat');
    }
    if (!userColSet.has('longitude')) {
      await connection.query('ALTER TABLE pengguna ADD COLUMN longitude DECIMAL(10,7) DEFAULT NULL AFTER latitude');
    }
    if (!userColSet.has('lokasi_peta')) {
      await connection.query('ALTER TABLE pengguna ADD COLUMN lokasi_peta VARCHAR(255) DEFAULT NULL AFTER longitude');
    }
    if (!userColSet.has('destination_id')) {
      await connection.query('ALTER TABLE pengguna ADD COLUMN destination_id INT(11) DEFAULT NULL AFTER lokasi_peta');
    }
    if (!userColSet.has('destination_label')) {
      await connection.query('ALTER TABLE pengguna ADD COLUMN destination_label VARCHAR(180) DEFAULT NULL AFTER destination_id');
    }

    // 2. Tabel produk (relasi ke pengguna)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS produk (
        id_produk INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_pengguna INT(11) DEFAULT NULL,
        nama_barang VARCHAR(150) NOT NULL,
        kategori VARCHAR(50) NOT NULL,
        harga INT(11) NOT NULL,
        harga_asli INT(11) DEFAULT 0,
        kondisi_persen INT(11) NOT NULL,
        kota VARCHAR(50) NOT NULL,
        nama_penjual VARCHAR(100) NOT NULL,
        tipe_jual VARCHAR(20) DEFAULT 'mandiri',
        terverifikasi TINYINT(1) DEFAULT 0,
        terjual TINYINT(1) DEFAULT 0,
        hemat_co2 INT(11) DEFAULT 6,
        berat_gram INT(11) NOT NULL DEFAULT 500,
        gambar VARCHAR(255) NOT NULL,
        deskripsi TEXT DEFAULT NULL,
        KEY id_pengguna (id_pengguna),
        CONSTRAINT produk_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    const [produkCols] = await connection.query('SHOW COLUMNS FROM produk');
    const prodColSet = new Set(produkCols.map((c) => c.Field));
    if (!prodColSet.has('berat_gram')) {
      await connection.query('ALTER TABLE produk ADD COLUMN berat_gram INT(11) NOT NULL DEFAULT 500 AFTER hemat_co2');
    }

    // 3. Tabel pesanan (relasi ke pengguna)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS pesanan (
        id_pesanan INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        kode_pesanan VARCHAR(20) NOT NULL,
        id_pengguna INT(11) NOT NULL,
        nama_penerima VARCHAR(100) NOT NULL,
        no_hp VARCHAR(20) NOT NULL,
        alamat TEXT NOT NULL,
        opsi_pengiriman VARCHAR(100) NOT NULL,
        kurir VARCHAR(60) DEFAULT NULL,
        no_resi VARCHAR(100) DEFAULT NULL,
        tracking_logs LONGTEXT DEFAULT NULL,
        auto_confirm_at DATETIME DEFAULT NULL,
        metode_pembayaran VARCHAR(50) NOT NULL,
        kode_voucher VARCHAR(30) DEFAULT '',
        total_harga INT(11) NOT NULL,
        subtotal_barang INT(11) DEFAULT 0,
        ongkos_kirim INT(11) DEFAULT 0,
        biaya_layanan INT(11) DEFAULT 0,
        komisi_persen DECIMAL(5,2) DEFAULT 0,
        komisi_platform INT(11) DEFAULT 0,
        dana_bersih_seller INT(11) DEFAULT 0,
        status_pencairan VARCHAR(40) DEFAULT 'Menunggu Selesai',
        dicairkan_pada DATETIME DEFAULT NULL,
        catatan_pencairan TEXT DEFAULT NULL,
        iris_reference_no VARCHAR(80) DEFAULT NULL,
        iris_status VARCHAR(40) DEFAULT NULL,
        iris_error TEXT DEFAULT NULL,
        status_pesanan VARCHAR(50) DEFAULT 'Menunggu diproses',
        status_pembayaran VARCHAR(40) DEFAULT 'Belum Bayar',
        bukti_pembayaran VARCHAR(255) DEFAULT NULL,
        catatan_pembayaran TEXT DEFAULT NULL,
        divalidasi_pada DATETIME DEFAULT NULL,
        kota_pembeli VARCHAR(50) DEFAULT NULL,
        latitude DECIMAL(10,7) DEFAULT NULL,
        longitude DECIMAL(10,7) DEFAULT NULL,
        lokasi_peta VARCHAR(255) DEFAULT NULL,
        approval_code VARCHAR(40) DEFAULT NULL,
        qris_expires_at DATETIME DEFAULT NULL,
        midtrans_url VARCHAR(500) DEFAULT NULL,
        qris_url VARCHAR(500) DEFAULT NULL,
        qris_string TEXT DEFAULT NULL,
        tanggal_pesan DATETIME DEFAULT CURRENT_TIMESTAMP(),
        KEY id_pengguna (id_pengguna),
        CONSTRAINT pesanan_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    const [pesananCols] = await connection.query('SHOW COLUMNS FROM pesanan');
    const colSet = new Set(pesananCols.map((c) => c.Field));
    if (!colSet.has('status_pembayaran')) {
      await connection.query("ALTER TABLE pesanan ADD COLUMN status_pembayaran VARCHAR(40) DEFAULT 'Belum Bayar' AFTER status_pesanan");
    }
    if (!colSet.has('bukti_pembayaran')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN bukti_pembayaran VARCHAR(255) DEFAULT NULL AFTER status_pembayaran');
    }
    if (!colSet.has('catatan_pembayaran')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN catatan_pembayaran TEXT DEFAULT NULL AFTER bukti_pembayaran');
    }
    if (!colSet.has('divalidasi_pada')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN divalidasi_pada DATETIME DEFAULT NULL AFTER catatan_pembayaran');
    }
    if (!colSet.has('kota_pembeli')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN kota_pembeli VARCHAR(50) DEFAULT NULL AFTER alamat');
    }
    if (!colSet.has('latitude')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN latitude DECIMAL(10,7) DEFAULT NULL AFTER kota_pembeli');
    }
    if (!colSet.has('longitude')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN longitude DECIMAL(10,7) DEFAULT NULL AFTER latitude');
    }
    if (!colSet.has('lokasi_peta')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN lokasi_peta VARCHAR(255) DEFAULT NULL AFTER longitude');
    }
    if (!colSet.has('approval_code')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN approval_code VARCHAR(40) DEFAULT NULL AFTER kota_pembeli');
    }
    if (!colSet.has('qris_expires_at')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN qris_expires_at DATETIME DEFAULT NULL AFTER approval_code');
    }
    if (!colSet.has('midtrans_url')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN midtrans_url VARCHAR(500) DEFAULT NULL AFTER qris_expires_at');
    }
    if (!colSet.has('qris_url')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN qris_url VARCHAR(500) DEFAULT NULL AFTER midtrans_url');
    }
    if (!colSet.has('qris_string')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN qris_string TEXT DEFAULT NULL AFTER qris_url');
    }
    if (!colSet.has('kurir')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN kurir VARCHAR(60) DEFAULT NULL AFTER opsi_pengiriman');
    }
    if (!colSet.has('no_resi')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN no_resi VARCHAR(100) DEFAULT NULL AFTER kurir');
    }
    if (!colSet.has('tracking_logs')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN tracking_logs LONGTEXT DEFAULT NULL AFTER no_resi');
    }
    if (!colSet.has('auto_confirm_at')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN auto_confirm_at DATETIME DEFAULT NULL AFTER tracking_logs');
    }
    if (!colSet.has('subtotal_barang')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN subtotal_barang INT(11) DEFAULT 0 AFTER total_harga');
    }
    if (!colSet.has('ongkos_kirim')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN ongkos_kirim INT(11) DEFAULT 0 AFTER subtotal_barang');
    }
    if (!colSet.has('biaya_layanan')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN biaya_layanan INT(11) DEFAULT 0 AFTER ongkos_kirim');
    }
    if (!colSet.has('komisi_persen')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN komisi_persen DECIMAL(5,2) DEFAULT 0 AFTER biaya_layanan');
    }
    if (!colSet.has('komisi_platform')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN komisi_platform INT(11) DEFAULT 0 AFTER komisi_persen');
    }
    if (!colSet.has('dana_bersih_seller')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN dana_bersih_seller INT(11) DEFAULT 0 AFTER komisi_platform');
    }
    if (!colSet.has('status_pencairan')) {
      await connection.query("ALTER TABLE pesanan ADD COLUMN status_pencairan VARCHAR(40) DEFAULT 'Menunggu Selesai' AFTER dana_bersih_seller");
    }
    if (!colSet.has('dicairkan_pada')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN dicairkan_pada DATETIME DEFAULT NULL AFTER status_pencairan');
    }
    if (!colSet.has('catatan_pencairan')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN catatan_pencairan TEXT DEFAULT NULL AFTER dicairkan_pada');
    }
    if (!colSet.has('iris_reference_no')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN iris_reference_no VARCHAR(80) DEFAULT NULL AFTER catatan_pencairan');
    }
    if (!colSet.has('iris_status')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN iris_status VARCHAR(40) DEFAULT NULL AFTER iris_reference_no');
    }
    if (!colSet.has('iris_error')) {
      await connection.query('ALTER TABLE pesanan ADD COLUMN iris_error TEXT DEFAULT NULL AFTER iris_status');
    }

    // 4. Tabel detail_pesanan (relasi ke pesanan & produk)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS detail_pesanan (
        id_detail INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_pesanan INT(11) NOT NULL,
        id_produk INT(11) NOT NULL,
        nama_barang VARCHAR(150) NOT NULL,
        harga INT(11) NOT NULL,
        jumlah INT(11) DEFAULT 1,
        KEY id_pesanan (id_pesanan),
        KEY id_produk (id_produk),
        CONSTRAINT detail_pesanan_ibfk_1
          FOREIGN KEY (id_pesanan) REFERENCES pesanan(id_pesanan)
          ON DELETE CASCADE,
        CONSTRAINT detail_pesanan_ibfk_2
          FOREIGN KEY (id_produk) REFERENCES produk(id_produk)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    // 5. Tabel favorit (relasi ke pengguna & produk)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS favorit (
        id_favorit INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_pengguna INT(11) NOT NULL,
        id_produk INT(11) NOT NULL,
        KEY id_pengguna (id_pengguna),
        KEY id_produk (id_produk),
        CONSTRAINT favorit_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE,
        CONSTRAINT favorit_ibfk_2
          FOREIGN KEY (id_produk) REFERENCES produk(id_produk)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    // 6. Tabel keranjang (relasi ke pengguna & produk)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS keranjang (
        id_keranjang INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_pengguna INT(11) NOT NULL,
        id_produk INT(11) NOT NULL,
        jumlah INT(11) DEFAULT 1,
        KEY id_pengguna (id_pengguna),
        KEY id_produk (id_produk),
        CONSTRAINT keranjang_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE,
        CONSTRAINT keranjang_ibfk_2
          FOREIGN KEY (id_produk) REFERENCES produk(id_produk)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    // 7. Tabel profil_penjual (data toko & rekening / e-wallet pencairan dana)
    await connection.query(`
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
        origin_destination_id INT(11) DEFAULT NULL,
        origin_label VARCHAR(180) DEFAULT NULL,
        dibuat_pada DATETIME DEFAULT CURRENT_TIMESTAMP(),
        diperbarui_pada DATETIME DEFAULT CURRENT_TIMESTAMP() ON UPDATE CURRENT_TIMESTAMP(),
        CONSTRAINT profil_penjual_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    const [sellerCols] = await connection.query('SHOW COLUMNS FROM profil_penjual');
    const sellerColSet = new Set(sellerCols.map((c) => c.Field));
    if (!sellerColSet.has('origin_destination_id')) {
      await connection.query('ALTER TABLE profil_penjual ADD COLUMN origin_destination_id INT(11) DEFAULT NULL AFTER deskripsi_toko');
    }
    if (!sellerColSet.has('origin_label')) {
      await connection.query('ALTER TABLE profil_penjual ADD COLUMN origin_label VARCHAR(180) DEFAULT NULL AFTER origin_destination_id');
    }

    // 8. Tabel rekening_penjual (multi akun Bank & E-Wallet per penjual)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS rekening_penjual (
        id_rekening INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_pengguna INT(11) NOT NULL,
        metode_pencairan ENUM('Bank', 'E-Wallet') NOT NULL DEFAULT 'Bank',
        provider_pencairan VARCHAR(50) NOT NULL,
        nomor_rekening VARCHAR(50) NOT NULL,
        atas_nama VARCHAR(100) NOT NULL,
        is_utama TINYINT(1) DEFAULT 0,
        dibuat_pada DATETIME DEFAULT CURRENT_TIMESTAMP(),
        KEY id_pengguna (id_pengguna),
        CONSTRAINT rekening_penjual_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    // Backfill rekening utama dari profil_penjual jika belum tercatat di rekening_penjual
    await connection.query(`
      INSERT INTO rekening_penjual (id_pengguna, metode_pencairan, provider_pencairan, nomor_rekening, atas_nama, is_utama)
      SELECT pp.id_pengguna, pp.metode_pencairan, pp.provider_pencairan, pp.nomor_rekening, pp.atas_nama, 1
      FROM profil_penjual pp
      LEFT JOIN rekening_penjual rp ON rp.id_pengguna = pp.id_pengguna
      WHERE rp.id_rekening IS NULL
        AND pp.nomor_rekening IS NOT NULL
        AND TRIM(pp.nomor_rekening) <> ''
    `);

    // 9. Tabel notifikasi (sinkronisasi lonceng notifikasi per pengguna)
    await connection.query(`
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

    // 10. Tabel tanya_jawab (diskusi Q&A publik produk antara pembeli dan penjual)
    await connection.query(`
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
    `);

    // 11. Tabel cache & pelacak kuota harian RajaOngkir (hemat kuota 100 hit/hari)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS shipping_destination_cache (
        query_key VARCHAR(120) NOT NULL PRIMARY KEY,
        results_json MEDIUMTEXT NOT NULL,
        updated_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS shipping_cost_cache (
        cache_key VARCHAR(160) NOT NULL PRIMARY KEY,
        services_json MEDIUMTEXT NOT NULL,
        updated_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS shipping_api_quota (
        usage_date DATE NOT NULL PRIMARY KEY,
        hit_count INT(11) NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    console.log(`✅ Database ${dbName} beserta tabel (pengguna, produk, pesanan, detail_pesanan, favorit, keranjang, profil_penjual, rekening_penjual, notifikasi, tanya_jawab, shipping_cache) siap digunakan!`);
  } catch (error) {
    console.error('❌ Terjadi kesalahan:', error.message);
  } finally {
    await connection.end();
  }
}

setupDatabase();
