// src/routes/pesananRoutes.js
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/pesananController');
const { authMiddleware, adminOnly } = require('../middleware/auth');

router.get('/',               authMiddleware, ctrl.getAllPesanan);
router.get('/:id',            authMiddleware, ctrl.getPesananById);
router.post('/',              ctrl.createPesanan); // allow guest checkout too
router.patch('/:id/status',   authMiddleware, ctrl.updateStatusPesanan);

module.exports = router;
