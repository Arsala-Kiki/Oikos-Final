const express = require("express");
const pool = require("../db");
const { tx } = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { wrap, fail, normalizeWA, logAction } = require("../utils");

const router = express.Router();

// ---------------- PENCARI KOS ----------------
router.post("/peminat", auth, requireRole("PENCARI"), wrap(async (req, res) => {
  const kosId = Number(req.body.kos_id);
  const tipeId = Number(req.body.tipe_id);
  const keterangan = String(req.body.keterangan || "").trim().slice(0, 300) || null;
  const info = (await pool.query(
    `SELECT k.id AS kos_id, k.nama AS nama_kos, t.id AS tipe_id, t.nama AS nama_tipe,
            u.nama AS nama_pemilik, u.no_wa AS wa_pemilik, k.pemilik_id,
            (SELECT COUNT(*)::int FROM v_kamar_status s WHERE s.tipe_id = t.id AND s.tersedia) AS sisa
     FROM tipe_kamar t JOIN kos k ON k.id = t.kos_id JOIN users u ON u.id = k.pemilik_id
     WHERE t.id = $1 AND k.id = $2 AND k.is_active`, [tipeId, kosId])).rows[0];
  if (!info) fail(404, "Tipe kamar tidak ditemukan");
  if (info.sisa < 1) fail(409, "Maaf, kamar untuk tipe ini sudah penuh");

  const dup = await pool.query(
    "SELECT 1 FROM peminat WHERE pencari_id = $1 AND tipe_id = $2 AND status IN ('MENUNGGU_ACC','DISETUJUI','DIKONFIRMASI')",
    [req.user.id, tipeId]);
  if (dup.rowCount) fail(409, "Anda sudah mengajukan minat untuk tipe kamar ini");

  const ins = await pool.query(
    "INSERT INTO peminat (pencari_id, kos_id, tipe_id, keterangan) VALUES ($1,$2,$3,$4) RETURNING id",
    [req.user.id, kosId, tipeId, keterangan]);
  await pool.query(
    "INSERT INTO notifikasi (user_id, jenis, judul, pesan) VALUES ($1,'PEMINAT_BARU',$2,$3)",
    [info.pemilik_id, "Peminat baru", `${req.user.nama} berminat pada ${info.nama_tipe} di ${info.nama_kos}.`]);
  await logAction(req.user.id, "AJUKAN_MINAT", `${info.nama_kos} / ${info.nama_tipe}`, req);

  const pesan = `Halo ${info.nama_pemilik}, saya ${req.user.nama}. Saya tertarik menyewa kamar tipe ${info.nama_tipe} di ${info.nama_kos} (via Oikos). Apakah masih tersedia?`;
  const wa_url = `https://wa.me/${normalizeWA(info.wa_pemilik)}?text=${encodeURIComponent(pesan)}`;
  res.status(201).json({ id: ins.rows[0].id, wa_url });
}));

router.get("/peminat/saya", auth, requireRole("PENCARI"), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.status, p.keterangan, p.created_at, p.approved_at,
            k.id AS kos_id, k.nama AS nama_kos, k.lokasi, k.satuan_diizinkan,
            t.id AS tipe_id, t.nama AS nama_tipe, t.harga, t.harga_harian, t.harga_mingguan, t.kapasitas,
            ka.no_kamar, ka.lantai, ow.nama AS nama_pemilik
     FROM peminat p
     JOIN kos k ON k.id = p.kos_id
     JOIN tipe_kamar t ON t.id = p.tipe_id
     JOIN users ow ON ow.id = k.pemilik_id
     LEFT JOIN kamar ka ON ka.id = p.kamar_id
     WHERE p.pencari_id = $1 ORDER BY p.created_at DESC`, [req.user.id]);
  res.json(rows);
}));

// Konfirmasi "Ya, saya jadi menginap" (jadi=true) atau batal (jadi=false)
router.post("/peminat/:id/konfirmasi", auth, requireRole("PENCARI"), wrap(async (req, res) => {
  const jadi = req.body.jadi === true;
  const r = await pool.query(
    `UPDATE peminat SET status = $3, updated_at = NOW()
     WHERE id = $1 AND pencari_id = $2 AND status = 'DISETUJUI' RETURNING id, status`,
    [req.params.id, req.user.id, jadi ? "DIKONFIRMASI" : "DIBATALKAN"]);
  if (!r.rowCount) fail(409, "Pengajuan tidak dalam status disetujui");
  await logAction(req.user.id, jadi ? "KONFIRMASI_MENGINAP" : "BATAL_MENGINAP", `peminat #${req.params.id}`, req);
  res.json(r.rows[0]);
}));

router.post("/peminat/:id/batal", auth, requireRole("PENCARI"), wrap(async (req, res) => {
  const r = await pool.query(
    `UPDATE peminat SET status = 'DIBATALKAN', updated_at = NOW()
     WHERE id = $1 AND pencari_id = $2 AND status IN ('MENUNGGU_ACC','DISETUJUI','DIKONFIRMASI') RETURNING id`,
    [req.params.id, req.user.id]);
  if (!r.rowCount) fail(409, "Pengajuan tidak dapat dibatalkan");
  res.json({ ok: true });
}));

// ---------------- PEMILIK KOS ----------------
router.get("/owner/peminat", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.status, p.keterangan, p.created_at, p.kos_id,
            k.nama AS nama_kos, u.nama AS nama_pencari, u.no_wa AS wa_pencari, u.email AS email_pencari,
            t.nama AS nama_tipe, ka.no_kamar, ka.lantai,
            CASE WHEN p.status = 'MENUNGGU_ACC' THEN
              (SELECT COALESCE(json_agg(json_build_object('id', s.kamar_id, 'no', s.no_kamar, 'lantai', s.lantai) ORDER BY s.no_kamar), '[]'::json)
                 FROM v_kamar_status s WHERE s.tipe_id = p.tipe_id AND s.tersedia)
            ELSE '[]'::json END AS kamar_tersedia
     FROM peminat p
     JOIN kos k ON k.id = p.kos_id AND k.pemilik_id = $1
     JOIN users u ON u.id = p.pencari_id
     JOIN tipe_kamar t ON t.id = p.tipe_id
     LEFT JOIN kamar ka ON ka.id = p.kamar_id
     WHERE ($2::int IS NULL OR p.kos_id = $2)
     ORDER BY (p.status = 'MENUNGGU_ACC') DESC, p.created_at DESC`,
    [req.user.id, req.query.kos_id ? Number(req.query.kos_id) : null]);
  res.json(rows);
}));

router.post("/owner/peminat/:id/acc", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  const out = await tx(async (c) => {
    const p = (await c.query(
      `SELECT p.*, k.nama AS nama_kos FROM peminat p JOIN kos k ON k.id = p.kos_id
       WHERE p.id = $1 AND k.pemilik_id = $2 FOR UPDATE OF p`, [req.params.id, req.user.id])).rows[0];
    if (!p) fail(404, "Pengajuan tidak ditemukan");
    if (p.status !== "MENUNGGU_ACC") fail(409, "Pengajuan sudah diproses");

    let kamarId = req.body.kamar_id ? Number(req.body.kamar_id) : null;
    if (kamarId) await c.query("SELECT id FROM kamar WHERE id = $1 FOR UPDATE", [kamarId]);
    const free = (await c.query(
      `SELECT kamar_id FROM v_kamar_status WHERE tipe_id = $1 AND tersedia
         AND ($2::int IS NULL OR kamar_id = $2) ORDER BY no_kamar LIMIT 1`, [p.tipe_id, kamarId])).rows[0];
    if (!free) fail(409, "Tidak ada kamar kosong untuk tipe ini");
    kamarId = free.kamar_id;

    await c.query(
      "UPDATE peminat SET status = 'DISETUJUI', kamar_id = $2, approved_at = NOW(), updated_at = NOW() WHERE id = $1",
      [p.id, kamarId]);
    await c.query(
      "INSERT INTO notifikasi (user_id, jenis, judul, pesan) VALUES ($1,'MINAT_DISETUJUI',$2,$3)",
      [p.pencari_id, "Pengajuan disetujui", `Pemilik menyetujui pengajuan Anda di ${p.nama_kos}. Silakan konfirmasi di dashboard.`]);
    return { id: p.id, kamar_id: kamarId };
  });
  await logAction(req.user.id, "ACC_PEMINAT", `peminat #${req.params.id}`, req);
  res.json(out);
}));

router.post("/owner/peminat/:id/tolak", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  const r = await pool.query(
    `UPDATE peminat p SET status = 'DITOLAK', updated_at = NOW()
     FROM kos k WHERE p.id = $1 AND k.id = p.kos_id AND k.pemilik_id = $2
       AND p.status IN ('MENUNGGU_ACC','DISETUJUI') RETURNING p.id, p.pencari_id`, [req.params.id, req.user.id]);
  if (!r.rowCount) fail(409, "Pengajuan tidak dapat dibatalkan");
  await pool.query(
    "INSERT INTO notifikasi (user_id, jenis, judul, pesan) VALUES ($1,'MINAT_DITOLAK','Pengajuan tidak disetujui','Maaf, pemilik kos membatalkan/menolak pengajuan Anda.')",
    [r.rows[0].pencari_id]);
  await logAction(req.user.id, "TOLAK_PEMINAT", `peminat #${req.params.id}`, req);
  res.json({ ok: true });
}));

module.exports = router;
