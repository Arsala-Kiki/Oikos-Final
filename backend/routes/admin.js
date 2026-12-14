const express = require("express");
const pool = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { wrap, fail, logAction } = require("../utils");

const router = express.Router();
router.use("/admin", auth, requireRole("ADMIN"));

const STATUS_LANGGANAN = `CASE WHEN l.aktif_sampai >= CURRENT_DATE THEN (CASE WHEN l.mode = 'TRIAL' THEN 'TRIAL' ELSE 'AKTIF' END) ELSE 'NONAKTIF' END`;

router.get("/admin/summary", wrap(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT (SELECT COUNT(*)::int FROM users) AS total_user,
           (SELECT COUNT(*)::int FROM users WHERE role = 'PEMILIK') AS pemilik,
           (SELECT COUNT(*)::int FROM users WHERE role IN ('PENCARI','PENYEWA')) AS pencari_penyewa,
           (SELECT COUNT(*)::int FROM kos) AS total_kos,
           (SELECT COUNT(*)::int FROM kos WHERE NOT is_active) AS kos_nonaktif,
           (SELECT COUNT(*)::int FROM kontrak WHERE status = 'AKTIF') AS kontrak_aktif,
           (SELECT COUNT(*)::int FROM pesan_admin WHERE status = 'TERBUKA') AS pesan_terbuka,
           (SELECT COUNT(*)::int FROM peminat WHERE status = 'MENUNGGU_ACC') AS peminat_menunggu,
           (SELECT COALESCE(SUM(gross_amount), 0) FROM pembayaran_langganan WHERE status = 'SETTLEMENT') AS pendapatan_langganan`);
  res.json(rows[0]);
}));

router.get("/admin/users", wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT id, nama, email, no_wa, role, is_verified, created_at FROM users ORDER BY id");
  res.json(rows);
}));

// Daftar kos untuk pemantauan (kolom `id` dipakai tombol aksi di UI)
router.get("/admin/kos", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT k.id, k.nama, k.kota, k.jenis, u.nama AS pemilik,
            CASE WHEN k.is_active THEN 'AKTIF' ELSE 'NONAKTIF' END AS status_kos,
            (SELECT COUNT(*)::int FROM tipe_kamar WHERE kos_id = k.id) AS tipe,
            (SELECT COUNT(*)::int FROM kamar WHERE kos_id = k.id) AS kamar,
            (SELECT COUNT(*)::int FROM kamar WHERE kos_id = k.id AND NOT is_active) AS kamar_nonaktif,
            (SELECT COUNT(*)::int FROM peminat WHERE kos_id = k.id AND status = 'MENUNGGU_ACC') AS peminat_menunggu,
            (SELECT COUNT(*)::int FROM pesan_admin WHERE kos_id = k.id AND status = 'TERBUKA') AS pesan_terbuka,
            COALESCE(${STATUS_LANGGANAN}, 'NONAKTIF') AS langganan, l.aktif_sampai, k.nonaktif_alasan
     FROM kos k JOIN users u ON u.id = k.pemilik_id LEFT JOIN langganan l ON l.pemilik_id = k.pemilik_id ORDER BY k.id`);
  res.json(rows);
}));

// Detail satu kos: info, foto, dokumen, tipe, kamar per lantai, pesan
router.get("/admin/kos/:id", wrap(async (req, res) => {
  const kos = (await pool.query(
    `SELECT k.*, u.nama AS nama_pemilik, u.no_wa AS wa_pemilik, u.email AS email_pemilik,
            COALESCE(${STATUS_LANGGANAN}, 'NONAKTIF') AS langganan, l.aktif_sampai
     FROM kos k JOIN users u ON u.id = k.pemilik_id LEFT JOIN langganan l ON l.pemilik_id = k.pemilik_id WHERE k.id = $1`, [req.params.id])).rows[0];
  if (!kos) fail(404, "Kos tidak ditemukan");
  const [foto, dokumen, tipe, kamar, pesan, peminat] = await Promise.all([
    pool.query("SELECT jenis, path FROM kos_foto WHERE kos_id = $1 ORDER BY jenis, urutan", [kos.id]),
    pool.query("SELECT id, judul FROM kos_dokumen WHERE kos_id = $1 ORDER BY id", [kos.id]),
    pool.query(
      `SELECT t.id, t.nama, t.harga, t.harga_dp, t.harga_deposit, t.jenis_listrik, t.kapasitas, t.fasilitas,
              (SELECT COUNT(*)::int FROM kamar WHERE tipe_id = t.id) AS jumlah_kamar,
              COALESCE((SELECT json_agg(f.path ORDER BY f.urutan) FROM tipe_foto f WHERE f.tipe_id = t.id AND f.jenis = 'KAMAR'), '[]'::json) AS foto_kamar
       FROM tipe_kamar t WHERE t.kos_id = $1 ORDER BY t.id`, [kos.id]),
    pool.query(
      `SELECT ka.id, ka.lantai, ka.no_kamar, ka.is_active, ka.nonaktif_alasan, ka.tipe_id, t.nama AS nama_tipe, s.jumlah_penghuni
       FROM kamar ka LEFT JOIN tipe_kamar t ON t.id = ka.tipe_id JOIN v_kamar_status s ON s.kamar_id = ka.id
       WHERE ka.kos_id = $1 ORDER BY ka.lantai, ka.no_kamar`, [kos.id]),
    pool.query("SELECT id, jenis, pesan, batas_waktu, status, created_at FROM pesan_admin WHERE kos_id = $1 ORDER BY id DESC LIMIT 20", [kos.id]),
    pool.query(
      `SELECT p.id, u.nama AS pencari, t.nama AS tipe, p.created_at, (CURRENT_DATE - p.created_at::date) AS hari_menunggu
       FROM peminat p JOIN users u ON u.id = p.pencari_id JOIN tipe_kamar t ON t.id = p.tipe_id
       WHERE p.kos_id = $1 AND p.status = 'MENUNGGU_ACC' ORDER BY p.created_at`, [kos.id]),
  ]);
  res.json({ kos, foto: foto.rows, dokumen: dokumen.rows, tipe: tipe.rows, kamar: kamar.rows, pesan: pesan.rows, peminat: peminat.rows });
}));

// Pesan / teguran ke pemilik (jika tidak diperbaiki sebelum batas waktu, kos/kamar dapat dinonaktifkan)
router.post("/admin/kos/:id/pesan", wrap(async (req, res) => {
  const kos = (await pool.query("SELECT id, nama, pemilik_id FROM kos WHERE id = $1", [req.params.id])).rows[0];
  if (!kos) fail(404, "Kos tidak ditemukan");
  const pesan = String(req.body.pesan || "").trim();
  const jenis = ["KETIDAKSESUAIAN", "TEGURAN_PEMINAT", "INFO"].includes(req.body.jenis) ? req.body.jenis : "KETIDAKSESUAIAN";
  const hari = req.body.batas_hari === "" || req.body.batas_hari === undefined ? null : Number(req.body.batas_hari);
  if (pesan.length < 10) fail(400, "Pesan minimal 10 karakter");
  if (hari !== null && (!Number.isInteger(hari) || hari < 1 || hari > 90)) fail(400, "Batas waktu 1-90 hari");
  const tipeId = req.body.tipe_id ? Number(req.body.tipe_id) : null;
  await pool.query(
    `INSERT INTO pesan_admin (kos_id, tipe_id, admin_id, jenis, pesan, batas_waktu)
     VALUES ($1,$2,$3,$4,$5, CASE WHEN $6::int IS NULL THEN NULL ELSE NOW() + make_interval(days => $6::int) END)`,
    [kos.id, tipeId, req.user.id, jenis, pesan, hari]);
  await pool.query(
    "INSERT INTO notifikasi (user_id, jenis, judul, pesan) VALUES ($1,'PESAN_ADMIN',$2,$3)",
    [kos.pemilik_id, `Pesan dari admin: ${kos.nama}`,
     pesan + (hari ? ` (mohon diperbaiki dalam ${hari} hari, jika tidak kos/kamar dapat dinonaktifkan)` : "")]);
  await logAction(req.user.id, "ADMIN_PESAN", `kos #${kos.id} (${jenis})`, req);
  res.status(201).json({ ok: true });
}));

const alasanWajib = (b) => {
  const a = String(b.alasan || "").trim();
  if (a.length < 5) fail(400, "Alasan nonaktif wajib diisi (minimal 5 karakter)");
  return a.slice(0, 500);
};

router.post("/admin/kos/:id/nonaktif", wrap(async (req, res) => {
  const alasan = alasanWajib(req.body);
  const r = await pool.query(
    `UPDATE kos SET is_active = FALSE, nonaktif_alasan = $2, nonaktif_oleh = 'ADMIN', nonaktif_pada = NOW()
     WHERE id = $1 RETURNING pemilik_id, nama`, [req.params.id, alasan]);
  if (!r.rowCount) fail(404, "Kos tidak ditemukan");
  await pool.query("INSERT INTO notifikasi (user_id, jenis, judul, pesan) VALUES ($1,'KOS_NONAKTIF',$2,$3)",
    [r.rows[0].pemilik_id, `Kos dinonaktifkan: ${r.rows[0].nama}`, alasan]);
  await logAction(req.user.id, "ADMIN_NONAKTIF_KOS", `kos #${req.params.id}: ${alasan}`, req);
  res.json({ ok: true });
}));
router.post("/admin/kos/:id/aktif", wrap(async (req, res) => {
  const r = await pool.query(
    `UPDATE kos SET is_active = TRUE, nonaktif_alasan = NULL, nonaktif_oleh = NULL, nonaktif_pada = NULL
     WHERE id = $1 RETURNING pemilik_id, nama`, [req.params.id]);
  if (!r.rowCount) fail(404, "Kos tidak ditemukan");
  await pool.query("INSERT INTO notifikasi (user_id, jenis, judul, pesan) VALUES ($1,'KOS_AKTIF',$2,'Kos Anda telah diaktifkan kembali oleh admin.')",
    [r.rows[0].pemilik_id, `Kos diaktifkan: ${r.rows[0].nama}`]);
  await logAction(req.user.id, "ADMIN_AKTIF_KOS", `kos #${req.params.id}`, req);
  res.json({ ok: true });
}));

// Nonaktif/aktif satu kamar, atau seluruh kamar satu tipe
router.post("/admin/kamar/:id/:aksi(nonaktif|aktif)", wrap(async (req, res) => {
  const off = req.params.aksi === "nonaktif";
  const alasan = off ? alasanWajib(req.body) : null;
  const r = await pool.query("UPDATE kamar SET is_active = $2, nonaktif_alasan = $3 WHERE id = $1 RETURNING kos_id, no_kamar", [req.params.id, !off, alasan]);
  if (!r.rowCount) fail(404, "Kamar tidak ditemukan");
  await logAction(req.user.id, off ? "ADMIN_NONAKTIF_KAMAR" : "ADMIN_AKTIF_KAMAR", `kamar ${r.rows[0].no_kamar} kos #${r.rows[0].kos_id}${alasan ? ": " + alasan : ""}`, req);
  res.json({ ok: true });
}));
router.post("/admin/tipe/:id/:aksi(nonaktif|aktif)", wrap(async (req, res) => {
  const off = req.params.aksi === "nonaktif";
  const alasan = off ? alasanWajib(req.body) : null;
  const r = await pool.query("UPDATE kamar SET is_active = $2, nonaktif_alasan = $3 WHERE tipe_id = $1", [req.params.id, !off, alasan]);
  await logAction(req.user.id, off ? "ADMIN_NONAKTIF_TIPE" : "ADMIN_AKTIF_TIPE", `tipe #${req.params.id} (${r.rowCount} kamar)`, req);
  res.json({ ok: true, kamar: r.rowCount });
}));

// Peminat yang belum direspon pemilik (untuk teguran)
router.get("/admin/peminat-menunggu", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT k.id AS kos_id, k.nama AS kos, u.nama AS pemilik, COUNT(*)::int AS jumlah_peminat,
            MIN(p.created_at) AS terlama, (CURRENT_DATE - MIN(p.created_at)::date) AS hari_menunggu
     FROM peminat p JOIN kos k ON k.id = p.kos_id JOIN users u ON u.id = k.pemilik_id
     WHERE p.status = 'MENUNGGU_ACC' GROUP BY k.id, k.nama, u.nama ORDER BY hari_menunggu DESC`);
  res.json(rows);
}));

router.get("/admin/pesan", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, k.nama AS kos, p.jenis, p.pesan, p.batas_waktu, p.status, p.created_at
     FROM pesan_admin p JOIN kos k ON k.id = p.kos_id ORDER BY p.id DESC LIMIT 200`);
  res.json(rows);
}));

router.get("/admin/langganan", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.order_id, u.nama AS pemilik, p.gross_amount AS nominal, p.status, p.created_at, p.paid_at
     FROM pembayaran_langganan p JOIN users u ON u.id = p.pemilik_id ORDER BY p.id DESC LIMIT 200`);
  res.json(rows);
}));

router.get("/admin/log", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.id, l.created_at, COALESCE(u.nama, '-') AS pengguna, l.aksi, l.detail, l.ip
     FROM log_sistem l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 200`);
  res.json(rows);
}));

module.exports = router;
