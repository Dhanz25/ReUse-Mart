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
        alamat TEXT DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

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
        gambar VARCHAR(255) NOT NULL,
        deskripsi TEXT DEFAULT NULL,
        KEY id_pengguna (id_pengguna),
        CONSTRAINT produk_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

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
        metode_pembayaran VARCHAR(50) NOT NULL,
        kode_voucher VARCHAR(30) DEFAULT '',
        total_harga INT(11) NOT NULL,
        status_pesanan VARCHAR(50) DEFAULT 'Menunggu diproses',
        tanggal_pesan DATETIME DEFAULT CURRENT_TIMESTAMP(),
        KEY id_pengguna (id_pengguna),
        CONSTRAINT pesanan_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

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
        dibuat_pada DATETIME DEFAULT CURRENT_TIMESTAMP(),
        diperbarui_pada DATETIME DEFAULT CURRENT_TIMESTAMP() ON UPDATE CURRENT_TIMESTAMP(),
        CONSTRAINT profil_penjual_ibfk_1
          FOREIGN KEY (id_pengguna) REFERENCES pengguna(id_pengguna)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    console.log(`✅ Database ${dbName} beserta tabel (pengguna, produk, pesanan, detail_pesanan, favorit, keranjang, profil_penjual) siap digunakan!`);
  } catch (error) {
    console.error('❌ Terjadi kesalahan:', error.message);
  } finally {
    await connection.end();
  }
}

setupDatabase();
