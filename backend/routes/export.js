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

// Urutkan prioritas: 1. Kamar penuh/terisi, 2. Paling lama dihuni, 3. Tipe paling mahal
function sortRowsByPriority(rows, view) {
  return [...rows].sort((a, b) => {
    if (view === "v_export_kamar") {
      const aPenuh = toNumber(a.jumlah_penghuni) >= toNumber(a.kapasitas_maks) && toNumber(a.kapasitas_maks) > 0 ? 1 : 0;
      const bPenuh = toNumber(b.jumlah_penghuni) >= toNumber(b.kapasitas_maks) && toNumber(b.kapasitas_maks) > 0 ? 1 : 0;
      if (bPenuh !== aPenuh) return bPenuh - aPenuh;

      const aIsi = toNumber(a.jumlah_penghuni);
      const bIsi = toNumber(b.jumlah_penghuni);
      if (bIsi !== aIsi) return bIsi - aIsi;

      return toNumber(b.harga_sewa_bulanan) - toNumber(a.harga_sewa_bulanan);
    }

    if (view === "v_export_penghuni") {
      const aTgl = a.tanggal_mulai ? new Date(a.tanggal_mulai).getTime() : Infinity;
      const bTgl = b.tanggal_mulai ? new Date(b.tanggal_mulai).getTime() : Infinity;
      if (aTgl !== bTgl) return aTgl - bTgl;
      return toNumber(b.harga_sewa_bulanan) - toNumber(a.harga_sewa_bulanan);
    }

    return 0;
  });
}

// Nama view berasal dari daftar putih di atas (bukan input pengguna).
async function fetchView(view, kosId, range = {}) {
  const result = await pool.query(`SELECT * FROM ${view} WHERE kos_id = $1`, [kosId]);
  let rows = result.rows.map(({ pemilik_id, kos_id, ...rest }) => rest);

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

  return sortRowsByPriority(rows, view);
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
