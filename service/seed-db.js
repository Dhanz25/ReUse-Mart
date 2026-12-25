const bcrypt = require('bcryptjs');
const db = require('./shared/db');

function formatMysqlDate(monthsAgo, dayOfMonth) {
  const d = new Date();
  d.setMonth(d.getMonth() - monthsAgo);
  d.setDate(Math.min(dayOfMonth, 28));
  d.setHours(10 + (dayOfMonth % 8), 15, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

async function seedDatabase({ closePool = true } = {}) {
  const [[{ userCount }]] = await db.query('SELECT COUNT(*) AS userCount FROM pengguna');
  const [[{ productCount }]] = await db.query('SELECT COUNT(*) AS productCount FROM produk');
  const [[{ orderCount }]] = await db.query('SELECT COUNT(*) AS orderCount FROM pesanan');

  if (userCount > 0 || productCount > 0 || orderCount > 0) {
    console.log('ℹ️  Database db_reuse sudah berisi data. Seeding dilewati agar data existing aman.');
    if (closePool) await db.end();
    return { seeded: false, userCount, productCount, orderCount };
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const defaultPassword = await bcrypt.hash('123456', 10);

    const seedUsers = [
      ['Juwita Septiani', 'juwita@email.com', defaultPassword, '081234567890', 'Purwokerto', 'Jl. Jenderal Soedirman No. 45, Purwokerto'],
      ['Fadilah Nur Syifa', 'cipa@email.com', defaultPassword, '085712345678', 'Bandung', 'Jl. Dago Asri No. 12, Bandung']
    ];

    const userIds = [];
    for (const u of seedUsers) {
      const [res] = await conn.query(
        'INSERT INTO pengguna (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
        u
      );
      userIds.push(res.insertId);
    }

    const seedProducts = [
      [userIds[0], 'Kursi Santai Kayu Oak Skandinavia + Bantal Linen Krem', 'Furnitur', 685000, 1450000, 96, 'Purwokerto', 'RuangTeduh Preloved', 'titip_jual', 1, 0, 18, 'assets/prod_kursi.jpg', 'Kursi kayu solid gaya Skandinavia pemakaian 5 bulan. Busa masih sangat empuk, sarung linen bisa dilepas dan dicuci.'],
      [userIds[1], 'Jaket Denim Vintage Indigo Wash Size L — Tebal & Awet', 'Fashion', 165000, 420000, 92, 'Bandung', 'ThriftBumi Official', 'titip_jual', 1, 0, 7, 'assets/prod_jaket.jpg', 'Jaket denim vintage warna indigo natural. Semua kancing lengkap, sudah dilaundry wangi dan siap pakai.'],
      [userIds[0], 'Paket Laptop Ultrabook Silver RAM 8GB SSD 256GB + Headphone', 'Elektronik', 4250000, 7800000, 95, 'Yogyakarta', 'TechSecond Jogja', 'titip_jual', 1, 0, 42, 'assets/prod_laptop.jpg', 'Laptop tipis cocok untuk kuliah dan kerja remote. Baterai awet 6 jam, layar jernih, bonus headphone wireless + charger ori.'],
      [userIds[0], 'Lampu Meja Keramik Sage Green Kap Linen Hangat Minimalis', 'Dekorasi', 145000, 310000, 97, 'Purwokerto', 'Estetika Rumah Bekas', 'titip_jual', 1, 0, 5, 'assets/prod_lampu.jpg', 'Lampu tidur keramik warna hijau sage kalem. Kabel dan sakelar normal 100%, termasuk bohlam LED warm white.'],
      [userIds[1], 'Kamera Analog 35mm Klasik Silver Lensa 50mm + Strap Kulit', 'Kamera', 1180000, 2100000, 89, 'Jakarta', 'LensaLama Collective', 'titip_jual', 1, 0, 9, 'assets/prod_kamera.jpg', 'Kamera film mekanik klasik terawat. Shutter lancar, lensa bebas jamur, bonus strap kulit cokelat vintage.'],
      [userIds[0], 'Bundling 5 Buku Novel Klasik Hardcover + Totebag Kanvas', 'Buku', 120000, 295000, 88, 'Semarang', 'Pustaka Ulang', 'titip_jual', 1, 0, 4, 'assets/prod_buku.jpg', 'Paket 5 buku koleksi pribadi halaman lengkap tanpa coretan. Bonus totebag kanvas tebal ramah lingkungan.'],
      [userIds[1], 'Sepatu Sneakers Retro Putih Hijau Botol Size 42 — Mulus', 'Sepatu', 275000, 690000, 94, 'Surabaya', 'KicksReborn ID', 'mandiri', 0, 0, 8, 'assets/prod_sepatu.jpg', 'Sneakers kulit sintetis kombinasi suede, baru dipakai 4 kali. Outsole tebal dan bersih.'],
      [userIds[0], 'Sepeda Lipat 20 Inch Warna Toska Metalik 7-Speed + Boncengan', 'Sepeda', 1550000, 3100000, 91, 'Purwokerto', 'GowesHijau Store', 'titip_jual', 1, 0, 35, 'assets/prod_sepeda.jpg', 'Sepeda lipat ringan warna toska favorit. Rem pakem, operan gigi halus, ban masih tebal.']
    ];

    const productIds = [];
    for (const p of seedProducts) {
      const [res] = await conn.query(
        `INSERT INTO produk
          (id_pengguna, nama_barang, kategori, harga, harga_asli, kondisi_persen, kota, nama_penjual, tipe_jual, terverifikasi, terjual, hemat_co2, gambar, deskripsi)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p
      );
      productIds.push(res.insertId);
    }

    const seedOrders = [
      {
        kode: 'RU-1001',
        userIdx: 0,
        penerima: 'Juwita Septiani',
        hp: '081234567890',
        alamat: 'Jl. Jenderal Soedirman No. 45, Purwokerto',
        pengiriman: 'Kurir ReUse Reguler (Rp 15.000)',
        pembayaran: 'Transfer Bank',
        voucher: 'HEMAT10',
        total: 685000,
        status: 'Selesai',
        tanggal: formatMysqlDate(1, 12),
        items: [{ prodIdx: 0, nama: seedProducts[0][1], harga: 685000, jumlah: 1 }]
      }
    ];

    for (const ord of seedOrders) {
      const [ordRes] = await conn.query(
        `INSERT INTO pesanan
          (kode_pesanan, id_pengguna, nama_penerima, no_hp, alamat, opsi_pengiriman, metode_pembayaran, kode_voucher, total_harga, status_pesanan, tanggal_pesan)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ord.kode,
          userIds[ord.userIdx],
          ord.penerima,
          ord.hp,
          ord.alamat,
          ord.pengiriman,
          ord.pembayaran,
          ord.voucher,
          ord.total,
          ord.status,
          ord.tanggal
        ]
      );

      for (const item of ord.items) {
        await conn.query(
          'INSERT INTO detail_pesanan (id_pesanan, id_produk, nama_barang, harga, jumlah) VALUES (?, ?, ?, ?, ?)',
          [ordRes.insertId, productIds[item.prodIdx], item.nama, item.harga, item.jumlah]
        );
      }
    }

    await conn.commit();
    console.log('✅ Data awal db_reuse berhasil disisipkan.');
    return { seeded: true, users: seedUsers.length, products: seedProducts.length, orders: seedOrders.length };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
    if (closePool) await db.end();
  }
}

if (require.main === module) {
  seedDatabase().catch((err) => {
    console.error('❌ Gagal melakukan seeding db_reuse:', err.message);
    process.exit(1);
  });
}

module.exports = { seedDatabase };
