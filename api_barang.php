<?php
header("Access-Control-Allow-Origin: *");
header("Content-Type: application/json; charset=UTF-8");
header("Access-Control-Allow-Methods: GET, POST, DELETE");

require_once 'koneksi.php';

$action = $_GET['action'] ?? '';

switch ($action) {
    case 'get_barang':
        try {
            $stmt = $pdo->query("SELECT b.*, p.nama_toko FROM barang b JOIN akun_penjual p ON b.id_penjual = p.id_penjual ORDER BY b.id_barang DESC");
            $barang = $stmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["status" => "success", "data" => $barang]);
        } catch (Exception $e) {
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
        break;

    case 'add_barang':
        $data = json_decode(file_get_contents("php://input"), true);
        try {
            $stmt = $pdo->prepare("INSERT INTO barang (id_penjual, nama_barang, kategori, harga, stok, deskripsi, foto_barang) VALUES (?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $data['id_penjual'] ?? 1,
                $data['nama_barang'],
                $data['kategori'],
                $data['harga'],
                $data['stok'],
                $data['deskripsi'] ?? '',
                $data['foto_barang'] ?? 'default_item.png'
            ]);
            echo json_encode(["status" => "success", "message" => "Barang berhasil ditambahkan"]);
        } catch (Exception $e) {
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
        break;

    case 'update_stok':
        $data = json_decode(file_get_contents("php://input"), true);
        try {
            $stmt = $pdo->prepare("UPDATE barang SET stok = ? WHERE id_barang = ?");
            $stmt->execute([$data['stok'], $data['id_barang']]);
            echo json_encode(["status" => "success", "message" => "Stok berhasil diperbarui"]);
        } catch (Exception $e) {
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
        break;

    case 'delete_barang':
        $id_barang = $_GET['id_barang'] ?? 0;
        try {
            $stmt = $pdo->prepare("DELETE FROM barang WHERE id_barang = ?");
            $stmt->execute([$id_barang]);
            echo json_encode(["status" => "success", "message" => "Barang berhasil dihapus"]);
        } catch (Exception $e) {
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
        break;

    default:
        echo json_encode(["status" => "error", "message" => "Aksi tidak valid"]);
        break;
}
?>