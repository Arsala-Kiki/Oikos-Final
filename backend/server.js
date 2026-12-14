const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const express = require("express");
const rateLimit = require("express-rate-limit");
const { HttpError } = require("./utils");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error("JWT_SECRET belum diisi / terlalu pendek. Salin .env.example menjadi .env lalu isi nilainya.");
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));

// Melayani file HTML, CSS, dan JS dari folder public/
app.use(express.static(path.join(__dirname, "../public")));

// Foto properti & kamar yang diunggah pemilik (publik). Dokumen & berkas penyewa TIDAK ada di sini.
app.use("/media", express.static(path.join(__dirname, "uploads/media"), { maxAge: "7d", index: false }));

// URL khusus pendaftaran admin (frontend memetakannya ke #admin-register).
// Produksi: set ADMIN_REGISTER_ENABLED=false setelah admin pertama dibuat.
app.get("/admin-register", (req, res) => {
  if (process.env.ADMIN_REGISTER_ENABLED === "false") return res.status(404).send("Tidak ditemukan");
  res.sendFile(path.join(__dirname, "../public/index.html"));
});
app.use("/api/auth/register-admin", rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { message: "Terlalu banyak percobaan pendaftaran admin. Coba lagi nanti." } }));

app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 150, standardHeaders: true, legacyHeaders: false,
  message: { message: "Terlalu banyak permintaan, coba lagi beberapa menit lagi" } }));

app.use("/api/auth", require("./routes/auth"));
app.use("/api/kos", require("./routes/kos"));
app.use("/api/export", require("./routes/export")); // Export Excel & pratinjau view PostgreSQL
app.use("/api", require("./routes/owner"));
app.use("/api", require("./routes/properti"));
app.use("/api", require("./routes/peminat"));
app.use("/api", require("./routes/penyewa"));
app.use("/api", require("./routes/notifikasi"));
app.use("/api", require("./routes/subscription"));
app.use("/api", require("./routes/admin"));

app.use("/api", (req, res) => res.status(404).json({ message: "Endpoint tidak ditemukan" }));

// Penanganan error terpusat
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...err.extra });
  if (err.code === "22P02") return res.status(400).json({ message: "Parameter tidak valid" });
  if (err.code === "23505") return res.status(409).json({ message: "Data sudah ada (duplikat)" });
  if (err.code === "P0001") return res.status(400).json({ message: err.message }); // RAISE EXCEPTION dari trigger
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Format JSON tidak valid" });
  console.error(err);
  res.status(500).json({ message: "Terjadi kesalahan pada server" });
});

if (process.env.VERCEL !== "1") {
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
    require("./services/jobs").startScheduler();
  });
}

module.exports = app;
