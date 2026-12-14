const express = require("express");
const pool = require("../db");
const { tx } = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { wrap, fail, logAction, removeFiles } = require("../utils");
const { uploadFields, mediaUrl, deleteMediaUrl } = require("../upload");
const LOKASI = require("../data/lokasi.json");
const jobs = require("../services/jobs");

const router = express.Router();
router.use("/owner", auth, requireRole("PEMILIK"));

const SATUAN = ["HARI", "MINGGU", "BULAN"];
const REMINDER_SATUAN = ["JAM", "HARI", "MINGGU", "BULAN"];
const MAX_LANTAI = 20, MAX_PER_LANTAI = 45, MAX_ROOMS = 100;

async function ownKos(userId, kosId) {
  const r = await pool.query("SELECT * FROM kos WHERE id = $1 AND pemilik_id = $2", [kosId, userId]);
  if (!r.rows[0]) fail(404, "Kos tidak ditemukan");
  return r.rows[0];
}
const optMoney = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
const money = (v, label) => {
  const n = v === "" || v === undefined || v === null ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0) fail(400, `${label} tidak valid`);
  return Math.round(n);
};
function parseList(v) {
  if (Array.isArray(v)) return v;
  try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}
const cleanStrs = (arr, max = 30) =>
  [...new Set(arr.map((s) => String(s).trim()).filter((s) => s && s.length <= 40))].slice(0, max);

// ---------- INFORMASI KOS (Pengaturan Kos) ----------
router.get("/owner/kos", wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM kos WHERE pemilik_id = $1 ORDER BY id", [req.user.id]);
  res.json(rows);
}));

router.put("/owner/kos/:id", wrap(async (req, res) => {
  const cur = await ownKos(req.user.id, req.params.id);
  const b = req.body;
  const nama = b.nama !== undefined ? String(b.nama).trim() : cur.nama;
  const jenis = b.jenis ?? cur.jenis;
  const pulau = b.pulau ?? cur.pulau, provinsi = b.provinsi ?? cur.provinsi;
  const kota = b.kota !== undefined ? String(b.kota).trim() : cur.kota;
  if (nama.length < 3) fail(400, "Nama kos minimal 3 karakter");
  if (!["Putra", "Putri", "Campur"].includes(jenis)) fail(400, "Jenis kos tidak valid");
  if (!LOKASI[pulau] || !LOKASI[pulau][provinsi]) fail(400, "Pilih pulau dan provinsi yang valid");
  if (!kota || kota.length > 80) fail(400, "Kota/kabupaten wajib diisi");

  let satuan = cur.satuan_diizinkan;
  if (b.satuan_diizinkan !== undefined) {
    satuan = SATUAN.filter((s) => (b.satuan_diizinkan || []).includes(s));
    if (!satuan.length) fail(400, "Pilih minimal satu satuan sewa (Harian/Mingguan/Bulanan)");
  }
  const rn = b.reminder_nilai !== undefined ? Number(b.reminder_nilai) : cur.reminder_nilai;
  const rs = b.reminder_satuan ?? cur.reminder_satuan;
  if (!Number.isInteger(rn) || rn < 1 || rn > 1000) fail(400, "Angka pengingat harus bilangan bulat 1-1000");
  if (!REMINDER_SATUAN.includes(rs)) fail(400, "Satuan pengingat tidak valid");
  const cols = b.grid_cols !== undefined ? Number(b.grid_cols) : cur.grid_cols;
  if (!Number.isInteger(cols) || cols < 1 || cols > 3) fail(400, "Kolom per lantai 1 sampai 3");

  const r = await pool.query(
    `UPDATE kos SET nama=$2, jenis=$3, pulau=$4, provinsi=$5, kota=$6, lokasi=$6, alamat=$7, satuan_diizinkan=$8,
            reminder_nilai=$9, reminder_satuan=$10, grid_cols=$11 WHERE id=$1 RETURNING *`,
    [cur.id, nama, jenis, pulau, provinsi, kota, b.alamat !== undefined ? String(b.alamat).trim() || null : cur.alamat, satuan, rn, rs, cols]);
  await logAction(req.user.id, "UBAH_KOS", `kos #${cur.id}`, req);
  res.json(r.rows[0]);
}));

// Detail lengkap satu kos: tipe (+foto), kamar per lantai (+penghuni visual & kontrak aktif)
router.get("/owner/kos/:id", wrap(async (req, res) => {
  const kos = await ownKos(req.user.id, req.params.id);
  const foto = (j) => `COALESCE((SELECT json_agg(f.path ORDER BY f.urutan, f.id) FROM tipe_foto f WHERE f.tipe_id = t.id AND f.jenis = '${j}'), '[]'::json)`;
  const [tipe, kamar] = await Promise.all([
    pool.query(
      `SELECT t.*, ${foto("KAMAR")} AS foto_kamar, ${foto("DALAM")} AS foto_dalam, ${foto("DEPAN")} AS foto_depan,
              (SELECT COUNT(*)::int FROM kamar ka WHERE ka.tipe_id = t.id) AS jumlah_kamar
       FROM tipe_kamar t WHERE t.kos_id = $1 ORDER BY t.harga`, [kos.id]),
    pool.query(
      `SELECT ka.id, ka.no_kamar, ka.lantai, ka.is_active, ka.nonaktif_alasan, ka.tipe_id, t.nama AS nama_tipe,
              COALESCE((SELECT json_agg(json_build_object('g', kp.gender, 'age', kp.usia) ORDER BY kp.id)
                        FROM kamar_penghuni kp WHERE kp.kamar_id = ka.id), '[]'::json) AS occ,
              (SELECT json_build_object('kontrak_id', c.id, 'nama_penghuni', p.nama_penghuni, 'penghuni_id', p.id,
                        'no_wa', p.no_wa, 'jumlah_orang', c.jumlah_orang,
                        'tanggal_mulai', c.tanggal_mulai, 'tanggal_selesai', c.tanggal_selesai,
                        'lama_menetap', lm.lama_menetap, 'lama_bulan', lm.lama_bulan, 'sisa_hari_kontrak', lm.sisa_hari_kontrak)
                 FROM kontrak c JOIN penghuni p ON p.kontrak_id = c.id JOIN v_lama_menetap lm ON lm.kontrak_id = c.id
                WHERE c.kamar_id = ka.id AND c.status = 'AKTIF' LIMIT 1) AS kontrak
       FROM kamar ka LEFT JOIN tipe_kamar t ON t.id = ka.tipe_id
       WHERE ka.kos_id = $1 ORDER BY ka.lantai, ka.no_kamar`, [kos.id]),
  ]);
  res.json({ kos, tipe: tipe.rows, kamar: kamar.rows });
}));

// ---------- KAMAR ----------
router.put("/owner/kamar/:id", wrap(async (req, res) => {
  const ka = (await pool.query(
    "SELECT ka.* FROM kamar ka JOIN kos k ON k.id = ka.kos_id WHERE ka.id = $1 AND k.pemilik_id = $2", [req.params.id, req.user.id])).rows[0];
  if (!ka) fail(404, "Kamar tidak ditemukan");
  await tx(async (c) => {
    const b = req.body;
    if (b.tipe_id !== undefined) {
      const tid = b.tipe_id === null || b.tipe_id === "" ? null : Number(b.tipe_id);
      if (tid !== null && !(await c.query("SELECT 1 FROM tipe_kamar WHERE id = $1 AND kos_id = $2", [tid, ka.kos_id])).rowCount)
        fail(400, "Tipe kamar tidak valid");
      await c.query("UPDATE kamar SET tipe_id = $2 WHERE id = $1", [ka.id, tid]);
    }
    if (b.no_kamar !== undefined || b.lantai !== undefined) {
      const no = b.no_kamar !== undefined ? Number(b.no_kamar) : ka.no_kamar;
      const lt = b.lantai !== undefined ? Number(b.lantai) : ka.lantai;
      if (!Number.isInteger(no) || no < 1 || no > 9999) fail(400, "Nomor kamar 1-9999");
      if (!Number.isInteger(lt) || lt < 1 || lt > MAX_LANTAI) fail(400, `Lantai 1-${MAX_LANTAI}`);
      if (lt !== ka.lantai) {
        const n = (await c.query("SELECT COUNT(*)::int AS n FROM kamar WHERE kos_id = $1 AND lantai = $2", [ka.kos_id, lt])).rows[0].n;
        if (n >= MAX_PER_LANTAI) fail(400, `Lantai ${lt} sudah penuh (maks. ${MAX_PER_LANTAI} kamar)`);
      }
      await c.query("UPDATE kamar SET no_kamar = $2, lantai = $3 WHERE id = $1", [ka.id, no, lt]);
    }
    if (b.occupants !== undefined) {
      const occ = b.occupants;
      if (!Array.isArray(occ) || occ.length > 3) fail(400, "Satu kamar maksimal 3 penghuni");
      for (const p of occ) if (!["L", "P"].includes(p.g) || !["dewasa", "anak"].includes(p.age)) fail(400, "Data penghuni tidak valid");
      await c.query("DELETE FROM kamar_penghuni WHERE kamar_id = $1", [ka.id]);
      for (const p of occ) await c.query("INSERT INTO kamar_penghuni (kamar_id, gender, usia) VALUES ($1,$2,$3)", [ka.id, p.g, p.age]);
    }
  });
  res.json({ ok: true });
}));

router.delete("/owner/kamar/:id", wrap(async (req, res) => {
  const ka = (await pool.query(
    `SELECT ka.id, ka.no_kamar,
            EXISTS (SELECT 1 FROM kamar_penghuni WHERE kamar_id = ka.id) AS ada_penghuni,
            EXISTS (SELECT 1 FROM kontrak WHERE kamar_id = ka.id) AS ada_kontrak,
            EXISTS (SELECT 1 FROM peminat WHERE kamar_id = ka.id AND status IN ('DISETUJUI','DIKONFIRMASI')) AS direservasi
     FROM kamar ka JOIN kos k ON k.id = ka.kos_id WHERE ka.id = $1 AND k.pemilik_id = $2`, [req.params.id, req.user.id])).rows[0];
  if (!ka) fail(404, "Kamar tidak ditemukan");
  if (ka.ada_penghuni || ka.ada_kontrak || ka.direservasi) fail(409, `Kamar ${ka.no_kamar} masih berpenghuni / punya riwayat kontrak / sedang dipesan, tidak bisa dihapus`);
  await pool.query("DELETE FROM kamar WHERE id = $1", [ka.id]);
  res.json({ ok: true });
}));

router.post("/owner/kontrak/:id/akhiri", wrap(async (req, res) => {
  await tx(async (c) => {
    const k = (await c.query(
      `SELECT c.* FROM kontrak c JOIN kos ko ON ko.id = c.kos_id
       WHERE c.id = $1 AND ko.pemilik_id = $2 AND c.status = 'AKTIF' FOR UPDATE OF c`, [req.params.id, req.user.id])).rows[0];
    if (!k) fail(404, "Kontrak aktif tidak ditemukan");
    await c.query("UPDATE kontrak SET status = 'SELESAI' WHERE id = $1", [k.id]);
    await c.query("DELETE FROM kamar_penghuni WHERE kamar_id = $1", [k.kamar_id]);
    await c.query("UPDATE users SET role = 'PENCARI' WHERE id = $1 AND role = 'PENYEWA'", [k.penyewa_id]);
  });
  await logAction(req.user.id, "AKHIRI_KONTRAK", `kontrak #${req.params.id}`, req);
  res.json({ ok: true });
}));

// ---------- TIPE KAMAR (multipart: foto + daftar kamar) ----------
const tipeUpload = uploadFields([
  { name: "foto_kamar", maxCount: 3 }, { name: "foto_dalam", maxCount: 2 }, { name: "foto_depan", maxCount: 3 },
]);
const TIPE_FOTO = { foto_kamar: "KAMAR", foto_dalam: "DALAM", foto_depan: "DEPAN" };

function tipeBody(b) {
  const nama = String(b.nama || "").trim();
  const kapasitas = Number(b.kapasitas || 3);
  const harga = Number(b.harga);
  if (!nama) fail(400, "Nama tipe kamar wajib diisi");
  if (!Number.isFinite(harga) || harga < 0) fail(400, "Harga bulanan wajib diisi dengan benar");
  if (!Number.isInteger(kapasitas) || kapasitas < 1 || kapasitas > 3) fail(400, "Kapasitas 1 sampai 3 orang");
  const hh = optMoney(b.harga_harian), hm = optMoney(b.harga_mingguan);
  if ([hh, hm].some((v) => v !== null && (!Number.isFinite(v) || v < 0))) fail(400, "Harga harian/mingguan tidak valid");
  const jenis = b.jenis_listrik === "PASCABAYAR" ? "PASCABAYAR" : "TOKEN";
  const fasilitas = cleanStrs(parseList(b.fasilitas));
  const detail = fasilitas.includes("Kamar mandi dalam") ? cleanStrs(parseList(b.detail_km), 15) : [];
  return {
    nama, kapasitas, harga: Math.round(harga), hh, hm,
    dp: money(b.harga_dp, "DP"), deposit: money(b.harga_deposit, "Deposit"),
    jenis, tarif: jenis === "PASCABAYAR" ? money(b.tarif_kwh || 1500, "Tarif per kWh") : 1500,
    fasilitas, detail,
  };
}

function parseRooms(raw, required) {
  const rooms = parseList(raw).map((r) => ({ no_kamar: Number(r.no_kamar), lantai: Number(r.lantai) }));
  if (required && !rooms.length) fail(400, "Isi minimal 1 kamar (nomor dan lantai)");
  const seen = new Set();
  for (const r of rooms) {
    if (!Number.isInteger(r.no_kamar) || r.no_kamar < 1 || r.no_kamar > 9999) fail(400, "Nomor kamar harus angka 1-9999");
    if (!Number.isInteger(r.lantai) || r.lantai < 1 || r.lantai > MAX_LANTAI) fail(400, `Lantai harus 1-${MAX_LANTAI}`);
    if (seen.has(r.no_kamar)) fail(400, `Nomor kamar ${r.no_kamar} diisi lebih dari sekali`);
    seen.add(r.no_kamar);
  }
  return rooms;
}

async function insertRooms(c, kosId, tipeId, rooms) {
  if (!rooms.length) return;
  const dup = await c.query("SELECT no_kamar FROM kamar WHERE kos_id = $1 AND no_kamar = ANY($2::int[]) ORDER BY no_kamar", [kosId, rooms.map((r) => r.no_kamar)]);
  if (dup.rowCount) fail(409, `Nomor kamar ${dup.rows.map((r) => r.no_kamar).join(", ")} sudah dipakai di kos ini`);
  // trigger batas_kamar_kos menolak bila melewati 100 kamar/kos atau 45 kamar/lantai
  for (const r of rooms) await c.query("INSERT INTO kamar (kos_id, tipe_id, no_kamar, lantai) VALUES ($1,$2,$3,$4)", [kosId, tipeId, r.no_kamar, r.lantai]);
}

async function saveTipePhotos(c, tipeId, files, oldUrls) {
  for (const [field, jenis] of Object.entries(TIPE_FOTO)) {
    const list = files[field];
    if (!list || !list.length) continue;
    (await c.query("DELETE FROM tipe_foto WHERE tipe_id = $1 AND jenis = $2 RETURNING path", [tipeId, jenis])).rows.forEach((r) => oldUrls.push(r.path));
    for (let i = 0; i < list.length; i++)
      await c.query("INSERT INTO tipe_foto (tipe_id, jenis, path, urutan) VALUES ($1,$2,$3,$4)", [tipeId, jenis, mediaUrl(list[i]), i]);
  }
}

router.post("/owner/kos/:id/tipe", tipeUpload, wrap(async (req, res) => {
  const files = req.files || {};
  try {
    const kos = await ownKos(req.user.id, req.params.id);
    const t = tipeBody(req.body);
    const rooms = parseRooms(req.body.kamar, true);
    if (!files.foto_kamar || !files.foto_kamar.length) fail(400, "Foto kamar wajib diunggah (minimal 1, maks. 3)");
    if (!files.foto_depan || !files.foto_depan.length) fail(400, "Foto depan kamar wajib diunggah (minimal 1, maks. 3)");
    const tipe = await tx(async (c) => {
      const r = (await c.query(
        `INSERT INTO tipe_kamar (kos_id, nama, harga, harga_harian, harga_mingguan, harga_dp, harga_deposit, fasilitas, detail_km,
                                 kapasitas, jenis_listrik, tarif_kwh)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [kos.id, t.nama, t.harga, t.hh, t.hm, t.dp, t.deposit, t.fasilitas, t.detail, t.kapasitas, t.jenis, t.tarif])).rows[0];
      await insertRooms(c, kos.id, r.id, rooms);
      await saveTipePhotos(c, r.id, files, []);
      return r;
    });
    await logAction(req.user.id, "BUAT_TIPE_KAMAR", `${t.nama} (${rooms.length} kamar)`, req);
    res.status(201).json(tipe);
  } catch (err) { removeFiles(files); throw err; }
}));

router.put("/owner/tipe/:id", tipeUpload, wrap(async (req, res) => {
  const files = req.files || {};
  try {
    const cur = (await pool.query(
      "SELECT t.* FROM tipe_kamar t JOIN kos k ON k.id = t.kos_id WHERE t.id = $1 AND k.pemilik_id = $2", [req.params.id, req.user.id])).rows[0];
    if (!cur) fail(404, "Tipe kamar tidak ditemukan");
    const t = tipeBody(req.body);
    const rooms = parseRooms(req.body.kamar_baru, false); // kamar tambahan untuk tipe ini
    const oldUrls = [];
    const out = await tx(async (c) => {
      const r = (await c.query(
        `UPDATE tipe_kamar SET nama=$2, harga=$3, harga_harian=$4, harga_mingguan=$5, harga_dp=$6, harga_deposit=$7, fasilitas=$8,
                detail_km=$9, kapasitas=$10, jenis_listrik=$11, tarif_kwh=$12 WHERE id=$1 RETURNING *`,
        [cur.id, t.nama, t.harga, t.hh, t.hm, t.dp, t.deposit, t.fasilitas, t.detail, t.kapasitas, t.jenis, t.tarif])).rows[0];
      await insertRooms(c, cur.kos_id, cur.id, rooms);
      await saveTipePhotos(c, cur.id, files, oldUrls);
      return r;
    });
    oldUrls.forEach(deleteMediaUrl);
    res.json(out);
  } catch (err) { removeFiles(files); throw err; }
}));

router.delete("/owner/tipe/:id", wrap(async (req, res) => {
  const own = await pool.query(
    "SELECT t.id FROM tipe_kamar t JOIN kos k ON k.id = t.kos_id WHERE t.id = $1 AND k.pemilik_id = $2", [req.params.id, req.user.id]);
  if (!own.rowCount) fail(404, "Tipe kamar tidak ditemukan");
  const used = await pool.query("SELECT 1 FROM kamar WHERE tipe_id = $1 LIMIT 1", [req.params.id]);
  if (used.rowCount) fail(409, "Tipe ini masih memiliki kamar. Hapus kamar atau pindahkan ke tipe lain terlebih dahulu.");
  const old = await pool.query("DELETE FROM tipe_foto WHERE tipe_id = $1 RETURNING path", [req.params.id]);
  old.rows.forEach((r) => deleteMediaUrl(r.path));
  await pool.query("DELETE FROM tipe_kamar WHERE id = $1", [req.params.id]);
  res.json({ ok: true });
}));

// ---------- TAGIHAN, LISTRIK (token / pascabayar kWh) ----------
router.get("/owner/tagihan", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM v_data_tagihan WHERE pemilik_id = $1 AND ($2::int IS NULL OR kos_id = $2)
     ORDER BY periode DESC, lantai, no_kamar`, [req.user.id, req.query.kos_id ? Number(req.query.kos_id) : null]);
  res.json(rows);
}));

const numOrNull = (v, label) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) fail(400, `${label} tidak valid`);
  return Math.round(n * 10) / 10;
};

router.put("/owner/tagihan/:id", wrap(async (req, res) => {
  const b = req.body;
  const cur = (await pool.query(
    `SELECT t.*, tk.jenis_listrik, tk.tarif_kwh AS tarif_tipe
     FROM data_tagihan t JOIN kontrak c ON c.id = t.kontrak_id JOIN kos k ON k.id = c.kos_id
     JOIN kamar ka ON ka.id = c.kamar_id LEFT JOIN tipe_kamar tk ON tk.id = ka.tipe_id
     WHERE t.id = $1 AND k.pemilik_id = $2`, [req.params.id, req.user.id])).rows[0];
  if (!cur) fail(404, "Tagihan tidak ditemukan");
  const pasca = cur.jenis_listrik === "PASCABAYAR";

  let awal = cur.kwh_awal, akhir = cur.kwh_akhir, listrik = cur.biaya_listrik;
  const tarif = cur.tarif_kwh ?? cur.tarif_tipe ?? 0;
  if (b.kwh_awal !== undefined || b.kwh_akhir !== undefined) {
    if (!pasca) fail(400, "Kamar ini memakai listrik token, tidak ada pencatatan kWh");
    if (b.kwh_awal !== undefined) awal = numOrNull(b.kwh_awal, "kWh awal");
    if (b.kwh_akhir !== undefined) akhir = numOrNull(b.kwh_akhir, "kWh akhir");
    if (awal !== null && akhir !== null) {
      if (akhir < awal) fail(400, "kWh akhir tidak boleh lebih kecil dari kWh awal");
      listrik = Math.round((akhir - awal) * tarif); // biaya listrik = pemakaian x tarif per kWh
    }
  } else if (b.biaya_listrik !== undefined && !pasca) {
    listrik = money(b.biaya_listrik, "Biaya listrik");
  }
  const tambahan = b.biaya_tambahan !== undefined ? money(b.biaya_tambahan, "Biaya tambahan") : cur.biaya_tambahan;
  const status = b.status_pembayaran ?? cur.status_pembayaran;
  if (!["LUNAS", "BELUM_LUNAS"].includes(status)) fail(400, "Status pembayaran tidak valid");

  await pool.query(
    `UPDATE data_tagihan SET kwh_awal=$2, kwh_akhir=$3, tarif_kwh=$4, biaya_listrik=$5, biaya_tambahan=$6,
            status_pembayaran=$7::text,
            tanggal_bayar = CASE WHEN $7::text = 'LUNAS' THEN COALESCE(tanggal_bayar, CURRENT_DATE) ELSE NULL END
     WHERE id=$1`, [cur.id, awal, akhir, pasca ? tarif : null, listrik, tambahan, status]);
  await logAction(req.user.id, "UBAH_TAGIHAN", `tagihan #${cur.id}`, req);
  res.json({ ok: true, biaya_listrik: listrik });
}));

router.post("/owner/tagihan/generate", wrap(async (req, res) => {
  const kos = await ownKos(req.user.id, req.body.kos_id);
  res.json({ dibuat: await jobs.generateMonthlyInvoices(kos.id) });
}));

router.post("/owner/reminder/run", wrap(async (req, res) => res.json(await jobs.runReminders())));

// ---------- PESAN DARI ADMIN ----------
router.get("/owner/pesan", wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.kos_id, k.nama AS nama_kos, t.nama AS nama_tipe, p.jenis, p.pesan, p.batas_waktu, p.status, p.created_at
     FROM pesan_admin p JOIN kos k ON k.id = p.kos_id LEFT JOIN tipe_kamar t ON t.id = p.tipe_id
     WHERE k.pemilik_id = $1 AND p.status = 'TERBUKA' ORDER BY p.created_at DESC`, [req.user.id]);
  res.json(rows);
}));
router.post("/owner/pesan/:id/selesai", wrap(async (req, res) => {
  const r = await pool.query(
    `UPDATE pesan_admin p SET status = 'SELESAI', selesai_pada = NOW() FROM kos k
     WHERE p.id = $1 AND k.id = p.kos_id AND k.pemilik_id = $2 RETURNING p.id`, [req.params.id, req.user.id]);
  if (!r.rowCount) fail(404, "Pesan tidak ditemukan");
  res.json({ ok: true });
}));

module.exports = router;
