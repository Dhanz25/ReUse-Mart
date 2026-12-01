// src/routes/authRoutes.js
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/authController');
const { authMiddleware } = require('../middleware/auth');

// POST /api/auth/login
router.post('/login',            ctrl.login);

// POST /api/auth/register  (buyer)
router.post('/register',         ctrl.registerPengguna);

// POST /api/auth/register-penjual  (seller)
router.post('/register-penjual', ctrl.registerPenjual);

// GET /api/auth/me  (requires token)
router.get('/me', authMiddleware, ctrl.getMe);

module.exports = router;
