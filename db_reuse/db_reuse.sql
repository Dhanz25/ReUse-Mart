-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Waktu pembuatan: 01 Des 2026 pada 02.12
-- Versi server: 10.4.32-MariaDB
-- Versi PHP: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `db_reuse`
--

-- --------------------------------------------------------

--
-- Struktur dari tabel `detail_pesanan`
--

CREATE TABLE `detail_pesanan` (
  `id_detail` int(11) NOT NULL,
  `id_pesanan` int(11) NOT NULL,
  `id_produk` int(11) NOT NULL,
  `nama_barang` varchar(150) NOT NULL,
  `harga` int(11) NOT NULL,
  `jumlah` int(11) DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Struktur dari tabel `favorit`
--

CREATE TABLE `favorit` (
  `id_favorit` int(11) NOT NULL,
  `id_pengguna` int(11) NOT NULL,
  `id_produk` int(11) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Struktur dari tabel `keranjang`
--

CREATE TABLE `keranjang` (
  `id_keranjang` int(11) NOT NULL,
  `id_pengguna` int(11) NOT NULL,
  `id_produk` int(11) NOT NULL,
  `jumlah` int(11) DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Struktur dari tabel `pengguna`
--

CREATE TABLE `pengguna` (
  `id_pengguna` int(11) NOT NULL,
  `nama` varchar(100) NOT NULL,
  `email` varchar(100) NOT NULL,
  `password` varchar(100) NOT NULL,
  `no_hp` varchar(20) DEFAULT NULL,
  `kota` varchar(50) DEFAULT 'Purwokerto',
  `alamat` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data untuk tabel `pengguna`
--

INSERT INTO `pengguna` (`id_pengguna`, `nama`, `email`, `password`, `no_hp`, `kota`, `alamat`) VALUES
(1, 'Juwita Septiani', 'juwita@email.com', '123456', '081234567890', 'Purwokerto', 'Jl. Jenderal Soedirman No. 45, Purwokerto'),
(2, 'Fadilah Nur Syifa', 'cipa@email.com', '123456', '085712345678', 'Bandung', 'Jl. Dago Asri No. 12, Bandung');

-- --------------------------------------------------------

--
-- Struktur dari tabel `notifikasi`
--

CREATE TABLE IF NOT EXISTS `notifikasi` (
  `id_notifikasi` int(11) NOT NULL AUTO_INCREMENT,
  `id_pengguna` int(11) NOT NULL,
  `judul` varchar(150) NOT NULL,
  `pesan` text NOT NULL,
  `ikon` varchar(40) DEFAULT 'bell',
  `dibaca` tinyint(1) DEFAULT 0,
  `tanggal_dibuat` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id_notifikasi`),
  KEY `idx_notif_user` (`id_pengguna`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Struktur dari tabel `pesanan`
--

CREATE TABLE `pesanan` (
  `id_pesanan` int(11) NOT NULL,
  `kode_pesanan` varchar(20) NOT NULL,
  `id_pengguna` int(11) NOT NULL,
  `nama_penerima` varchar(100) NOT NULL,
  `no_hp` varchar(20) NOT NULL,
  `alamat` text NOT NULL,
  `kota_pembeli` varchar(50) DEFAULT NULL,
  `opsi_pengiriman` varchar(100) NOT NULL,
  `metode_pembayaran` varchar(50) NOT NULL,
  `kode_voucher` varchar(30) DEFAULT '',
  `total_harga` int(11) NOT NULL,
  `approval_code` varchar(40) DEFAULT NULL,
  `qris_expires_at` datetime DEFAULT NULL,
  `midtrans_url` varchar(500) DEFAULT NULL,
  `status_pesanan` varchar(50) DEFAULT 'Menunggu diproses',
  `tanggal_pesan` datetime DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Struktur dari tabel `produk`
--

CREATE TABLE `produk` (
  `id_produk` int(11) NOT NULL,
  `id_pengguna` int(11) DEFAULT NULL,
  `nama_barang` varchar(150) NOT NULL,
  `kategori` varchar(50) NOT NULL,
  `harga` int(11) NOT NULL,
  `harga_asli` int(11) DEFAULT 0,
  `kondisi_persen` int(11) NOT NULL,
  `kota` varchar(50) NOT NULL,
  `nama_penjual` varchar(100) NOT NULL,
  `tipe_jual` varchar(20) DEFAULT 'mandiri',
  `terverifikasi` tinyint(1) DEFAULT 0,
  `terjual` tinyint(1) DEFAULT 0,
  `hemat_co2` int(11) DEFAULT 6,
  `gambar` varchar(255) NOT NULL,
  `deskripsi` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data untuk tabel `produk`
--

INSERT INTO `produk` (`id_produk`, `id_pengguna`, `nama_barang`, `kategori`, `harga`, `harga_asli`, `kondisi_persen`, `kota`, `nama_penjual`, `tipe_jual`, `terverifikasi`, `terjual`, `hemat_co2`, `gambar`, `deskripsi`) VALUES
(1, 1, 'Kursi Santai Kayu Oak Skandinavia + Bantal Linen Krem', 'Furnitur', 685000, 1450000, 96, 'Purwokerto', 'RuangTeduh Preloved', 'titip_jual', 1, 0, 18, 'assets/prod_kursi.jpg', 'Kursi kayu solid gaya Skandinavia pemakaian 5 bulan. Busa masih sangat empuk, sarung linen bisa dilepas dan dicuci.'),
(2, 2, 'Jaket Denim Vintage Indigo Wash Size L — Tebal & Awet', 'Fashion', 165000, 420000, 92, 'Bandung', 'ThriftBumi Official', 'titip_jual', 1, 0, 7, 'assets/prod_jaket.jpg', 'Jaket denim vintage warna indigo natural. Semua kancing lengkap, sudah dilaundry wangi dan siap pakai.'),
(3, 1, 'Paket Laptop Ultrabook Silver RAM 8GB SSD 256GB + Headphone', 'Elektronik', 4250000, 7800000, 95, 'Yogyakarta', 'TechSecond Jogja', 'titip_jual', 1, 0, 42, 'assets/prod_laptop.jpg', 'Laptop tipis cocok untuk kuliah dan kerja remote. Baterai awet 6 jam, layar jernih, bonus headphone wireless + charger ori.'),
(4, 1, 'Lampu Meja Keramik Sage Green Kap Linen Hangat Minimalis', 'Dekorasi', 145000, 310000, 97, 'Purwokerto', 'Estetika Rumah Bekas', 'titip_jual', 1, 0, 5, 'assets/prod_lampu.jpg', 'Lampu tidur keramik warna hijau sage kalem. Kabel dan sakelar normal 100%, termasuk bohlam LED warm white.'),
(5, 2, 'Kamera Analog 35mm Klasik Silver Lensa 50mm + Strap Kulit', 'Kamera', 1180000, 2100000, 89, 'Jakarta', 'LensaLama Collective', 'titip_jual', 1, 0, 9, 'assets/prod_kamera.jpg', 'Kamera film mekanik klasik terawat. Shutter lancar, lensa bebas jamur, bonus strap kulit cokelat vintage.'),
(6, 1, 'Bundling 5 Buku Novel Klasik Hardcover + Totebag Kanvas', 'Buku', 120000, 295000, 88, 'Semarang', 'Pustaka Ulang', 'titip_jual', 1, 0, 4, 'assets/prod_buku.jpg', 'Paket 5 buku koleksi pribadi halaman lengkap tanpa coretan. Bonus totebag kanvas tebal ramah lingkungan.'),
(7, 2, 'Sepatu Sneakers Retro Putih Hijau Botol Size 42 — Mulus', 'Sepatu', 275000, 690000, 94, 'Surabaya', 'KicksReborn ID', 'mandiri', 0, 0, 8, 'assets/prod_sepatu.jpg', 'Sneakers kulit sintetis kombinasi suede, baru dipakai 4 kali. Outsole tebal dan bersih.'),
(8, 1, 'Sepeda Lipat 20 Inch Warna Toska Metalik 7-Speed + Boncengan', 'Sepeda', 1550000, 3100000, 91, 'Purwokerto', 'GowesHijau Store', 'titip_jual', 1, 0, 35, 'assets/prod_sepeda.jpg', 'Sepeda lipat ringan warna toska favorit. Rem pakem, operan gigi halus, ban masih tebal.');

--
-- Indexes for dumped tables
--

--
-- Indeks untuk tabel `detail_pesanan`
--
ALTER TABLE `detail_pesanan`
  ADD PRIMARY KEY (`id_detail`),
  ADD KEY `id_pesanan` (`id_pesanan`),
  ADD KEY `id_produk` (`id_produk`);

--
-- Indeks untuk tabel `favorit`
--
ALTER TABLE `favorit`
  ADD PRIMARY KEY (`id_favorit`),
  ADD KEY `id_pengguna` (`id_pengguna`),
  ADD KEY `id_produk` (`id_produk`);

--
-- Indeks untuk tabel `keranjang`
--
ALTER TABLE `keranjang`
  ADD PRIMARY KEY (`id_keranjang`),
  ADD KEY `id_pengguna` (`id_pengguna`),
  ADD KEY `id_produk` (`id_produk`);

--
-- Indeks untuk tabel `pengguna`
--
ALTER TABLE `pengguna`
  ADD PRIMARY KEY (`id_pengguna`),
  ADD UNIQUE KEY `email` (`email`);

--
-- Indeks untuk tabel `pesanan`
--
ALTER TABLE `pesanan`
  ADD PRIMARY KEY (`id_pesanan`),
  ADD KEY `id_pengguna` (`id_pengguna`);

--
-- Indeks untuk tabel `produk`
--
ALTER TABLE `produk`
  ADD PRIMARY KEY (`id_produk`),
  ADD KEY `id_pengguna` (`id_pengguna`);

--
-- AUTO_INCREMENT untuk tabel yang dibuang
--

--
-- AUTO_INCREMENT untuk tabel `detail_pesanan`
--
ALTER TABLE `detail_pesanan`
  MODIFY `id_detail` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT untuk tabel `favorit`
--
ALTER TABLE `favorit`
  MODIFY `id_favorit` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT untuk tabel `keranjang`
--
ALTER TABLE `keranjang`
  MODIFY `id_keranjang` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT untuk tabel `pengguna`
--
ALTER TABLE `pengguna`
  MODIFY `id_pengguna` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT untuk tabel `pesanan`
--
ALTER TABLE `pesanan`
  MODIFY `id_pesanan` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT untuk tabel `produk`
--
ALTER TABLE `produk`
  MODIFY `id_produk` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=9;

--
-- Ketidakleluasaan untuk tabel pelimpahan (Dumped Tables)
--

--
-- Ketidakleluasaan untuk tabel `detail_pesanan`
--
ALTER TABLE `detail_pesanan`
  ADD CONSTRAINT `detail_pesanan_ibfk_1` FOREIGN KEY (`id_pesanan`) REFERENCES `pesanan` (`id_pesanan`) ON DELETE CASCADE,
  ADD CONSTRAINT `detail_pesanan_ibfk_2` FOREIGN KEY (`id_produk`) REFERENCES `produk` (`id_produk`) ON DELETE CASCADE;

--
-- Ketidakleluasaan untuk tabel `favorit`
--
ALTER TABLE `favorit`
  ADD CONSTRAINT `favorit_ibfk_1` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE CASCADE,
  ADD CONSTRAINT `favorit_ibfk_2` FOREIGN KEY (`id_produk`) REFERENCES `produk` (`id_produk`) ON DELETE CASCADE;

--
-- Ketidakleluasaan untuk tabel `keranjang`
--
ALTER TABLE `keranjang`
  ADD CONSTRAINT `keranjang_ibfk_1` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE CASCADE,
  ADD CONSTRAINT `keranjang_ibfk_2` FOREIGN KEY (`id_produk`) REFERENCES `produk` (`id_produk`) ON DELETE CASCADE;

--
-- Ketidakleluasaan untuk tabel `pesanan`
--
ALTER TABLE `pesanan`
  ADD CONSTRAINT `pesanan_ibfk_1` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE CASCADE;

--
-- Ketidakleluasaan untuk tabel `produk`
--
ALTER TABLE `produk`
  ADD CONSTRAINT `produk_ibfk_1` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE SET NULL;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
