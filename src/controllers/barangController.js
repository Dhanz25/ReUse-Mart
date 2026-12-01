// src/controllers/barangController.js – Barang (Product) CRUD
const db = require('../database/db');

// GET /api/barang  – get all items (with seller name)
async function getAllBarang(req, res) {
    try {
        const { kategori, search, sort } = req.query;
        let sql    = `SELECT b.*, p.nama_toko FROM barang b
                      JOIN akun_penjual p ON b.id_penjual = p.id_penjual
                      WHERE b.status != 'Nonaktif'`;
        const params = [];

        if (kategori && kategori !== 'ALL') {
            sql += ' AND b.kategori = ?';
            params.push(kategori);
        }
        if (search) {
            sql += ' AND b.nama_barang LIKE ?';
            params.push(`%${search}%`);
        }
        sql += sort === 'harga_asc'  ? ' ORDER BY b.harga ASC'
             : sort === 'harga_desc' ? ' ORDER BY b.harga DESC'
             :                        ' ORDER BY b.created_at DESC';

        const [rows] = await db.query(sql, params);
        res.json({ status: 'success', data: rows });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// GET /api/barang/:id
async function getBarangById(req, res) {
    try {
        const [rows] = await db.query(
            `SELECT b.*, p.nama_toko, p.rating FROM barang b
             JOIN akun_penjual p ON b.id_penjual = p.id_penjual
             WHERE b.id_barang = ?`, [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ status: 'error', message: 'Barang tidak ditemukan.' });
        res.json({ status: 'success', data: rows[0] });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// POST /api/barang – add new item (seller only)
async function addBarang(req, res) {
    try {
        const { id_penjual, nama_barang, kategori, harga, stok, deskripsi, kondisi } = req.body;
        const foto_barang = req.file ? req.file.filename : 'default_item.png';

        if (!nama_barang || !kategori || !harga) {
            return res.status(400).json({ status: 'error', message: 'nama_barang, kategori, dan harga wajib diisi.' });
        }

        const [result] = await db.query(
            `INSERT INTO barang (id_penjual, nama_barang, kategori, harga, stok, deskripsi, kondisi, foto_barang)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id_penjual || req.user?.id, nama_barang, kategori, harga, stok || 1, deskripsi || '', kondisi || 'Baik', foto_barang]
        );
        res.status(201).json({ status: 'success', message: 'Barang berhasil ditambahkan.', id_barang: result.insertId });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// PUT /api/barang/:id – update item
async function updateBarang(req, res) {
    try {
        const { nama_barang, kategori, harga, stok, deskripsi, kondisi, status } = req.body;
        const foto_barang = req.file ? req.file.filename : undefined;

        const fields = [];
        const params = [];

        if (nama_barang) { fields.push('nama_barang = ?');  params.push(nama_barang); }
        if (kategori)    { fields.push('kategori = ?');     params.push(kategori);    }
        if (harga)       { fields.push('harga = ?');        params.push(harga);       }
        if (stok !== undefined) { fields.push('stok = ?');  params.push(stok);        }
        if (deskripsi)   { fields.push('deskripsi = ?');    params.push(deskripsi);   }
        if (kondisi)     { fields.push('kondisi = ?');      params.push(kondisi);     }
        if (status)      { fields.push('status = ?');       params.push(status);      }
        if (foto_barang) { fields.push('foto_barang = ?');  params.push(foto_barang); }

        if (!fields.length) return res.status(400).json({ status: 'error', message: 'Tidak ada data yang diperbarui.' });

        params.push(req.params.id);
        await db.query(`UPDATE barang SET ${fields.join(', ')} WHERE id_barang = ?`, params);
        res.json({ status: 'success', message: 'Barang berhasil diperbarui.' });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// PATCH /api/barang/:id/stok – update stock only (matches original PHP api)
async function updateStok(req, res) {
    try {
        const { stok } = req.body;
        if (stok === undefined) return res.status(400).json({ status: 'error', message: 'Field stok wajib diisi.' });
        await db.query('UPDATE barang SET stok = ? WHERE id_barang = ?', [stok, req.params.id]);
        res.json({ status: 'success', message: 'Stok berhasil diperbarui.' });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// DELETE /api/barang/:id
async function deleteBarang(req, res) {
    try {
        const [result] = await db.query('DELETE FROM barang WHERE id_barang = ?', [req.params.id]);
        if (!result.affectedRows) return res.status(404).json({ status: 'error', message: 'Barang tidak ditemukan.' });
        res.json({ status: 'success', message: 'Barang berhasil dihapus.' });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

module.exports = { getAllBarang, getBarangById, addBarang, updateBarang, updateStok, deleteBarang };
