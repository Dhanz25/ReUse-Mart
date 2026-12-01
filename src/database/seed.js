// src/database/seed.js – Seed sample data for development
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db     = require('./db');

async function seed() {
    console.log('🌱 Menyisipkan data sample...');

    const hashPass = await bcrypt.hash('password123', 10);
    const adminHash = await bcrypt.hash('admin123', 10);

    // --- Admin ---
    await db.query(`
        INSERT IGNORE INTO admin (nama, email, password) VALUES
        ('Super Admin', 'admin@reusemarket.id', ?)
    `, [adminHash]);

    // --- Penjual ---
    await db.query(`
        INSERT IGNORE INTO akun_penjual (nama_toko, nama_pemilik, email, password, no_hp, alamat_toko, status, rating) VALUES
        ('Toko Bekas Berkah',       'Budi Santoso',  'budi@gmail.com',   ?, '08123456789', 'Jl. Anggrek No.5, Jakarta Selatan', 'Aktif',   4.8),
        ('Preloved Murah Meriah',   'Siti Rahayu',   'siti@gmail.com',   ?, '08234567890', 'Jl. Melati No.10, Bandung',         'Aktif',   4.5),
        ('Second Hand Jakarta',     'Ahmad Fauzi',   'fauzi@yahoo.com',  ?, '08345678901', 'Jl. Mawar No.7, Jakarta Timur',     'Aktif',   4.2),
        ('Toko Vintage Nusantara',  'Dewi Lestari',  'dewi@gmail.com',   ?, '08456789012', 'Jl. Kenanga No.3, Surabaya',        'Pending', 4.9),
        ('Gadget Bekas Murah',      'Eko Prasetyo',  'eko@gmail.com',    ?, '08567890123', 'Jl. Dahlia No.15, Depok',           'Banned',  3.2)
    `, [hashPass, hashPass, hashPass, hashPass, hashPass]);

    // --- Pengguna ---
    await db.query(`
        INSERT IGNORE INTO akun_pengguna (nama, username, email, password, no_hp, alamat, status) VALUES
        ('Budi Santoso',    'budis',   'budi.user@gmail.com',  ?, '08123456789', 'Jl. Merdeka No.12, Jakarta Pusat', 'Aktif'),
        ('Siti Rahayu',     'sitirah', 'siti.user@gmail.com',  ?, '08234567890', 'Jl. Sudirman No.3, Bandung',       'Aktif'),
        ('Ahmad Fauzi',     'fauzi99', 'fauzi.user@yahoo.com', ?, '08345678901', 'Jl. Gatot Subroto No.8, Jakarta',  'Aktif'),
        ('Dewi Lestari',    'dewiL',   'dewi.user@gmail.com',  ?, '08456789012', 'Jl. Pemuda No.5, Surabaya',        'Nonaktif'),
        ('Kartika Sari',    'kartikS', 'kartika@gmail.com',    ?, '08123450987', 'Jl. Diponegoro No.22, Semarang',   'Aktif'),
        ('Irfan Maulana',   'irfanM',  'irfan@gmail.com',      ?, '08901234567', 'Jl. Ahmad Yani No.17, Bekasi',     'Aktif')
    `, [hashPass, hashPass, hashPass, hashPass, hashPass, hashPass]);

    // --- Barang ---
    await db.query(`
        INSERT IGNORE INTO barang (id_penjual, nama_barang, kategori, harga, stok, deskripsi, kondisi, foto_barang, status) VALUES
        (1, 'Laptop Bekas Lenovo ThinkPad i5',      'Elektronik', 3500000, 2, 'Laptop second kondisi bagus, sudah di-reinstall Windows 11.',                           'Sangat Baik', 'laptop_thinkpad.jpg', 'Aktif'),
        (1, 'Meja Belajar Kayu Jati Minimalis',     'Mebel',       250000, 1, 'Meja belajar kayu solid, ukuran 120x60 cm, sedikit bekas goresan di sisi.',             'Baik',        'meja_jati.jpg',       'Aktif'),
        (2, 'Jaket Denim Vintage Size L',           'Pakaian',     120000, 3, 'Jaket denim second import, size L, kondisi layak pakai.',                               'Baik',        'jaket_denim.jpg',     'Aktif'),
        (2, 'Kamera Mirrorless Bekas Mungil',       'Elektronik', 2800000, 1, 'Kamera mirrorless 20MP, sudah include lensa kit 18-55mm.',                              'Sangat Baik', 'kamera.jpg',          'Aktif'),
        (1, 'Buku Pemrograman Python Lanjutan',     'Buku',         65000, 5, 'Buku tebal 450 halaman, kondisi mulus tidak ada coretan.',                              'Sangat Baik', 'buku_python.jpg',     'Aktif'),
        (3, 'Sepeda Gunung Bekas 26 Inci',          'Kendaraan',   850000, 0, 'Sepeda MTB 21 speed, ban baru, rem masih bagus.',                                       'Baik',        'sepeda_mtb.jpg',      'Habis'),
        (4, 'Kursi Gaming Bekas Nyaman',            'Mebel',       750000, 2, 'Kursi gaming ergonomis dengan sandaran punggung tinggi.',                               'Baik',        'kursi_gaming.jpg',    'Aktif'),
        (5, 'HP Samsung Galaxy A52 Bekas',          'Elektronik', 1800000, 0, 'HP Samsung A52 6/128GB, layar normal, baterai masih 88%.',                              'Baik',        'samsung_a52.jpg',     'Nonaktif'),
        (2, 'Baju Batik Motif Parang',              'Pakaian',      95000, 4, 'Baju batik tulis motif parang, size M, kondisi sangat baik.',                           'Sangat Baik', 'batik_parang.jpg',    'Aktif'),
        (1, 'Novel Harry Potter Lengkap 7 Volume',  'Buku',        200000, 1, 'Set lengkap Harry Potter edisi Indonesia, kondisi baik tanpa sobekan.',                 'Baik',        'hp_books.jpg',        'Aktif')
    `);

    // --- Pesanan ---
    await db.query(`
        INSERT IGNORE INTO pesanan (id_pengguna, id_barang, jumlah, total_harga, alamat_kirim, jarak_km, ongkir, status) VALUES
        (3, 1, 1, 3500000, 'Jl. Gatot Subroto No.8, Jakarta',  5.0, 6000,  'Selesai'),
        (1, 5, 2,  130000, 'Jl. Merdeka No.12, Jakarta Pusat', 2.0, 0,     'Selesai'),
        (2, 3, 1,  120000, 'Jl. Sudirman No.3, Bandung',       4.0, 3000,  'Dalam Pengiriman'),
        (5, 4, 1, 2800000, 'Jl. Diponegoro No.22, Semarang',   8.0, 15000, 'Diproses'),
        (1, 2, 1,  250000, 'Jl. Merdeka No.12, Jakarta Pusat', 3.0, 0,     'Dalam Pengiriman'),
        (2, 7, 1,  750000, 'Jl. Sudirman No.3, Bandung',       6.0, 9000,  'Diproses'),
        (6, 8, 1, 1800000, 'Jl. Ahmad Yani No.17, Bekasi',     7.0, 12000, 'Dibatalkan'),
        (1,10, 1,  200000, 'Jl. Merdeka No.12, Jakarta Pusat', 2.5, 0,     'Diproses')
    `);

    console.log('✅ Data sample berhasil disisipkan!');
    process.exit(0);
}

seed().catch(err => {
    console.error('❌ Seeding gagal:', err.message);
    process.exit(1);
});
