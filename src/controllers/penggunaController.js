// src/controllers/penggunaController.js – User (Buyer) management
const db     = require('../database/db');
const bcrypt = require('bcryptjs');

// GET /api/pengguna – list all users (admin only)
async function getAllPengguna(req, res) {
    try {
        const [rows] = await db.query(
            'SELECT id_pengguna, nama, username, email, no_hp, alamat, foto_profil, status, created_at FROM akun_pengguna ORDER BY created_at DESC'
        );
        res.json({ status: 'success', data: rows });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// GET /api/pengguna/:id
async function getPenggunaById(req, res) {
    try {
        const [rows] = await db.query(
            'SELECT id_pengguna, nama, username, email, no_hp, alamat, foto_profil, status, created_at FROM akun_pengguna WHERE id_pengguna = ?',
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
        res.json({ status: 'success', data: rows[0] });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// POST /api/pengguna – add user (admin)
async function addPengguna(req, res) {
    try {
        const { nama, username, email, password, no_hp, alamat } = req.body;
        if (!nama || !username || !email || !password) {
            return res.status(400).json({ status: 'error', message: 'nama, username, email, dan password wajib diisi.' });
        }
        const hash = await bcrypt.hash(password, 10);
        const [result] = await db.query(
            'INSERT INTO akun_pengguna (nama, username, email, password, no_hp, alamat) VALUES (?, ?, ?, ?, ?, ?)',
            [nama, username, email, hash, no_hp || '', alamat || '']
        );
        res.status(201).json({ status: 'success', message: 'Pengguna berhasil ditambahkan.', id_pengguna: result.insertId });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ status: 'error', message: 'Email atau username sudah terdaftar.' });
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// PUT /api/pengguna/:id – update user profile
async function updatePengguna(req, res) {
    try {
        const { nama, no_hp, alamat, status } = req.body;
        const fields = [], params = [];
        if (nama)   { fields.push('nama = ?');   params.push(nama);   }
        if (no_hp)  { fields.push('no_hp = ?');  params.push(no_hp);  }
        if (alamat) { fields.push('alamat = ?'); params.push(alamat); }
        if (status) { fields.push('status = ?'); params.push(status); }
        if (!fields.length) return res.status(400).json({ status: 'error', message: 'Tidak ada data yang diperbarui.' });
        params.push(req.params.id);
        await db.query(`UPDATE akun_pengguna SET ${fields.join(', ')} WHERE id_pengguna = ?`, params);
        res.json({ status: 'success', message: 'Profil pengguna berhasil diperbarui.' });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// DELETE /api/pengguna/:id
async function deletePengguna(req, res) {
    try {
        const [result] = await db.query('DELETE FROM akun_pengguna WHERE id_pengguna = ?', [req.params.id]);
        if (!result.affectedRows) return res.status(404).json({ status: 'error', message: 'Pengguna tidak ditemukan.' });
        res.json({ status: 'success', message: 'Pengguna berhasil dihapus.' });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

module.exports = { getAllPengguna, getPenggunaById, addPengguna, updatePengguna, deletePengguna };
