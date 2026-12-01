// src/routes/penggunaRoutes.js
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/penggunaController');
const { authMiddleware, adminOnly } = require('../middleware/auth');

router.get('/',    authMiddleware, adminOnly, ctrl.getAllPengguna);
router.get('/:id', authMiddleware, ctrl.getPenggunaById);
router.post('/',   authMiddleware, adminOnly, ctrl.addPengguna);
router.put('/:id', authMiddleware, ctrl.updatePengguna);
router.delete('/:id', authMiddleware, adminOnly, ctrl.deletePengguna);

module.exports = router;
