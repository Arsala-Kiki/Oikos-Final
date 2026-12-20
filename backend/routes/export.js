const express = require("express");
const ExcelJS = require("exceljs");
const pool = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { wrap, fail } = require("../utils");

const router = express.Router();

// Export & pratinjau hanya untuk Pemilik (kosnya sendiri) dan Admin.
// Revisi: laporan dibuat untuk SATU kos saja (parameter ?kos_id=), tidak digabung lintas kos.
router.use(auth, requireRole("PEMILIK", "ADMIN"));

const SHEET_VIEWS = {
  kamar: { label: "Data Kamar", view: "v_export_kamar" },
  penghuni: { label: "Data Penghuni", view: "v_export_penghuni" },
  tagihan: { label: "Tagihan & Listrik", view: "v_export_tagihan_listrik" },
  keuangan: { label: "Rekap Keuangan", view: "v_keuangan_bulanan" },
};

// Pastikan kos ada dan boleh diakses pengguna ini
async function resolveKos(req) {
  const kosId = Number(req.query.kos_id);
  if (!Number.isInteger(kosId)) fail(400, "Pilih satu kos terlebih dahulu (parameter kos_id)");
  const sql = req.user.role === "ADMIN"
    ? "SELECT id, nama FROM kos WHERE id = $1"
    : "SELECT id, nama FROM kos WHERE id = $1 AND pemilik_id = $2";
  const r = await pool.query(sql, req.user.role === "ADMIN" ? [kosId] : [kosId, req.user.id]);
  if (!r.rows[0]) fail(404, "Kos tidak ditemukan");
  return r.rows[0];
}

// Ambil rentang tanggal dari query ?from=YYYY-MM-DD&to=YYYY-MM-DD
function parseDateRange(req) {
  const from = req.query.from ? new Date(req.query.from + "T00:00:00") : null;
  const to = req.query.to ? new Date(req.query.to + "T23:59:59") : null;
  return {
    from: from && !isNaN(from) ? from : null,
    to: to && !isNaN(to) ? to : null,
  };
}

function getRowDate(row, view) {
  if (view === "v_export_penghuni") return row.tanggal_mulai || row.created_at;
  if (view === "v_export_tagihan_listrik") return row.periode || row.jatuh_tempo || row.tanggal_bayar;
  if (view === "v_keuangan_bulanan") return row.periode || row.bulan;
  return null; // v_export_kamar adalah status kamar saat ini
}

function toNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Ambil statistik sewa per kamar dari tabel kontrak (berapa kali disewa & rentang tanggal)
async function getKamarStats(kosId, range = {}) {
  const params = [kosId];
  let dateFilter = "";
  if (range.from) {
    params.push(range.from.toISOString().slice(0, 10));
    dateFilter += ` AND kt.tanggal_selesai >= $${params.length}`;
  }
  if (range.to) {
    params.push(range.to.toISOString().slice(0, 10));
    dateFilter += ` AND kt.tanggal_mulai <= $${params.length}`;
  }

  const sql = `
    SELECT
      k.no_kamar,
      k.lantai,
      COUNT(kt.id)::int AS jumlah_disewa,
      MIN(kt.tanggal_mulai) AS sewa_pertama,
      MAX(kt.tanggal_selesai) AS sewa_terakhir,
      STRING_AGG(
        TO_CHAR(kt.tanggal_mulai, 'YYYY-MM-DD') || ' s/d ' || TO_CHAR(kt.tanggal_selesai, 'YYYY-MM-DD'),
        ', ' ORDER BY kt.tanggal_mulai ASC
      ) AS riwayat_sewa
    FROM kamar k
    LEFT JOIN kontrak kt ON kt.kamar_id = k.id ${dateFilter}
    WHERE k.kos_id = $1
    GROUP BY k.no_kamar, k.lantai
  `;

  try {
    const r = await pool.query(sql, params);
    const map = {};
    for (const row of r.rows) {
      map[`${row.lantai}-${row.no_kamar}`] = row;
    }
    return map;
  } catch (err) {
    // Jika nama kolom di tabel kontrak berbeda, tetap lanjut tanpa error
    console.warn("Gagal mengambil riwayat sewa kamar:", err.message);
    return {};
  }
}

// Urutkan prioritas:
// 1. Kamar yang terisi
// 2. Kamar dengan tipe paling mahal
// 3. Kamar yang paling lama aktif
function sortRowsByPriority(rows, view) {
  return [...rows].sort((a, b) => {
    if (view === "v_export_kamar") {
      // 1. Kamar yang terisi duluan (terbanyak di atas)
      const aIsi = toNumber(a.jumlah_penghuni);
      const bIsi = toNumber(b.jumlah_penghuni);
      const aTerisi = aIsi > 0 ? 1 : 0;
      const bTerisi = bIsi > 0 ? 1 : 0;
      if (bTerisi !== aTerisi) return bTerisi - aTerisi;
      if (bIsi !== aIsi) return bIsi - aIsi;

      // 2. Tipe paling mahal duluan
      const hargaDiff = toNumber(b.harga_sewa_bulanan) - toNumber(a.harga_sewa_bulanan);
      if (hargaDiff !== 0) return hargaDiff;

      // 3. Paling lama aktif (tanggal sewa paling awal / riwayat paling lama)
      const aAktif = a.sewa_pertama ? new Date(a.sewa_pertama).getTime() : Infinity;
      const bAktif = b.sewa_pertama ? new Date(b.sewa_pertama).getTime() : Infinity;
      return aAktif - bAktif;
    }

    if (view === "v_export_penghuni") {
      // 1. Harga sewa paling mahal duluan
      const hargaDiff = toNumber(b.harga_sewa_bulanan) - toNumber(a.harga_sewa_bulanan);
      if (hargaDiff !== 0) return hargaDiff;
      // 2. Paling lama aktif (tanggal mulai paling awal)
      const aTgl = a.tanggal_mulai ? new Date(a.tanggal_mulai).getTime() : Infinity;
      const bTgl = b.tanggal_mulai ? new Date(b.tanggal_mulai).getTime() : Infinity;
      return aTgl - bTgl;
    }

    return 0;
  });
}

// Nama view berasal dari daftar putih di atas (bukan input pengguna).
async function fetchView(view, kosId, range = {}) {
  const result = await pool.query(`SELECT * FROM ${view} WHERE kos_id = $1`, [kosId]);
  let rows = result.rows.map(({ pemilik_id, kos_id, ...rest }) => rest);

  // Tambahkan keterangan berapa kali disewa & rentang tanggal pada Data Kamar
  if (view === "v_export_kamar") {
    const stats = await getKamarStats(kosId, range);
    rows = rows.map((row) => {
      const s = stats[`${row.lantai}-${row.no_kamar}`];
      return {
        ...row,
        jumlah_disewa: s ? s.jumlah_disewa : 0,
        riwayat_sewa: s && s.riwayat_sewa ? s.riwayat_sewa : "-",
        sewa_pertama: s ? s.sewa_pertama : null,
      };
    });
  }

  if (range.from || range.to) {
    rows = rows.filter((row) => {
      const raw = getRowDate(row, view);
      if (!raw) return true;
      const d = new Date(raw);
      if (isNaN(d)) return true;
      if (range.from && d < range.from) return false;
      if (range.to && d > range.to) return false;
      return true;
    });
  }

  const sorted = sortRowsByPriority(rows, view);
  // Hapus kolom bantu internal `sewa_pertama` agar tabel & Excel tetap rapi
  return view === "v_export_kamar"
    ? sorted.map(({ sewa_pertama, ...rest }) => rest)
    : sorted;
}

router.get("/preview/:sheet", wrap(async (req, res) => {
  const key = req.params.sheet;
  const target = SHEET_VIEWS[key];

  if (!target) {
    return res.status(400).json({ message: "Jenis data/sheet tidak dikenali" });
  }
  const kos = await resolveKos(req);
  const range = parseDateRange(req);

  try {
    const rows = await fetchView(target.view, kos.id, range);
    res.json({ sheet: key, label: target.label, view: target.view, kos: kos.nama, rows });
  } catch (err) {
    console.error(`Error saat mengambil preview ${target.view}:`, err);
    res.status(500).json({ message: `Gagal memuat data ${target.label}`, error: err.message });
  }
}));

router.get("/laporan", wrap(async (req, res) => {
  const kos = await resolveKos(req);
  const range = parseDateRange(req);
  try {
    const [kamar, penghuni, tagihan, keuangan] = await Promise.all([
      fetchView("v_export_kamar", kos.id, range),
      fetchView("v_export_penghuni", kos.id, range),
      fetchView("v_export_tagihan_listrik", kos.id, range),
      fetchView("v_keuangan_bulanan", kos.id, range),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Sistem Manajemen Kos";
    workbook.title = `Laporan ${kos.nama}`;
    workbook.created = new Date();

    const sheets = [
      { name: "Data Kamar", rows: kamar },
      { name: "Data Penghuni", rows: penghuni },
      { name: "Tagihan & Listrik", rows: tagihan },
      { name: "Rekap Keuangan", rows: keuangan },
    ];

    for (const { name, rows } of sheets) {
      const sheet = workbook.addWorksheet(name);

      if (rows.length > 0) {
        sheet.columns = Object.keys(rows[0]).map((key) => ({
          header: key,
          key,
          width: Math.max(key.length + 4, 16),
        }));
        sheet.addRows(rows);
        sheet.getRow(1).font = { bold: true };
      } else {
        sheet.addRow(["Tidak ada data"]);
      }
    }

    const slug = kos.nama.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "kos";
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="laporan_${slug}.xlsx"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error("Error saat export Excel:", err);
    if (!res.headersSent) res.status(500).json({ message: "Gagal membuat file Excel", error: err.message });
  }
}));

module.exports = router;
