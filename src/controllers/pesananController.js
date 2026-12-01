// src/controllers/pesananController.js – Order management
const db = require('../database/db');

// GET /api/pesanan – admin sees all orders; buyer sees their own
async function getAllPesanan(req, res) {
    try {
        const isAdmin = req.user?.role === 'admin';
        let sql = `
            SELECT p.*, b.nama_barang, b.foto_barang, b.harga,
                   u.nama AS nama_pembeli, pj.nama_toko
            FROM pesanan p
            JOIN barang b       ON p.id_barang   = b.id_barang
            JOIN akun_pengguna u ON p.id_pengguna = u.id_pengguna
            JOIN akun_penjual pj ON b.id_penjual  = pj.id_penjual
        `;
        const params = [];
        if (!isAdmin) {
            sql += ' WHERE p.id_pengguna = ?';
            params.push(req.user?.id);
        }
        sql += ' ORDER BY p.created_at DESC';

        const [rows] = await db.query(sql, params);
        res.json({ status: 'success', data: rows });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// GET /api/pesanan/:id
async function getPesananById(req, res) {
    try {
        const [rows] = await db.query(
            `SELECT p.*, b.nama_barang, b.foto_barang, b.harga, b.id_penjual,
                    u.nama AS nama_pembeli, u.no_hp AS hp_pembeli, pj.nama_toko
             FROM pesanan p
             JOIN barang b        ON p.id_barang   = b.id_barang
             JOIN akun_pengguna u  ON p.id_pengguna = u.id_pengguna
             JOIN akun_penjual pj  ON b.id_penjual  = pj.id_penjual
             WHERE p.id_pesanan = ?`, [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
        res.json({ status: 'success', data: rows[0] });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// POST /api/pesanan – place order (buyer)
async function createPesanan(req, res) {
    const conn = await (require('../database/db')).getConnection();
    try {
        await conn.beginTransaction();

        const { id_pengguna, id_barang, jumlah, alamat_kirim, jarak_km, catatan } = req.body;
        if (!id_barang || !jumlah || !alamat_kirim) {
            return res.status(400).json({ status: 'error', message: 'id_barang, jumlah, dan alamat_kirim wajib diisi.' });
        }

        // Check stock
        const [[item]] = await conn.query('SELECT * FROM barang WHERE id_barang = ? AND status = "Aktif" FOR UPDATE', [id_barang]);
        if (!item) return res.status(404).json({ status: 'error', message: 'Barang tidak tersedia.' });
        if (item.stok < jumlah) return res.status(400).json({ status: 'error', message: `Stok tidak cukup. Tersisa: ${item.stok}` });

        // Calculate shipping
        const km     = parseFloat(jarak_km) || 0;
        const ongkir = km <= 3 ? 0 : (km - 3) * 3000;
        const total  = (item.harga * jumlah) + ongkir;

        // Deduct stock
        await conn.query('UPDATE barang SET stok = stok - ? WHERE id_barang = ?', [jumlah, id_barang]);

        // Create order
        const [result] = await conn.query(
            'INSERT INTO pesanan (id_pengguna, id_barang, jumlah, total_harga, alamat_kirim, jarak_km, ongkir, catatan) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [id_pengguna || req.user?.id, id_barang, jumlah, total, alamat_kirim, km, ongkir, catatan || '']
        );

        await conn.commit();
        res.status(201).json({ status: 'success', message: 'Pesanan berhasil dibuat!', id_pesanan: result.insertId, total_harga: total, ongkir });
    } catch (err) {
        await conn.rollback();
        res.status(500).json({ status: 'error', message: err.message });
    } finally {
        conn.release();
    }
}

// PATCH /api/pesanan/:id/status – update order status (admin/seller)
async function updateStatusPesanan(req, res) {
    try {
        const { status } = req.body;
        const allowed = ['Diproses', 'Dalam Pengiriman', 'Selesai', 'Dibatalkan'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ status: 'error', message: `Status harus salah satu dari: ${allowed.join(', ')}.` });
        }
        const [result] = await db.query('UPDATE pesanan SET status = ? WHERE id_pesanan = ?', [status, req.params.id]);
        if (!result.affectedRows) return res.status(404).json({ status: 'error', message: 'Pesanan tidak ditemukan.' });
        res.json({ status: 'success', message: `Status pesanan berhasil diubah ke "${status}".` });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

module.exports = { getAllPesanan, getPesananById, createPesanan, updateStatusPesanan };
