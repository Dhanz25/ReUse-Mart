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
  const [[{ userCount }]] = await db.query('SELECT COUNT(*) AS userCount FROM users');
  const [[{ productCount }]] = await db.query('SELECT COUNT(*) AS productCount FROM products');
  const [[{ orderCount }]] = await db.query('SELECT COUNT(*) AS orderCount FROM orders');

  if (userCount > 0 || productCount > 0 || orderCount > 0) {
    console.log('ℹ️  Database db_reuse sudah berisi data. Seeding dilewati agar data existing aman.');
    if (closePool) await db.end();
    return { seeded: false, userCount, productCount, orderCount };
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const defaultPassword = await bcrypt.hash('password123', 10);

    const seedUsers = [
      ['Raka Pratama', 'raka@reusemarket.id', defaultPassword, '081234567890', 'Purwokerto', 'Jl. Jend. Sudirman No. 45, Purwokerto'],
      ['Siti Rahayu', 'siti@reusemarket.id', defaultPassword, '082345678901', 'Bandung', 'Jl. Dago No. 18, Bandung'],
      ['Dimas Wijaya', 'dimas@reusemarket.id', defaultPassword, '083456789012', 'Yogyakarta', 'Jl. Kaliurang KM 6, Sleman, Yogyakarta'],
      ['Nadia Kusuma', 'nadia@reusemarket.id', defaultPassword, '084567890123', 'Jakarta', 'Jl. Kemang Raya No. 12, Jakarta Selatan'],
      ['Bagas Saputra', 'bagas@reusemarket.id', defaultPassword, '085678901234', 'Surabaya', 'Jl. Darmo No. 27, Surabaya'],
      ['Kartika Sari', 'kartika@gmail.com', defaultPassword, '081234509876', 'Semarang', 'Jl. Diponegoro No. 22, Semarang'],
      ['Budi Santoso', 'budi@gmail.com', defaultPassword, '081298765432', 'Purwokerto', 'Jl. HR Bunyamin No. 9, Purwokerto'],
      ['Irfan Maulana', 'irfan@gmail.com', defaultPassword, '089012345678', 'Bekasi', 'Jl. Ahmad Yani No. 17, Bekasi']
    ];

    const userIds = [];
    for (const u of seedUsers) {
      const [res] = await conn.query(
        'INSERT INTO users (nama, email, password, no_hp, kota, alamat) VALUES (?, ?, ?, ?, ?, ?)',
        u
      );
      userIds.push(res.insertId);
    }

    const seedProducts = [
      [userIds[0], 'Kursi Santai Kayu Oak Skandinavia + Bantal Linen Krem', 'Furnitur', 685000, 1450000, 96, 'Purwokerto', 'RuangTeduh Preloved', 'titip_jual', 1, 0, 18, 'assets/prod_kursi.jpg', 'Kursi kayu solid gaya Skandinavia pemakaian 5 bulan. Busa masih sangat empuk, sarung linen bisa dilepas dan dicuci.'],
      [userIds[1], 'Jaket Denim Vintage Indigo Wash Size L', 'Fashion', 165000, 420000, 92, 'Bandung', 'ThriftBumi Official', 'titip_jual', 1, 0, 7, 'assets/prod_jaket.jpg', 'Jaket denim vintage warna indigo natural. Semua kancing lengkap, sudah dilaundry wangi dan siap pakai.'],
      [userIds[2], 'Paket Laptop Ultrabook Silver RAM 8GB SSD 256GB', 'Elektronik', 4250000, 7800000, 95, 'Yogyakarta', 'TechSecond Jogja', 'titip_jual', 1, 0, 42, 'assets/prod_laptop.jpg', 'Laptop tipis cocok untuk kuliah dan kerja remote. Baterai awet 6 jam, layar jernih, bonus headphone wireless.'],
      [userIds[0], 'Lampu Meja Keramik Sage Green Kap Linen Minimalis', 'Dekorasi', 145000, 310000, 97, 'Purwokerto', 'RuangTeduh Preloved', 'titip_jual', 1, 0, 5, 'assets/prod_lampu.jpg', 'Lampu tidur keramik warna hijau sage kalem. Kabel dan sakelar normal 100%, termasuk bohlam LED warm white.'],
      [userIds[3], 'Kamera Analog 35mm Klasik Silver Lensa 50mm', 'Kamera', 1180000, 2100000, 89, 'Jakarta', 'LensaLama Collective', 'titip_jual', 1, 0, 9, 'assets/prod_kamera.jpg', 'Kamera film mekanik klasik terawat. Shutter lancar, lensa bebas jamur, bonus strap kulit cokelat vintage.'],
      [userIds[1], 'Bundling 5 Buku Novel Klasik Hardcover + Totebag', 'Buku', 120000, 295000, 88, 'Semarang', 'Pustaka Ulang', 'mandiri', 0, 0, 4, 'assets/prod_buku.jpg', 'Paket 5 buku koleksi pribadi halaman lengkap tanpa coretan. Bonus totebag kanvas tebal ramah lingkungan.'],
      [userIds[4], 'Sepatu Sneakers Retro Putih Hijau Botol Size 42', 'Sepatu', 275000, 690000, 94, 'Surabaya', 'KicksReborn ID', 'mandiri', 0, 1, 8, 'assets/prod_sepatu.jpg', 'Sneakers kulit sintetis kombinasi suede, baru dipakai 4 kali. Outsole tebal dan bersih.'],
      [userIds[0], 'Sepeda Lipat 20 Inch Warna Toska Metalik 7-Speed', 'Sepeda', 1550000, 3100000, 91, 'Purwokerto', 'GowesHijau Store', 'titip_jual', 1, 0, 35, 'assets/prod_sepeda.jpg', 'Sepeda lipat ringan warna toska favorit. Rem pakem, operan gigi halus, ban masih tebal.']
    ];

    const productIds = [];
    for (const p of seedProducts) {
      const [res] = await conn.query(
        `INSERT INTO products
          (id_user, title, category, price, original_price, condition_pct, city, seller_name, sell_type, verified, is_sold_out, co2_saved, image, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p
      );
      productIds.push(res.insertId);
    }

    const seedOrders = [
      {
        code: 'RU-1001',
        userIdx: 5,
        customer: 'Kartika Sari',
        phone: '081234509876',
        address: 'Jl. Diponegoro No. 22, Semarang',
        shipping: 'Kurir ReUse Reguler (Rp 15.000)',
        payment: 'QRIS',
        voucher: 'HEMAT10',
        total: 685000,
        status: 'Selesai',
        createdAt: formatMysqlDate(5, 12),
        items: [{ prodIdx: 0, title: seedProducts[0][1], price: 685000, qty: 1 }]
      },
      {
        code: 'RU-1002',
        userIdx: 6,
        customer: 'Budi Santoso',
        phone: '081298765432',
        address: 'Jl. HR Bunyamin No. 9, Purwokerto',
        shipping: 'Kurir ReUse Express (Rp 20.000)',
        payment: 'Transfer Bank BCA',
        voucher: '',
        total: 1180000,
        status: 'Selesai',
        createdAt: formatMysqlDate(4, 18),
        items: [{ prodIdx: 4, title: seedProducts[4][1], price: 1180000, qty: 1 }]
      },
      {
        code: 'RU-1003',
        userIdx: 7,
        customer: 'Irfan Maulana',
        phone: '089012345678',
        address: 'Jl. Ahmad Yani No. 17, Bekasi',
        shipping: 'Ambil di Titik ReFind (Gratis)',
        payment: 'E-Wallet GoPay',
        voucher: '',
        total: 1550000,
        status: 'Selesai',
        createdAt: formatMysqlDate(3, 9),
        items: [{ prodIdx: 7, title: seedProducts[7][1], price: 1550000, qty: 1 }]
      },
      {
        code: 'RU-1004',
        userIdx: 5,
        customer: 'Kartika Sari',
        phone: '081234509876',
        address: 'Jl. Diponegoro No. 22, Semarang',
        shipping: 'Kurir ReUse Reguler (Gratis)',
        payment: 'Transfer Bank Mandiri',
        voucher: 'ECOFREE',
        total: 4250000,
        status: 'Selesai',
        createdAt: formatMysqlDate(2, 21),
        items: [{ prodIdx: 2, title: seedProducts[2][1], price: 4250000, qty: 1 }]
      },
      {
        code: 'RU-1005',
        userIdx: 6,
        customer: 'Budi Santoso',
        phone: '081298765432',
        address: 'Jl. HR Bunyamin No. 9, Purwokerto',
        shipping: 'Kurir ReUse Reguler (Rp 12.000)',
        payment: 'COD (Bayar di Tempat)',
        voucher: '',
        total: 275000,
        status: 'Selesai',
        createdAt: formatMysqlDate(1, 14),
        items: [{ prodIdx: 6, title: seedProducts[6][1], price: 275000, qty: 1 }]
      },
      {
        code: 'RU-1006',
        userIdx: 7,
        customer: 'Irfan Maulana',
        phone: '089012345678',
        address: 'Jl. Ahmad Yani No. 17, Bekasi',
        shipping: 'Kurir ReUse Express (Rp 18.000)',
        payment: 'QRIS',
        voucher: '',
        total: 310000,
        status: 'Dalam Pengiriman',
        createdAt: formatMysqlDate(0, 1),
        items: [
          { prodIdx: 1, title: seedProducts[1][1], price: 165000, qty: 1 },
          { prodIdx: 3, title: seedProducts[3][1], price: 145000, qty: 1 }
        ]
      },
      {
        code: 'RU-1007',
        userIdx: 5,
        customer: 'Kartika Sari',
        phone: '081234509876',
        address: 'Jl. Diponegoro No. 22, Semarang',
        shipping: 'Kurir ReUse Reguler (Rp 10.000)',
        payment: 'E-Wallet OVO',
        voucher: '',
        total: 240000,
        status: 'Pending',
        createdAt: formatMysqlDate(0, 1),
        items: [{ prodIdx: 5, title: seedProducts[5][1], price: 120000, qty: 2 }]
      },
      {
        code: 'RU-1008',
        userIdx: 6,
        customer: 'Budi Santoso',
        phone: '081298765432',
        address: 'Jl. HR Bunyamin No. 9, Purwokerto',
        shipping: 'Ambil di Titik ReFind (Gratis)',
        payment: 'QRIS',
        voucher: '',
        total: 165000,
        status: 'Dibatalkan',
        createdAt: formatMysqlDate(0, 1),
        items: [{ prodIdx: 1, title: seedProducts[1][1], price: 165000, qty: 1 }]
      }
    ];

    for (const ord of seedOrders) {
      const [ordRes] = await conn.query(
        `INSERT INTO orders
          (order_code, id_user, customer_name, phone, address, shipping_label, payment_method, voucher_code, total_price, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ord.code,
          userIds[ord.userIdx],
          ord.customer,
          ord.phone,
          ord.address,
          ord.shipping,
          ord.payment,
          ord.voucher,
          ord.total,
          ord.status,
          ord.createdAt
        ]
      );

      for (const item of ord.items) {
        await conn.query(
          'INSERT INTO order_items (id_order, id_product, title, price, qty) VALUES (?, ?, ?, ?, ?)',
          [ordRes.insertId, productIds[item.prodIdx], item.title, item.price, item.qty]
        );
      }
    }

    await conn.commit();
    console.log('✅ Data awal db_reuse berhasil disisipkan (8 users, 8 products, 8 orders).');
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
