const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const pool = require("../db");
const { tx } = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { HttpError, wrap, fail, EMAIL_RE, isValidWA, logAction, removeFiles, UPLOAD_DIR } = require("../utils");

const router = express.Router();

// ---------- Upload (bukti chat, bukti bayar, KTP, foto diri) ----------
const EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf" };
const storage = multer.diskStorage({
  destination(req, file, cb) {
    const dir = path.join(UPLOAD_DIR, new Date().toISOString().slice(0, 7));
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString("hex") + EXT[file.mimetype]),
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 4 },
  fileFilter: (req, file, cb) =>
    EXT[file.mimetype] ? cb(null, true) : cb(new Error("Format file harus JPG, PNG, WEBP, atau PDF (maks. 5 MB)")),
}).fields([
  { name: "bukti_chat", maxCount: 1 },
  { name: "bukti_bayar", maxCount: 1 },
  { name: "foto_ktp", maxCount: 1 },
  { name: "foto_diri", maxCount: 1 },
]);
const rel = (f) => path.relative(UPLOAD_DIR, f.path).split(path.sep).join("/");

// ---------- Onboarding: Pencari -> Penyewa Aktif ----------
router.post("/penyewa/onboarding", auth, requireRole("PENCARI"), (req, res, next) =>
  upload(req, res, (err) =>
    err
      ? next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Ukuran setiap file maksimal 5 MB" : err.message))
      : next()
  ),
  wrap(async (req, res) => {
    const files = req.files || {};
    try {
      const b = req.body;
      for (const f of ["bukti_chat", "bukti_bayar", "foto_ktp", "foto_diri"])
        if (!files[f]) fail(400, "Semua lampiran wajib diunggah (bukti chat, bukti bayar, foto KTP, foto diri)");

      const jumlah = Number(b.jumlah_orang);
      const durasi = Number(b.durasi_nilai);
      const satuan = String(b.durasi_satuan || "");
      const jk = b.jenis_kelamin === "P" ? "P" : "L";
      const mulai = /^\d{4}-\d{2}-\d{2}$/.test(b.tanggal_mulai || "") ? b.tanggal_mulai : null;
      const nama = String(b.nama_penghuni || "").trim();
      const nik = String(b.nik || "").trim();
      const ttl = String(b.tempat_tanggal_lahir || "").trim();
      const asal = String(b.asal || "").trim();
      const wa = String(b.no_wa || "").trim();
      const email = String(b.email || "").trim().toLowerCase();

      if (nama.length < 3) fail(400, "Nama penghuni minimal 3 karakter");
      if (!/^\d{16}$/.test(nik)) fail(400, "NIK harus 16 digit angka");
      if (!ttl || !asal) fail(400, "Tempat/tanggal lahir dan asal wajib diisi");
      if (!isValidWA(wa)) fail(400, "Nomor WhatsApp penghuni tidak valid");
      if (!EMAIL_RE.test(email)) fail(400, "Email penghuni tidak valid");
      if (!Number.isInteger(jumlah) || jumlah < 1 || jumlah > 3) fail(400, "Jumlah orang dalam kamar 1 sampai 3");
      if (!Number.isInteger(durasi) || durasi < 1 || durasi > 1000) fail(400, "Lama menetap tidak valid");

      const out = await tx(async (c) => {
        const pm = (await c.query(
          `SELECT p.id, p.kos_id, p.tipe_id, p.kamar_id, t.kapasitas, t.harga, t.harga_harian, t.harga_mingguan,
                  k.satuan_diizinkan, k.pemilik_id, k.nama AS nama_kos
           FROM peminat p JOIN tipe_kamar t ON t.id = p.tipe_id JOIN kos k ON k.id = p.kos_id
           WHERE p.id = $1 AND p.pencari_id = $2 AND p.status = 'DIKONFIRMASI' FOR UPDATE OF p`,
          [b.peminat_id, req.user.id])).rows[0];
        if (!pm || !pm.kamar_id) fail(409, "Pengajuan belum dikonfirmasi atau tidak valid");
        if (jumlah > Math.min(3, pm.kapasitas)) fail(400, `Tipe kamar ini maksimal ${Math.min(3, pm.kapasitas)} orang`);
        if (!pm.satuan_diizinkan.includes(satuan)) fail(400, "Satuan lama menetap tidak diizinkan oleh pemilik kos");
        if (mulai) {
          const ok = (await c.query("SELECT $1::date BETWEEN CURRENT_DATE AND CURRENT_DATE + 90 AS ok", [mulai])).rows[0].ok;
          if (!ok) fail(400, "Tanggal mulai harus antara hari ini dan 90 hari ke depan");
        }

        const harga =
          satuan === "BULAN" ? pm.harga
          : satuan === "MINGGU" ? pm.harga_mingguan ?? Math.round(pm.harga / 4)
          : pm.harga_harian ?? Math.round(pm.harga / 30);

        const k = (await c.query(
          `INSERT INTO kontrak (penyewa_id, peminat_id, kos_id, kamar_id, tipe_id, jumlah_orang, durasi_nilai,
                                durasi_satuan, harga_per_satuan, tanggal_mulai, tanggal_selesai, bukti_chat, bukti_bayar)
           VALUES ($1,$2,$3,$4,$5,$6,$7::int,$8::text,$9,COALESCE($10::date, CURRENT_DATE),
                   hitung_tanggal_selesai(COALESCE($10::date, CURRENT_DATE), $7::int, $8::text),$11,$12)
           RETURNING id, tanggal_mulai, tanggal_selesai`,
          [req.user.id, pm.id, pm.kos_id, pm.kamar_id, pm.tipe_id, jumlah, durasi, satuan, harga, mulai,
           rel(files.bukti_chat[0]), rel(files.bukti_bayar[0])])).rows[0];

        await c.query(
          `INSERT INTO penghuni (kontrak_id, user_id, nama_penghuni, nik, tempat_tanggal_lahir, asal, no_wa, email,
                                 jenis_kelamin, foto_ktp, foto_diri) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [k.id, req.user.id, nama, nik, ttl, asal, wa, email, jk, rel(files.foto_ktp[0]), rel(files.foto_diri[0])]);

        // Sinkronkan jumlah penghuni -> karakter pada SVG pintu kamar
        await c.query("DELETE FROM kamar_penghuni WHERE kamar_id = $1", [pm.kamar_id]);
        for (let i = 0; i < jumlah; i++)
          await c.query("INSERT INTO kamar_penghuni (kamar_id, gender, usia) VALUES ($1,$2,'dewasa')", [pm.kamar_id, jk]);

        // Tagihan pertama = pembayaran awal (bukti bayar sudah diunggah)
        const totalAwal = satuan === "BULAN" ? harga : harga * durasi;
        await c.query(
          `INSERT INTO data_tagihan (kontrak_id, periode, biaya_sewa, jatuh_tempo, status_pembayaran, tanggal_bayar)
           VALUES ($1, date_trunc('month', $2::date)::date, $3, $2::date, 'LUNAS', CURRENT_DATE)`,
          [k.id, k.tanggal_mulai, totalAwal]);

        await c.query("UPDATE peminat SET status = 'SELESAI', updated_at = NOW() WHERE id = $1", [pm.id]);
        await c.query("UPDATE users SET role = 'PENYEWA' WHERE id = $1", [req.user.id]);
        await c.query(
          "INSERT INTO notifikasi (user_id, kontrak_id, jenis, judul, pesan) VALUES ($1,$2,'PENGHUNI_BARU',$3,$4)",
          [pm.pemilik_id, k.id, "Penghuni baru", `${nama} resmi menempati kamar di ${pm.nama_kos}.`]);
        return k;
      });
      await logAction(req.user.id, "ONBOARDING_SELESAI", `kontrak #${out.id}`, req);
      res.status(201).json({ message: "Selamat datang di dashboard penyewa!", kontrak_id: out.id });
    } catch (err) {
      removeFiles(files);
      throw err;
    }
  })
);

// ---------- Dashboard Penyewa ----------
router.get("/penyewa/dashboard", auth, requireRole("PENYEWA"), wrap(async (req, res) => {
  const kontrak = (await pool.query(
    `SELECT c.id, c.jumlah_orang, c.durasi_nilai, c.durasi_satuan, c.harga_per_satuan,
            c.tanggal_mulai, c.tanggal_selesai, c.bukti_chat IS NOT NULL AS ada_bukti_chat, c.bukti_bayar IS NOT NULL AS ada_bukti_bayar,
            k.id AS kos_id, k.nama AS nama_kos, k.lokasi, k.alamat, k.peraturan, k.fasilitas_umum,
            t.nama AS nama_tipe, t.fasilitas, t.detail_km, t.jenis_listrik, t.tarif_kwh, t.harga_dp, t.harga_deposit,
            (SELECT f.path FROM tipe_foto f WHERE f.tipe_id = t.id AND f.jenis = 'KAMAR' ORDER BY f.urutan, f.id LIMIT 1) AS foto_kamar,
            ka.id AS kamar_id, ka.no_kamar, ka.lantai,
            ow.nama AS nama_pemilik, ow.no_wa AS wa_pemilik,
            lm.lama_menetap, lm.lama_bulan, lm.lama_sisa_hari, lm.hari_menetap, lm.sisa_hari_kontrak,
            (c.tanggal_selesai - c.tanggal_mulai) AS total_hari_kontrak
     FROM kontrak c
     JOIN kos k ON k.id = c.kos_id JOIN kamar ka ON ka.id = c.kamar_id
     LEFT JOIN tipe_kamar t ON t.id = c.tipe_id JOIN users ow ON ow.id = k.pemilik_id
     JOIN v_lama_menetap lm ON lm.kontrak_id = c.id
     WHERE c.penyewa_id = $1 AND c.status = 'AKTIF'`, [req.user.id])).rows[0];
  if (!kontrak) return res.json({ kontrak: null });

  const [occ, tagihan, penghuni] = await Promise.all([
    pool.query("SELECT gender AS g, usia AS age FROM kamar_penghuni WHERE kamar_id = $1 ORDER BY id", [kontrak.kamar_id]),
    pool.query(
      `SELECT id_tagihan, periode, biaya_sewa, jenis_listrik, kwh_awal, kwh_akhir, tarif_kwh, biaya_listrik,
              biaya_tambahan, total_tagihan, jatuh_tempo, status_pembayaran, tanggal_bayar
       FROM v_data_tagihan WHERE kontrak_id = $1 ORDER BY periode DESC`, [kontrak.id]),
    pool.query(
      `SELECT id, nama_penghuni, nik, tempat_tanggal_lahir, asal, no_wa, email,
              foto_ktp IS NOT NULL AS ada_ktp, foto_diri IS NOT NULL AS ada_diri
       FROM penghuni WHERE kontrak_id = $1`, [kontrak.id]),
  ]);
  res.json({ kontrak, occupants: occ.rows, tagihan: tagihan.rows, penghuni: penghuni.rows[0] || null });
}));

// ---------- Berkas (hanya penyewa terkait, pemilik kos, atau admin) ----------
router.get("/files/:jenis/:id/:field", auth, wrap(async (req, res) => {
  const { jenis, id, field } = req.params;
  let sql;
  if (jenis === "kontrak" && ["bukti_chat", "bukti_bayar"].includes(field))
    sql = `SELECT c.${field} AS f, c.penyewa_id, k.pemilik_id FROM kontrak c JOIN kos k ON k.id = c.kos_id WHERE c.id = $1`;
  else if (jenis === "penghuni" && ["foto_ktp", "foto_diri"].includes(field))
    sql = `SELECT p.${field} AS f, c.penyewa_id, k.pemilik_id FROM penghuni p JOIN kontrak c ON c.id = p.kontrak_id JOIN kos k ON k.id = c.kos_id WHERE p.id = $1`;
  else fail(404, "Berkas tidak ditemukan");

  const row = (await pool.query(sql, [id])).rows[0];
  if (!row || !row.f) fail(404, "Berkas tidak ditemukan");
  const u = req.user;
  if (!(u.role === "ADMIN" || u.id === row.penyewa_id || u.id === row.pemilik_id)) fail(403, "Tidak berhak mengakses berkas ini");
  const abs = path.resolve(UPLOAD_DIR, row.f);
  if (!abs.startsWith(UPLOAD_DIR)) fail(400, "Path tidak valid");
  res.set("Cache-Control", "private, max-age=0");
  res.sendFile(abs);
}));

module.exports = router;
