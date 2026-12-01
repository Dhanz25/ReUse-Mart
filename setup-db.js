const mysql = require('mysql2/promise');

async function setupDatabase() {
  const connection = await mysql.createConnection({
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: '' // Sesuaikan jika MySQL Anda memakai password
  });

  try {
    // Opsional: Hapus 3 database terpisah sebelumnya agar phpMyAdmin bersih
    await connection.query('DROP DATABASE IF EXISTS db_reuse_user');
    await connection.query('DROP DATABASE IF EXISTS db_reuse_product');
    await connection.query('DROP DATABASE IF EXISTS db_reuse_order');

    // Buat 1 database utama: db_reuse
    await connection.query('CREATE DATABASE IF NOT EXISTS db_reuse');
    await connection.query('USE db_reuse');

    // 1. Tabel users
    await connection.query(`
      CREATE TABLE IF NOT EXISTS users (
        id_user INT(11) AUTO_INCREMENT PRIMARY KEY,
        nama VARCHAR(100) NOT NULL,
        email VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(100) NOT NULL,
        no_hp VARCHAR(20),
        kota VARCHAR(50),
        alamat TEXT
      ) ENGINE=InnoDB;
    `);

    // 2. Tabel products (relasi ke users)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS products (
        id_product INT(11) AUTO_INCREMENT PRIMARY KEY,
        id_user INT(11) NOT NULL,
        title VARCHAR(150) NOT NULL,
        category VARCHAR(50),
        price INT(11) NOT NULL,
        original_price INT(11),
        condition_pct INT(11),
        city VARCHAR(50),
        seller_name VARCHAR(100),
        sell_type VARCHAR(20),
        verified TINYINT(1) DEFAULT 0,
        is_sold_out TINYINT(1) DEFAULT 0,
        co2_saved INT(11) DEFAULT 0,
        image VARCHAR(255),
        description TEXT,
        CONSTRAINT fk_products_user
          FOREIGN KEY (id_user) REFERENCES users(id_user)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB;
    `);

    // 3. Tabel orders (relasi ke users)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id_order INT(11) AUTO_INCREMENT PRIMARY KEY,
        order_code VARCHAR(20) NOT NULL,
        id_user INT(11) NOT NULL,
        customer_name VARCHAR(100),
        phone VARCHAR(20),
        address TEXT,
        shipping_label VARCHAR(100),
        payment_method VARCHAR(50),
        voucher_code VARCHAR(30),
        total_price INT(11) NOT NULL,
        status VARCHAR(50) DEFAULT 'Pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_orders_user
          FOREIGN KEY (id_user) REFERENCES users(id_user)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB;
    `);

    // 4. Tabel order_items (relasi ke orders & products)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS order_items (
        id_item INT(11) AUTO_INCREMENT PRIMARY KEY,
        id_order INT(11) NOT NULL,
        id_product INT(11) NOT NULL,
        title VARCHAR(150),
        price INT(11),
        qty INT(11) DEFAULT 1,
        CONSTRAINT fk_order_items_order
          FOREIGN KEY (id_order) REFERENCES orders(id_order)
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_order_items_product
          FOREIGN KEY (id_product) REFERENCES products(id_product)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB;
    `);

    // 5. Tabel wishlists (relasi ke users & products)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS wishlists (
        id_wishlist INT(11) AUTO_INCREMENT PRIMARY KEY,
        id_user INT(11) NOT NULL,
        id_product INT(11) NOT NULL,
        CONSTRAINT fk_wishlists_user
          FOREIGN KEY (id_user) REFERENCES users(id_user)
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_wishlists_product
          FOREIGN KEY (id_product) REFERENCES products(id_product)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB;
    `);

    // 6. Tabel carts (relasi ke users & products)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS carts (
        id_cart INT(11) AUTO_INCREMENT PRIMARY KEY,
        id_user INT(11) NOT NULL,
        id_product INT(11) NOT NULL,
        qty INT(11) DEFAULT 1,
        CONSTRAINT fk_carts_user
          FOREIGN KEY (id_user) REFERENCES users(id_user)
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_carts_product
          FOREIGN KEY (id_product) REFERENCES products(id_product)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB;
    `);

    console.log('✅ Database tunggal db_reuse beserta 6 tabel dan seluruh relasinya berhasil dibuat!');
  } catch (error) {
    console.error('❌ Terjadi kesalahan:', error.message);
  } finally {
    await connection.end();
  }
}

setupDatabase();