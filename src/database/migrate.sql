-- ============================================================
-- migrate.sql – ReUse Market Database Schema
-- Database: db_barang_bekas
-- ============================================================

CREATE DATABASE IF NOT EXISTS db_barang_bekas
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE db_barang_bekas;

-- ------------------------------------------------------------
-- 1. Tabel: akun_pengguna (regular buyers)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS akun_pengguna (
    id_pengguna  INT AUTO_INCREMENT PRIMARY KEY,
    nama         VARCHAR(100)        NOT NULL,
    username     VARCHAR(50)         NOT NULL UNIQUE,
    email        VARCHAR(150)        NOT NULL UNIQUE,
    password     VARCHAR(255)        NOT NULL,
    no_hp        VARCHAR(20),
    alamat       TEXT,
    foto_profil  VARCHAR(255)        DEFAULT 'default_user.png',
    status       ENUM('Aktif', 'Nonaktif', 'Diblokir') DEFAULT 'Aktif',
    created_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- 2. Tabel: akun_penjual (sellers / stores)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS akun_penjual (
    id_penjual   INT AUTO_INCREMENT PRIMARY KEY,
    nama_toko    VARCHAR(150)        NOT NULL,
    nama_pemilik VARCHAR(100)        NOT NULL,
    email        VARCHAR(150)        NOT NULL UNIQUE,
    password     VARCHAR(255)        NOT NULL,
    no_hp        VARCHAR(20),
    alamat_toko  TEXT,
    deskripsi    TEXT,
    foto_toko    VARCHAR(255)        DEFAULT 'default_store.png',
    status       ENUM('Aktif', 'Pending', 'Banned') DEFAULT 'Pending',
    rating       DECIMAL(3,1)        DEFAULT 0.0,
    created_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- 3. Tabel: barang (product items)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS barang (
    id_barang    INT AUTO_INCREMENT PRIMARY KEY,
    id_penjual   INT                 NOT NULL,
    nama_barang  VARCHAR(200)        NOT NULL,
    kategori     ENUM('Elektronik', 'Mebel', 'Pakaian', 'Buku', 'Kendaraan', 'Lainnya') NOT NULL,
    harga        DECIMAL(15,2)       NOT NULL,
    stok         INT                 NOT NULL DEFAULT 0,
    deskripsi    TEXT,
    kondisi      ENUM('Baik', 'Sangat Baik', 'Cukup') DEFAULT 'Baik',
    foto_barang  VARCHAR(255)        DEFAULT 'default_item.png',
    status       ENUM('Aktif', 'Nonaktif', 'Habis') DEFAULT 'Aktif',
    created_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_penjual) REFERENCES akun_penjual(id_penjual) ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 4. Tabel: pesanan (orders)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pesanan (
    id_pesanan   INT AUTO_INCREMENT PRIMARY KEY,
    id_pengguna  INT                 NOT NULL,
    id_barang    INT                 NOT NULL,
    jumlah       INT                 NOT NULL DEFAULT 1,
    total_harga  DECIMAL(15,2)       NOT NULL,
    alamat_kirim TEXT                NOT NULL,
    jarak_km     DECIMAL(5,2)        DEFAULT 0,
    ongkir       DECIMAL(10,2)       DEFAULT 0,
    status       ENUM('Diproses', 'Dalam Pengiriman', 'Selesai', 'Dibatalkan') DEFAULT 'Diproses',
    catatan      TEXT,
    created_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_pengguna) REFERENCES akun_pengguna(id_pengguna) ON DELETE CASCADE,
    FOREIGN KEY (id_barang)   REFERENCES barang(id_barang) ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 5. Tabel: ulasan (reviews)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ulasan (
    id_ulasan    INT AUTO_INCREMENT PRIMARY KEY,
    id_pesanan   INT                 NOT NULL,
    id_pengguna  INT                 NOT NULL,
    id_penjual   INT                 NOT NULL,
    rating       TINYINT             NOT NULL CHECK (rating BETWEEN 1 AND 5),
    komentar     TEXT,
    created_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_pesanan)  REFERENCES pesanan(id_pesanan)   ON DELETE CASCADE,
    FOREIGN KEY (id_pengguna) REFERENCES akun_pengguna(id_pengguna) ON DELETE CASCADE,
    FOREIGN KEY (id_penjual)  REFERENCES akun_penjual(id_penjual)   ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- 6. Tabel: admin (admin accounts)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin (
    id_admin     INT AUTO_INCREMENT PRIMARY KEY,
    nama         VARCHAR(100)        NOT NULL,
    email        VARCHAR(150)        NOT NULL UNIQUE,
    password     VARCHAR(255)        NOT NULL,
    created_at   TIMESTAMP           DEFAULT CURRENT_TIMESTAMP
);
