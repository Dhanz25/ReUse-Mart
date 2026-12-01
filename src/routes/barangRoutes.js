// src/routes/barangRoutes.js
const express    = require('express');
const router     = express.Router();
const multer     = require('multer');
const path       = require('path');
const ctrl       = require('../controllers/barangController');
const { authMiddleware, adminOnly } = require('../middleware/auth');

// Multer config for product images
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(__dirname, '../../public/uploads/')),
    filename:    (req, file, cb) => cb(null, `barang_${Date.now()}${path.extname(file.originalname)}`),
});
const upload = multer({ storage, limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 5242880 } });

// Public
router.get('/',    ctrl.getAllBarang);
router.get('/:id', ctrl.getBarangById);

// Protected (seller or admin)
router.post('/',              authMiddleware, upload.single('foto_barang'), ctrl.addBarang);
router.put('/:id',            authMiddleware, upload.single('foto_barang'), ctrl.updateBarang);
router.patch('/:id/stok',     authMiddleware, ctrl.updateStok);
router.delete('/:id',         authMiddleware, ctrl.deleteBarang);

module.exports = router;
