const express = require("express");
const pool = require("../db");
const { auth } = require("../middleware/auth");
const { wrap } = require("../utils");

const router = express.Router();
router.use("/notifikasi", auth);

router.get("/notifikasi", wrap(async (req, res) => {
  const [items, unread] = await Promise.all([
    pool.query("SELECT id, jenis, judul, pesan, is_read, created_at, kontrak_id FROM notifikasi WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30", [req.user.id]),
    pool.query("SELECT COUNT(*)::int AS n FROM notifikasi WHERE user_id = $1 AND NOT is_read", [req.user.id]),
  ]);
  res.json({ items: items.rows, unread: unread.rows[0].n });
}));

router.post("/notifikasi/baca-semua", wrap(async (req, res) => {
  await pool.query("UPDATE notifikasi SET is_read = TRUE WHERE user_id = $1", [req.user.id]);
  res.json({ ok: true });
}));

router.post("/notifikasi/:id/baca", wrap(async (req, res) => {
  await pool.query("UPDATE notifikasi SET is_read = TRUE WHERE id = $1 AND user_id = $2", [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

module.exports = router;
