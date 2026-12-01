// src/controllers/authController.js – Login & Register
const db     = require('../database/db');
const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');

function makeToken(payload) {
    return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

// POST /api/auth/login – unified login (pengguna / penjual / admin)
async function login(req, res) {
    try {
        const { email, password, role } = req.body; // role: 'pengguna' | 'penjual' | 'admin'
        if (!email || !password) {
            return res.status(400).json({ status: 'error', message: 'Email dan password wajib diisi.' });
        }

        let user = null;
        let table = '', idField = '';

        if (role === 'admin') {
            table = 'admin'; idField = 'id_admin';
        } else if (role === 'penjual') {
            table = 'akun_penjual'; idField = 'id_penjual';
        } else {
            table = 'akun_pengguna'; idField = 'id_pengguna';
        }

        const [rows] = await db.query(`SELECT * FROM ${table} WHERE email = ?`, [email]);
        user = rows[0];

        if (!user) return res.status(401).json({ status: 'error', message: 'Email atau password salah.' });

        // Check if blocked (only for pengguna/penjual)
        if (user.status === 'Banned' || user.status === 'Diblokir') {
            return res.status(403).json({ status: 'error', message: 'Akun Anda telah diblokir. Hubungi admin.' });
        }
        if (user.status === 'Nonaktif') {
            return res.status(403).json({ status: 'error', message: 'Akun Anda tidak aktif.' });
        }

        const match = await bcrypt.compare(password, user.password);
        if (!match) return res.status(401).json({ status: 'error', message: 'Email atau password salah.' });

        const token = makeToken({ id: user[idField], email: user.email, role: role || 'pengguna' });

        // Remove password from response
        const { password: _, ...userData } = user;
        res.json({ status: 'success', message: 'Login berhasil!', token, user: userData });
    } catch (err) {
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// POST /api/auth/register – register as pengguna
async function registerPengguna(req, res) {
    try {
        const { nama, username, email, password, no_hp, alamat } = req.body;
        if (!nama || !username || !email || !password) {
            return res.status(400).json({ status: 'error', message: 'nama, username, email, dan password wajib diisi.' });
        }
        if (password.length < 6) {
            return res.status(400).json({ status: 'error', message: 'Password minimal 6 karakter.' });
        }
        const hash = await bcrypt.hash(password, 10);
        const [result] = await db.query(
            'INSERT INTO akun_pengguna (nama, username, email, password, no_hp, alamat) VALUES (?, ?, ?, ?, ?, ?)',
            [nama, username, email, hash, no_hp || '', alamat || '']
        );
        const token = makeToken({ id: result.insertId, email, role: 'pengguna' });
        res.status(201).json({ status: 'success', message: 'Registrasi berhasil!', token, id_pengguna: result.insertId });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ status: 'error', message: 'Email atau username sudah terdaftar.' });
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// POST /api/auth/register-penjual – register as seller
async function registerPenjual(req, res) {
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
        res.status(201).json({ status: 'success', message: 'Pendaftaran toko berhasil. Menunggu verifikasi admin.', id_penjual: result.insertId });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ status: 'error', message: 'Email sudah terdaftar.' });
        res.status(500).json({ status: 'error', message: err.message });
    }
}

// GET /api/auth/me – get current user info from token
async function getMe(req, res) {
    res.json({ status: 'success', user: req.user });
}

module.exports = { login, registerPengguna, registerPenjual, getMe };
