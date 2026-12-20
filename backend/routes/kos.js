const express = require("express");
const pool = require("../db");
const { wrap } = require("../utils");
const LOKASI = require("../data/lokasi.json");

const router = express.Router();

// Data Pulau -> Provinsi -> Kota untuk filter bertingkat & formulir properti
router.get("/lokasi", (req, res) => res.json(LOKASI));

const tipeFoto = (j) =>
  `COALESCE((SELECT json_agg(f.path ORDER BY f.urutan, f.id) FROM tipe_foto f WHERE f.tipe_id = t.id AND f.jenis = '${j}'), '[]'::json)`;

// Direktori publik. Frontend menampilkan KAMAR (tipe kamar) sebagai kartu, bukan kos secara keseluruhan.
// Hanya kos aktif milik pemilik dengan langganan/trial yang masih berlaku.
router.get("/", wrap(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT k.id, k.nama, k.pulau, k.provinsi, k.kota, k.lokasi, k.jenis, k.alamat, k.deskripsi, k.peraturan,
           k.fasilitas_umum, k.icon, k.satuan_diizinkan, u.nama AS nama_pemilik,
           (SELECT COALESCE(json_object_agg(q.j, q.arr), '{}'::json) FROM (
              SELECT f.jenis AS j, json_agg(f.path ORDER BY f.urutan, f.id) AS arr FROM kos_foto f WHERE f.kos_id = k.id GROUP BY f.jenis) q) AS foto,
           (SELECT COALESCE(json_agg(x ORDER BY x.is_rekomendasi DESC, x.jumlah_disewa DESC, x.harga ASC), '[]'::json) FROM (
              SELECT t.id, t.nama, t.harga, t.harga_harian, t.harga_mingguan, t.harga_dp, t.harga_deposit,
                     t.fasilitas, t.detail_km, t.kapasitas, t.jenis_listrik, t.tarif_kwh,
                     ${tipeFoto("KAMAR")} AS foto_kamar, ${tipeFoto("DALAM")} AS foto_dalam, ${tipeFoto("DEPAN")} AS foto_depan,
                     (SELECT COUNT(*)::int FROM v_kamar_status s WHERE s.tipe_id = t.id AND s.tersedia) AS sisa_kamar,
                     (SELECT COUNT(*)::int FROM kontrak kt JOIN kamar km ON km.id = kt.kamar_id WHERE km.tipe_id = t.id) AS jumlah_disewa,
                     (SELECT COUNT(*)::int FROM kontrak kt JOIN kamar km ON km.id = kt.kamar_id WHERE km.tipe_id = t.id) >= 2 AS is_rekomendasi
              FROM tipe_kamar t
              WHERE t.kos_id = k.id AND EXISTS (SELECT 1 FROM kamar ka WHERE ka.tipe_id = t.id AND ka.is_active)) x) AS tipe
    FROM kos k JOIN users u ON u.id = k.pemilik_id
    WHERE k.is_active
      AND EXISTS (SELECT 1 FROM langganan l WHERE l.pemilik_id = k.pemilik_id AND l.aktif_sampai >= CURRENT_DATE)
    ORDER BY k.id`);
  res.json(rows);
}));

module.exports = router;
