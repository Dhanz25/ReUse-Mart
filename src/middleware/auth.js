// src/middleware/auth.js – JWT authentication middleware
const jwt = require('jsonwebtoken');

/**
 * Verifies Authorization: Bearer <token> header.
 * Attaches decoded payload to req.user.
 */
function authMiddleware(req, res, next) {
    const header = req.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ status: 'error', message: 'Akses ditolak. Token tidak ditemukan.' });
    }

    const token = header.split(' ')[1];
    try {
        req.user = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch {
        return res.status(401).json({ status: 'error', message: 'Token tidak valid atau sudah kedaluwarsa.' });
    }
}

/**
 * Restrict route to admin role only.
 */
function adminOnly(req, res, next) {
    if (req.user?.role !== 'admin') {
        return res.status(403).json({ status: 'error', message: 'Hanya admin yang boleh mengakses endpoint ini.' });
    }
    next();
}

module.exports = { authMiddleware, adminOnly };
