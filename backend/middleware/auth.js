const jwt = require("jsonwebtoken");
const pool = require("../db");
const { wrap, fail } = require("../utils");

const sign = (user) => jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: "7d" });

// Role selalu dibaca ulang dari database, sehingga perubahan peran
// (mis. PENCARI -> PENYEWA) langsung berlaku tanpa token baru.
const auth = wrap(async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) fail(401, "Silakan masuk terlebih dahulu");
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    fail(401, "Sesi tidak valid atau sudah berakhir");
  }
  const { rows } = await pool.query(
    "SELECT id, nama, no_wa, email, role, is_verified FROM users WHERE id = $1",
    [payload.sub]
  );
  if (!rows[0] || !rows[0].is_verified) fail(401, "Akun tidak ditemukan atau belum terverifikasi");
  req.user = rows[0];
  next();
});

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ message: "Anda tidak memiliki akses ke fitur ini" });

module.exports = { sign, auth, requireRole };
