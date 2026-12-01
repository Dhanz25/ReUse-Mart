// src/controllers/penjualController.js – Seller management
const db     = require('../database/db');
const bcrypt = require('bcryptjs');

// GET /api/penjual
async function getAllPenjual(req, res) {
    try {
        const [rows] = await db.query(
            `SELECT id_penjual, nama_toko, nama_pemilik, email, no_hp, alamat_toko,
                    deskripsi, foto_toko, status, rating, created_at
             FROM akun_penjual ORDER BY created_at DESC`
        );
        // Attach active product count
        for (const seller of rows) {
            const [[{ total }]] = await db.query(
                "SELECT COUNT(*) as total FROM barang WHERE id_penjual = ? AND status = 'Aktif'",
                [seller.id_penjual]
            );
            seller.jumlah_produk_aktif = total;
        }
        res.json({ status: 'success', data: rows });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// GET /api/penjual/:id
async function getPenjualById(req, res) {
    try {
        const [rows] = await db.query(
            'SELECT id_penjual, nama_toko, nama_pemilik, email, no_hp, alamat_toko, deskripsi, foto_toko, status, rating, created_at FROM akun_penjual WHERE id_penjual = ?',
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ status: 'error', message: 'Penjual tidak ditemukan.' });
        const seller = rows[0];
        const [products] = await db.query('SELECT * FROM barang WHERE id_penjual = ?', [seller.id_penjual]);
        seller.produk = products;
        res.json({ status: 'success', data: seller });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// POST /api/penjual – register seller (admin adds or public register)
async function addPenjual(req, res) {
    try {
        const { nama_toko, nama_pemilik, email, password, no_hp, alamat_toko, deskripsi } = req.body;
        if (!nama_toko || !nama_pemilik || !email || !password) {
            return res.status(400).json({ status: 'error', message: 'nama_toko, nama_pemilik, email, dan password wajib diisi.' });
        }
        const hash = await bcrypt.hash(password, 10);
        const [result] = await db.query(
            'INSERT INTO akun_penjual (nama_toko, nama_pemilik, email, password, no_hp, alamat_toko, deskripsi) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [nama_toko, nama_pemilik, email, hash, no_hp || '', alamat_toko || '', deskripsi || '']
        );
        res.status(201).json({ status: 'success', message: 'Penjual berhasil didaftarkan. Menunggu verifikasi admin.', id_penjual: result.insertId });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ status: 'error', message: 'Email sudah terdaftar.' });
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// PATCH /api/penjual/:id/status – admin verify or ban seller
async function updateStatusPenjual(req, res) {
    try {
        const { status } = req.body;
        const allowed = ['Aktif', 'Pending', 'Banned'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ status: 'error', message: `Status harus salah satu dari: ${allowed.join(', ')}.` });
        }
        await db.query('UPDATE akun_penjual SET status = ? WHERE id_penjual = ?', [status, req.params.id]);
        res.json({ status: 'success', message: `Status penjual berhasil diubah ke "${status}".` });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// DELETE /api/penjual/:id (admin)
async function deletePenjual(req, res) {
    try {
        const [result] = await db.query('DELETE FROM akun_penjual WHERE id_penjual = ?', [req.params.id]);
        if (!result.affectedRows) return res.status(404).json({ status: 'error', message: 'Penjual tidak ditemukan.' });
        res.json({ status: 'success', message: 'Penjual berhasil dihapus.' });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

module.exports = { getAllPenjual, getPenjualById, addPenjual, updateStatusPenjual, deletePenjual };
