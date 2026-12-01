# 🔄 ReUse Market

Platform jual beli barang bekas berbasis **Node.js + Express.js + MySQL**.

---

## 📁 Struktur Proyek

```
APK BARANG BEKAS/
├── server.js              # Entry point Express
├── package.json
├── .env                   # Konfigurasi environment
├── .gitignore
│
├── src/
│   ├── database/
│   │   ├── db.js          # MySQL connection pool
│   │   ├── migrate.sql    # Skema database
│   │   ├── migrate.js     # Jalankan migrasi
│   │   └── seed.js        # Data sample
│   ├── controllers/
│   │   ├── authController.js
│   │   ├── barangController.js
│   │   ├── penggunaController.js
│   │   ├── penjualController.js
│   │   └── pesananController.js
│   ├── routes/
│   │   ├── authRoutes.js
│   │   ├── barangRoutes.js
│   │   ├── penggunaRoutes.js
│   │   ├── penjualRoutes.js
│   │   └── pesananRoutes.js
│   └── middleware/
│       └── auth.js        # JWT middleware
│
├── public/
│   └── uploads/           # Foto produk (auto-created)
│
├── index.html             # Frontend utama (pembeli)
├── profil.html            # Halaman profil
└── admin/
    └── index.html         # Admin dashboard
```

---

## ⚡ Setup & Menjalankan

### 1. Install Dependencies
```bash
npm install
```

### 2. Konfigurasi `.env`
Edit file `.env` sesuai setting MySQL Anda:
```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=
DB_NAME=db_barang_bekas
PORT=3000
JWT_SECRET=your_secret_key_here
```

### 3. Migrasi Database (buat semua tabel)
```bash
npm run db:migrate
```

### 4. Seed Data Sample (opsional)
```bash
npm run db:seed
```

### 5. Jalankan Server
```bash
# Development (auto-reload dengan nodemon)
npm run dev

# Production
npm start
```

Server berjalan di: **http://localhost:3000**

---

## 🔑 Autentikasi

API menggunakan **JWT Bearer Token**. Sertakan header berikut pada request yang memerlukan autentikasi:

```
Authorization: Bearer <token>
```

Token diperoleh dari endpoint `/api/auth/login`.

### Akun Default (setelah seed)
| Role     | Email                    | Password     |
|----------|--------------------------|--------------|
| Admin    | admin@reusemarket.id     | admin123     |
| Penjual  | budi@gmail.com           | password123  |
| Pembeli  | budi.user@gmail.com      | password123  |

---

## 📡 API Endpoints

### 🔐 Auth – `/api/auth`

| Method | Endpoint                  | Deskripsi                        | Auth |
|--------|---------------------------|----------------------------------|------|
| POST   | `/api/auth/login`         | Login (pengguna/penjual/admin)   | ❌   |
| POST   | `/api/auth/register`      | Daftar sebagai pembeli           | ❌   |
| POST   | `/api/auth/register-penjual` | Daftar sebagai penjual        | ❌   |
| GET    | `/api/auth/me`            | Info user dari token             | ✅   |

**Login Body:**
```json
{
  "email": "admin@reusemarket.id",
  "password": "admin123",
  "role": "admin"
}
```
> `role` dapat berupa `pengguna`, `penjual`, atau `admin`

---

### 📦 Barang – `/api/barang`

| Method | Endpoint                   | Deskripsi                          | Auth        |
|--------|----------------------------|------------------------------------|-------------|
| GET    | `/api/barang`              | Semua barang (filter & sort)       | ❌          |
| GET    | `/api/barang/:id`          | Detail 1 barang                    | ❌          |
| POST   | `/api/barang`              | Tambah barang (multipart/form)     | ✅ Penjual  |
| PUT    | `/api/barang/:id`          | Update barang                      | ✅ Penjual  |
| PATCH  | `/api/barang/:id/stok`     | Update stok saja                   | ✅          |
| DELETE | `/api/barang/:id`          | Hapus barang                       | ✅          |

**Query params GET /api/barang:**
- `?kategori=Elektronik` – filter kategori
- `?search=laptop` – cari nama barang
- `?sort=harga_asc` atau `harga_desc`

---

### 👤 Pengguna – `/api/pengguna`

| Method | Endpoint              | Deskripsi               | Auth         |
|--------|-----------------------|-------------------------|--------------|
| GET    | `/api/pengguna`       | Semua user              | ✅ Admin     |
| GET    | `/api/pengguna/:id`   | Detail user             | ✅           |
| POST   | `/api/pengguna`       | Tambah user (admin)     | ✅ Admin     |
| PUT    | `/api/pengguna/:id`   | Update profil           | ✅           |
| DELETE | `/api/pengguna/:id`   | Hapus user              | ✅ Admin     |

---

### 🏪 Penjual – `/api/penjual`

| Method | Endpoint                    | Deskripsi                    | Auth         |
|--------|-----------------------------|------------------------------|--------------|
| GET    | `/api/penjual`              | Semua penjual                | ❌           |
| GET    | `/api/penjual/:id`          | Detail penjual + produk      | ❌           |
| POST   | `/api/penjual`              | Daftar sebagai penjual       | ❌           |
| PATCH  | `/api/penjual/:id/status`   | Verifikasi / ban penjual     | ✅ Admin     |
| DELETE | `/api/penjual/:id`          | Hapus penjual                | ✅ Admin     |

**PATCH Status Body:**
```json
{ "status": "Aktif" }
```
> Nilai: `Aktif`, `Pending`, `Banned`

---

### 🛒 Pesanan – `/api/pesanan`

| Method | Endpoint                    | Deskripsi                        | Auth     |
|--------|-----------------------------|----------------------------------|----------|
| GET    | `/api/pesanan`              | Semua pesanan (admin) / milik saya | ✅     |
| GET    | `/api/pesanan/:id`          | Detail pesanan                   | ✅       |
| POST   | `/api/pesanan`              | Buat pesanan (checkout)          | ❌       |
| PATCH  | `/api/pesanan/:id/status`   | Update status pesanan            | ✅       |

**POST Pesanan Body:**
```json
{
  "id_pengguna": 1,
  "id_barang": 3,
  "jumlah": 2,
  "alamat_kirim": "Jl. Merdeka No.12, Jakarta",
  "jarak_km": 5.0,
  "catatan": "Tolong dibungkus rapi"
}
```

---

## 🗄️ Skema Database

| Tabel           | Deskripsi                    |
|-----------------|------------------------------|
| `admin`         | Akun admin sistem            |
| `akun_pengguna` | Akun pembeli                 |
| `akun_penjual`  | Akun toko penjual            |
| `barang`        | Produk barang bekas          |
| `pesanan`       | Transaksi / order            |
| `ulasan`        | Review & rating pembeli      |

---

## 🛠️ Tech Stack

| Layer    | Teknologi                        |
|----------|----------------------------------|
| Runtime  | Node.js v18+                     |
| Framework | Express.js 4.x                  |
| Database | MySQL 8.x via mysql2             |
| Auth     | JWT (jsonwebtoken) + bcryptjs    |
| Upload   | Multer                           |
| Frontend | HTML + Tailwind CSS CDN + Lucide |
