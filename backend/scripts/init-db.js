// Pakai: node backend/scripts/init-db.js [--reset] [--seed] [--dummy-foto]
const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.join(__dirname, "../../.env") });
const pool = require("../db");

(async () => {
  const args = process.argv.slice(2);
  const sql = (f) => fs.readFileSync(path.join(__dirname, "../sql", f), "utf8");
  try {
    if (args.includes("--reset")) {
      console.log("Menghapus seluruh isi schema public ...");
      await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    }
    console.log("Membuat tabel, fungsi, dan view (schema.sql) ...");
    await pool.query(sql("schema.sql"));
    if (args.includes("--seed")) {
      const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM users");
      if (rows[0].n > 0) console.log("Tabel users sudah berisi data, seed dilewati. Gunakan `npm run db:reset` untuk mengulang dari nol.");
      else {
        console.log("Memuat data contoh (seed.sql) ...");
        await pool.query(sql("seed.sql"));
      }
    }
    if (args.includes("--dummy-foto")) {
      console.log("Menambahkan foto dummy untuk kos/tipe yang belum punya foto ...");
      await pool.query(sql("dummy_foto.sql"));
    }
    console.log("Selesai.");
  } catch (err) {
    console.error("Gagal:", err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
