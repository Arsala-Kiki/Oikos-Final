const express = require("express");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const pool = require("../db");
const captcha = require("../services/captcha");
const { sendMail } = require("../mailer");
const { sign, auth } = require("../middleware/auth");
const { wrap, fail, EMAIL_RE, isValidWA, logAction } = require("../utils");

const router = express.Router();
const RESEND_COOLDOWN_SEC = 60;
const MAX_OTP_ATTEMPTS = 5;
const otpTtlMin = () => Number(process.env.OTP_TTL_MIN || 10);

const otpHash = (userId, code) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET).update(`${userId}:${code}`).digest("hex");

const publicUser = (u) => ({ id: u.id, nama: u.nama, email: u.email, no_wa: u.no_wa, role: u.role });

async function issueOtp(user) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const ttl = otpTtlMin();
  await pool.query("DELETE FROM otp_codes WHERE user_id = $1", [user.id]);
  await pool.query(
    "INSERT INTO otp_codes (user_id, code_hash, expires_at) VALUES ($1, $2, NOW() + make_interval(mins => $3))",
    [user.id, otpHash(user.id, code), ttl]
  );
  await sendMail({
    to: user.email,
    subject: `Kode OTP Oikos: ${code}`,
    text: `Halo ${user.nama},\n\nKode verifikasi Oikos Anda: ${code}\nBerlaku ${ttl} menit. Jangan bagikan kode ini kepada siapa pun.`,
    html: `<p>Halo <b>${user.nama.replace(/[<>&]/g, "")}</b>,</p><p>Kode verifikasi Oikos Anda:</p><p style="font-size:28px;letter-spacing:6px"><b>${code}</b></p><p>Berlaku ${ttl} menit. Jangan bagikan kode ini kepada siapa pun.</p>`,
  });
  return ttl * 60;
}

function validateRegistration(b, { admin }) {
  const nama = String(b.nama || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const no_wa = String(b.no_wa || "").trim();
  const password = String(b.password || "");
  if (nama.length < 3) fail(400, "Nama lengkap minimal 3 karakter");
  if (!isValidWA(no_wa)) fail(400, "Nomor WhatsApp tidak valid (contoh: 081234567890)");
  if (!EMAIL_RE.test(email)) fail(400, "Format email tidak valid");
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))
    fail(400, "Password minimal 8 karakter dan mengandung huruf serta angka");
  if (password !== b.konfirmasi_password) fail(400, "Konfirmasi password tidak sama");

  if (admin) {
    const expected = process.env.ADMIN_INVITE_CODE || "";
    const given = String(b.kode_admin || "");
    const a = Buffer.from(given);
    const e = Buffer.from(expected);
    const ok = expected && a.length === e.length && crypto.timingSafeEqual(a, e);
    if (!ok) fail(403, "Kode rahasia admin salah atau kosong");
  }
  if (!captcha.verify(b.captcha_id, b.captcha_text))
    fail(400, "CAPTCHA salah atau kedaluwarsa. Silakan coba lagi.");
  return { nama, email, no_wa, password };
}

async function createPendingUser({ nama, email, no_wa, password }, role) {
  const hash = await bcrypt.hash(password, 10);
  // Email yang belum terverifikasi boleh mendaftar ulang; yang sudah verifikasi ditolak.
  const { rows } = await pool.query(
    `INSERT INTO users (nama, no_wa, email, password_hash, role, is_verified)
     VALUES ($1,$2,$3,$4,$5,FALSE)
     ON CONFLICT (email) DO UPDATE
       SET nama = EXCLUDED.nama, no_wa = EXCLUDED.no_wa, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role
       WHERE users.is_verified = FALSE
     RETURNING id, nama, email`,
    [nama, no_wa, email, hash, role]
  );
  if (!rows[0]) fail(409, "Email sudah terdaftar. Silakan masuk.");
  return rows[0];
}

router.get("/captcha", (req, res) => res.json(captcha.create()));

router.post("/register", wrap(async (req, res) => {
  const role = req.body.role;
  if (!["PEMILIK", "PENCARI"].includes(role)) fail(400, "Pilih peran: Pemilik Kos atau Penyewa Kos (Pencari Kos)");
  const data = validateRegistration(req.body, { admin: false });
  const user = await createPendingUser(data, role);
  const expires = await issueOtp(user);
  await logAction(user.id, "REGISTER", `Pendaftaran ${role}`, req);
  res.status(201).json({ message: "Kode OTP telah dikirim ke email Anda", email: user.email, expires_in: expires, resend_in: RESEND_COOLDOWN_SEC });
}));

// Route khusus Admin: kode rahasia hanya divalidasi di server
router.post("/register-admin", wrap(async (req, res) => {
  // Produksi: set ADMIN_REGISTER_ENABLED=false setelah admin pertama dibuat
  if (process.env.ADMIN_REGISTER_ENABLED === "false") fail(404, "Tidak ditemukan");
  const data = validateRegistration(req.body, { admin: true });
  const user = await createPendingUser(data, "ADMIN");
  const expires = await issueOtp(user);
  await logAction(user.id, "REGISTER_ADMIN", "Pendaftaran admin dengan kode valid", req);
  res.status(201).json({ message: "Kode OTP telah dikirim ke email Anda", email: user.email, expires_in: expires, resend_in: RESEND_COOLDOWN_SEC });
}));

router.post("/verify-otp", wrap(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const kode = String(req.body.kode || "").trim();
  if (!/^\d{6}$/.test(kode)) fail(400, "Kode OTP harus 6 digit angka");
  const u = (await pool.query("SELECT id, role, is_verified FROM users WHERE email = $1", [email])).rows[0];
  if (!u) fail(404, "Akun tidak ditemukan");
  if (u.is_verified) return res.json({ message: "Akun sudah terverifikasi. Silakan masuk." });

  const otp = (await pool.query("SELECT * FROM otp_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1", [u.id])).rows[0];
  if (!otp) fail(400, "Kode OTP belum dikirim. Klik kirim ulang OTP.");
  if (otp.attempts >= MAX_OTP_ATTEMPTS) fail(429, "Terlalu banyak percobaan. Silakan kirim ulang OTP.");
  if (new Date(otp.expires_at) < new Date()) fail(400, "Kode OTP sudah kedaluwarsa. Silakan kirim ulang.");

  const given = Buffer.from(otpHash(u.id, kode));
  const real = Buffer.from(otp.code_hash);
  if (!(given.length === real.length && crypto.timingSafeEqual(given, real))) {
    await pool.query("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1", [otp.id]);
    fail(400, "Kode OTP salah");
  }
  await pool.query("UPDATE users SET is_verified = TRUE WHERE id = $1", [u.id]);
  await pool.query("DELETE FROM otp_codes WHERE user_id = $1", [u.id]);
  // Freemium: pemilik baru otomatis mendapat masa percobaan gratis 30 hari
  if (u.role === "PEMILIK")
    await pool.query(
      `INSERT INTO langganan (pemilik_id, status, aktif_sampai, mode) VALUES ($1, 'AKTIF', CURRENT_DATE + 30, 'TRIAL')
       ON CONFLICT (pemilik_id) DO NOTHING`, [u.id]);
  await logAction(u.id, "VERIFIKASI_OTP", "Email terverifikasi", req);
  res.json({ message: "Verifikasi berhasil. Silakan masuk." });
}));

router.post("/resend-otp", wrap(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const u = (await pool.query("SELECT id, nama, email, is_verified FROM users WHERE email = $1", [email])).rows[0];
  if (!u || u.is_verified) fail(404, "Akun tidak ditemukan atau sudah terverifikasi");
  const last = (await pool.query(
    "SELECT EXTRACT(EPOCH FROM (NOW() - created_at))::int AS umur FROM otp_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1", [u.id]
  )).rows[0];
  if (last && last.umur < RESEND_COOLDOWN_SEC)
    fail(429, `Tunggu ${RESEND_COOLDOWN_SEC - last.umur} detik sebelum kirim ulang OTP`);
  const expires = await issueOtp(u);
  res.json({ message: "OTP baru telah dikirim", expires_in: expires, resend_in: RESEND_COOLDOWN_SEC });
}));

router.post("/login", wrap(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!email || !password) fail(400, "Email dan password wajib diisi");
  const u = (await pool.query("SELECT * FROM users WHERE email = $1", [email])).rows[0];
  const ok = u && (await bcrypt.compare(password, u.password_hash));
  if (!ok) fail(401, "Email atau password salah");
  if (!u.is_verified) fail(403, "Email belum diverifikasi. Masukkan kode OTP yang dikirim ke email Anda.", { needs_otp: true });
  await logAction(u.id, "LOGIN", u.role, req);
  res.json({ token: sign(u), user: publicUser(u) });
}));

router.get("/me", auth, (req, res) => res.json({ user: publicUser(req.user) }));

module.exports = router;
