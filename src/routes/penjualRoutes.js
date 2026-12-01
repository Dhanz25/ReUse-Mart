// src/routes/penjualRoutes.js
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/penjualController');
const { authMiddleware, adminOnly } = require('../middleware/auth');

// Public – anyone can view sellers
router.get('/',    ctrl.getAllPenjual);
router.get('/:id', ctrl.getPenjualById);

// Public – self-register as seller
router.post('/', ctrl.addPenjual);

// Admin only – verify, ban, delete
router.patch('/:id/status', authMiddleware, adminOnly, ctrl.updateStatusPenjual);
router.delete('/:id',       authMiddleware, adminOnly, ctrl.deletePenjual);

module.exports = router;
