const express = require("express");
const path = require("path");
const fs = require("fs");
const pool = require("../db");
const { tx } = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { wrap, fail, logAction, removeFiles, UPLOAD_DIR } = require("../utils");
const { uploadFields, mediaUrl, docRel, deleteMediaUrl } = require("../upload");
const LOKASI = require("../data/lokasi.json");

const router = express.Router();

const FAS_UMUM = ["Wi-Fi", "Dapur umum", "Jemuran umum", "Kulkas bersama", "Parkir Mobil", "Parkir Motor", "Gazebo", "Mushola", "CCTV", "Ruang tamu", "Laundry"];

// field upload -> jenis foto, batas jumlah, wajib saat membuat properti
const PHOTO_FIELDS = {
  p_depan: { jenis: "DEPAN", max: 1, req: 1, label: "depan" },
  p_kanan: { jenis: "KANAN", max: 1, req: 1, label: "samping kanan" },
  p_kiri: { jenis: "KIRI", max: 1, req: 1, label: "samping kiri" },
  p_parkir: { jenis: "PARKIR", max: 3, req: 1, label: "garasi/parkiran (minimal 1)" },
  p_lingkungan: { jenis: "LINGKUNGAN", max: 3, req: 1, label: "lingkungan kos (minimal 1)" },
  p_km_luar: { jenis: "KM_LUAR", max: 5, req: 0, label: "kamar mandi luar" },
};
const upload = uploadFields([
  ...Object.entries(PHOTO_FIELDS).map(([name, v]) => ({ name, maxCount: v.max })),
  { name: "dokumen", maxCount: 10 },
]);

const toArray = (v) => (Array.isArray(v) ? v : v === undefined || v === "" ? [] : [v]);
function parseList(v) {
  if (Array.isArray(v)) return v;
  try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}

// Validasi teks properti (dipakai saat buat & ubah)
function parseKosText(b) {
  const nama = String(b.nama || "").trim();
  const kota = String(b.kota || "").trim();
  const pulau = String(b.pulau || "").trim();
  const provinsi = String(b.provinsi || "").trim();
  const deskripsi = String(b.deskripsi || "").trim();
  const peraturan = String(b.peraturan || "").trim();
  if (nama.length < 3) fail(400, "Nama kos minimal 3 karakter");
  if (!["Putra", "Putri", "Campur"].includes(b.jenis)) fail(400, "Jenis kos tidak valid");
  if (!LOKASI[pulau] || !LOKASI[pulau][provinsi]) fail(400, "Pilih pulau dan provinsi yang valid");
  if (kota.length < 2 || kota.length > 80) fail(400, "Kota/kabupaten wajib diisi");
  if (deskripsi.length < 10) fail(400, "Deskripsi kos minimal 10 karakter");
  if (peraturan.length < 5) fail(400, "Peraturan kos wajib diisi");
  return {
    nama, jenis: b.jenis, pulau, provinsi, kota,
    alamat: String(b.alamat || "").trim() || null,
    deskripsi: deskripsi.slice(0, 3000), peraturan: peraturan.slice(0, 3000),
    fasilitas_umum: parseList(b.fasilitas_umum).filter((f) => FAS_UMUM.includes(f)),
  };
}

// Simpan foto: kategori yang dikirim menggantikan foto lama kategori tersebut
async function savePhotos(c, kosId, files, oldUrls) {
  for (const [field, cfg] of Object.entries(PHOTO_FIELDS)) {
    const list = files[field];
    if (!list || !list.length) continue;
    const old = await c.query("DELETE FROM kos_foto WHERE kos_id = $1 AND jenis = $2 RETURNING path", [kosId, cfg.jenis]);
    old.rows.forEach((r) => oldUrls.push(r.path));
    for (let i = 0; i < list.length; i++)
      await c.query("INSERT INTO kos_foto (kos_id, jenis, path, urutan) VALUES ($1,$2,$3,$4)", [kosId, cfg.jenis, mediaUrl(list[i]), i]);
  }
}
async function saveDocs(c, kosId, files, body) {
  const titles = toArray(body.dokumen_judul);
  const docs = files.dokumen || [];
  for (let i = 0; i < docs.length; i++) {
    const judul = String(titles[i] || docs[i].originalname || "Dokumen").trim().slice(0, 120);
    await c.query("INSERT INTO kos_dokumen (kos_id, judul, path) VALUES ($1,$2,$3)", [kosId, judul, docRel(docs[i])]);
  }
}

async function ownKosRow(userId, id) {
  const r = (await pool.query("SELECT * FROM kos WHERE id = $1 AND pemilik_id = $2", [id, userId])).rows[0];
  if (!r) fail(404, "Properti tidak ditemukan");
  return r;
}

router.get("/owner/properti", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT k.id, k.nama, k.jenis, k.pulau, k.provinsi, k.kota, k.alamat, k.deskripsi, k.peraturan, k.fasilitas_umum,
            k.is_active, k.nonaktif_alasan,
            (SELECT COALESCE(json_object_agg(j, arr), '{}'::json) FROM (
               SELECT f.jenis AS j, json_agg(f.path ORDER BY f.urutan, f.id) AS arr FROM kos_foto f WHERE f.kos_id = k.id GROUP BY f.jenis) q) AS foto,
            COALESCE((SELECT json_agg(json_build_object('id', d.id, 'judul', d.judul) ORDER BY d.id) FROM kos_dokumen d WHERE d.kos_id = k.id), '[]'::json) AS dokumen
     FROM kos k WHERE k.pemilik_id = $1 ORDER BY k.id`, [req.user.id]);
  res.json(rows);
}));

router.post("/owner/properti", auth, requireRole("PEMILIK"), upload, wrap(async (req, res) => {
  const files = req.files || {};
  try {
    const t = parseKosText(req.body);
    for (const [field, cfg] of Object.entries(PHOTO_FIELDS))
      if (cfg.req && !(files[field] && files[field].length >= cfg.req)) fail(400, `Foto ${cfg.label} wajib diunggah`);
    const oldUrls = [];
    const kos = await tx(async (c) => {
      const k = (await c.query(
        `INSERT INTO kos (pemilik_id, nama, lokasi, pulau, provinsi, kota, jenis, alamat, deskripsi, peraturan, fasilitas_umum)
         VALUES ($1,$2,$3,$4,$5,$3,$6,$7,$8,$9,$10) RETURNING *`,
        [req.user.id, t.nama, t.kota, t.pulau, t.provinsi, t.jenis, t.alamat, t.deskripsi, t.peraturan, t.fasilitas_umum])).rows[0];
      await savePhotos(c, k.id, files, oldUrls);
      await saveDocs(c, k.id, files, req.body);
      return k;
    });
    await logAction(req.user.id, "BUAT_PROPERTI", t.nama, req);
    res.status(201).json(kos);
  } catch (err) { removeFiles(files); throw err; }
}));

router.put("/owner/properti/:id", auth, requireRole("PEMILIK"), upload, wrap(async (req, res) => {
  const files = req.files || {};
  try {
    const cur = await ownKosRow(req.user.id, req.params.id);
    const t = parseKosText(req.body);
    const oldUrls = [];
    const kos = await tx(async (c) => {
      const k = (await c.query(
        `UPDATE kos SET nama=$2, lokasi=$3, kota=$3, pulau=$4, provinsi=$5, jenis=$6, alamat=$7, deskripsi=$8, peraturan=$9, fasilitas_umum=$10
         WHERE id=$1 RETURNING *`,
        [cur.id, t.nama, t.kota, t.pulau, t.provinsi, t.jenis, t.alamat, t.deskripsi, t.peraturan, t.fasilitas_umum])).rows[0];
      await savePhotos(c, k.id, files, oldUrls);
      await saveDocs(c, k.id, files, req.body);
      return k;
    });
    oldUrls.forEach(deleteMediaUrl);
    await logAction(req.user.id, "UBAH_PROPERTI", `kos #${kos.id}`, req);
    res.json(kos);
  } catch (err) { removeFiles(files); throw err; }
}));

router.delete("/owner/properti/:id/dokumen/:docId", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  const r = await pool.query(
    `DELETE FROM kos_dokumen d USING kos k WHERE d.id = $2 AND d.kos_id = $1 AND k.id = d.kos_id AND k.pemilik_id = $3 RETURNING d.path`,
    [req.params.id, req.params.docId, req.user.id]);
  if (!r.rowCount) fail(404, "Dokumen tidak ditemukan");
  fs.unlink(path.resolve(UPLOAD_DIR, r.rows[0].path), () => {});
  res.json({ ok: true });
}));

// Dokumen kos bersifat privat: hanya pemilik kos terkait dan admin
router.get("/dokumen/:id", auth, wrap(async (req, res) => {
  const row = (await pool.query(
    "SELECT d.path, k.pemilik_id FROM kos_dokumen d JOIN kos k ON k.id = d.kos_id WHERE d.id = $1", [req.params.id])).rows[0];
  if (!row) fail(404, "Dokumen tidak ditemukan");
  if (!(req.user.role === "ADMIN" || req.user.id === row.pemilik_id)) fail(403, "Tidak berhak mengakses dokumen ini");
  const abs = path.resolve(UPLOAD_DIR, row.path);
  if (!abs.startsWith(UPLOAD_DIR)) fail(400, "Path tidak valid");
  res.sendFile(abs);
}));

module.exports = router;
