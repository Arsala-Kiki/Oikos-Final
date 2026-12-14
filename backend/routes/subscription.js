const express = require("express");
const crypto = require("crypto");
const pool = require("../db");
const { tx } = require("../db");
const { auth, requireRole } = require("../middleware/auth");
const { wrap, fail, logAction } = require("../utils");

const router = express.Router();

const base = () => process.env.MIDTRANS_BASE_URL || "https://api.sandbox.midtrans.com";
const price = () => Number(process.env.SUBSCRIPTION_PRICE || 50000);
const days = () => Number(process.env.SUBSCRIPTION_DAYS || 30);
const authHeader = () => "Basic " + Buffer.from((process.env.MIDTRANS_SERVER_KEY || "") + ":").toString("base64");

async function midtrans(path, options = {}, { allow404 = false } = {}) {
  if (!process.env.MIDTRANS_SERVER_KEY) fail(500, "MIDTRANS_SERVER_KEY belum diisi di file .env");
  const r = await fetch(base() + path, {
    ...options,
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: authHeader() },
  });
  const data = await r.json().catch(() => ({}));
  // Transaksi yang belum pernah dibayar dilaporkan Midtrans sebagai 404 -> bukan error bagi cek status
  if (allow404 && String(data.status_code || r.status) === "404") return data;
  if (!r.ok || !["200", "201"].includes(String(data.status_code || r.status))) {
    console.error("Midtrans error response:", r.status, JSON.stringify(data));
    const detail =
      data.status_message ||
      data.message ||
      (Array.isArray(data.error_messages) ? data.error_messages.join("; ") : "") ||
      `HTTP ${r.status}`;
    fail(502, `Midtrans (${r.status}): ${detail}`);
  }
  return data;
}

const MAP = { settlement: "SETTLEMENT", capture: "SETTLEMENT", pending: "PENDING", expire: "EXPIRE", cancel: "CANCEL", deny: "DENY" };

// Terapkan status Midtrans ke database. Aman dipanggil berulang (idempotent).
async function applyStatus(orderId, data) {
  let status = MAP[data.transaction_status];
  if (!status) return null;
  if (data.transaction_status === "capture" && data.fraud_status && data.fraud_status !== "accept") status = "PENDING";

  return tx(async (c) => {
    const pay = (await c.query("SELECT * FROM pembayaran_langganan WHERE order_id = $1 FOR UPDATE", [orderId])).rows[0];
    if (!pay) return null;
    if (pay.status === "SETTLEMENT") return "SETTLEMENT"; // sudah final
    if (status === "SETTLEMENT") {
      if (data.gross_amount !== undefined && Math.round(Number(data.gross_amount)) !== Number(pay.gross_amount))
        fail(400, "Nominal pembayaran tidak sesuai");
      await c.query(
        "UPDATE pembayaran_langganan SET status='SETTLEMENT', paid_at=NOW(), midtrans_transaction_id=COALESCE($2, midtrans_transaction_id) WHERE id=$1",
        [pay.id, data.transaction_id || null]);
      await c.query(
        `INSERT INTO langganan (pemilik_id, status, aktif_sampai, mode) VALUES ($1,'AKTIF', CURRENT_DATE + $2::int, 'BERBAYAR')
         ON CONFLICT (pemilik_id) DO UPDATE SET status = 'AKTIF', mode = 'BERBAYAR', updated_at = NOW(),
           aktif_sampai = GREATEST(COALESCE(langganan.aktif_sampai, CURRENT_DATE), CURRENT_DATE) + $2::int`,
        [pay.pemilik_id, days()]);
      await c.query("INSERT INTO log_sistem (user_id, aksi, detail) VALUES ($1,'LANGGANAN_AKTIF',$2)", [pay.pemilik_id, orderId]);
    } else if (status !== pay.status) {
      await c.query("UPDATE pembayaran_langganan SET status = $2 WHERE id = $1", [pay.id, status]);
    }
    return status;
  });
}

// Status tampilan: TRIAL (gratis 30 hari), AKTIF (berbayar), NONAKTIF (masa aktif habis)
const myState = async (pemilikId) => {
  const l = (await pool.query(
    `SELECT status, mode, aktif_sampai, (aktif_sampai >= CURRENT_DATE) AS masih_berlaku,
            (aktif_sampai - CURRENT_DATE) AS sisa_hari
     FROM langganan WHERE pemilik_id = $1`, [pemilikId])).rows[0];
  const riwayat = (await pool.query(
    `SELECT order_id, gross_amount, status, created_at, paid_at, qris_url, expiry_time
     FROM pembayaran_langganan WHERE pemilik_id = $1 ORDER BY id DESC LIMIT 20`, [pemilikId])).rows;
  const berlaku = Boolean(l && l.status === "AKTIF" && l.masih_berlaku);
  const status = !berlaku ? "NONAKTIF" : l.mode === "TRIAL" ? "TRIAL" : "AKTIF";
  return {
    status, mode: l ? l.mode : null, aktif_sampai: l ? l.aktif_sampai : null,
    sisa_hari: berlaku ? l.sisa_hari : 0, harga: price(), durasi_hari: days(), riwayat,
  };
};

router.get("/subscription/me", auth, requireRole("PEMILIK"), wrap(async (req, res) => res.json(await myState(req.user.id))));

router.post("/subscription/create", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  // Pakai ulang QRIS yang masih berlaku agar tidak menumpuk transaksi pending
  const open = (await pool.query(
    `SELECT * FROM pembayaran_langganan WHERE pemilik_id = $1 AND status = 'PENDING' AND qris_url IS NOT NULL
       AND (expiry_time IS NULL OR expiry_time > NOW()) ORDER BY id DESC LIMIT 1`, [req.user.id])).rows[0];
  if (open) return res.json({ order_id: open.order_id, amount: open.gross_amount, qris_url: open.qris_url, expiry_time: open.expiry_time, status: open.status });

  const orderId = `OIKOS-${req.user.id}-${Date.now()}`;
  const amount = price();
  const d = await midtrans("/v2/charge", {
    method: "POST",
    body: JSON.stringify({
      payment_type: "qris",
      transaction_details: { order_id: orderId, gross_amount: amount },
      qris: { acquirer: "gopay" },
      item_details: [{ id: "LANGGANAN", price: amount, quantity: 1, name: `Langganan Oikos ${days()} hari` }],
      customer_details: { first_name: req.user.nama, email: req.user.email },
    }),
  });
  const qris = (d.actions || []).find((a) => a.name === "generate-qr-code");
  const expiry = d.expiry_time ? new Date(d.expiry_time.replace(" ", "T") + "+07:00") : null; // Midtrans memakai WIB
  await pool.query(
    `INSERT INTO pembayaran_langganan (pemilik_id, order_id, gross_amount, midtrans_transaction_id, qris_url, qr_string, expiry_time)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [req.user.id, orderId, amount, d.transaction_id || null, qris ? qris.url : null, d.qr_string || null, expiry]);
  await logAction(req.user.id, "BUAT_QRIS", orderId, req);
  res.status(201).json({ order_id: orderId, amount, qris_url: qris ? qris.url : null, expiry_time: expiry, status: "PENDING" });
}));

router.get("/subscription/status/:orderId", auth, requireRole("PEMILIK"), wrap(async (req, res) => {
  const pay = (await pool.query("SELECT status FROM pembayaran_langganan WHERE order_id = $1 AND pemilik_id = $2", [req.params.orderId, req.user.id])).rows[0];
  if (!pay) fail(404, "Transaksi tidak ditemukan");
  const d = await midtrans(`/v2/${encodeURIComponent(req.params.orderId)}/status`, {}, { allow404: true });
  // 404 = belum ada pembayaran terdeteksi; tetap PENDING
  const status = String(d.status_code) === "404" ? pay.status : (await applyStatus(req.params.orderId, d)) || pay.status;
  res.json({ order_id: req.params.orderId, status, midtrans_status: d.transaction_status || null, langganan: await myState(req.user.id) });
}));

// Webhook Midtrans (publik). Keaslian diverifikasi lewat signature_key.
router.post("/subscription/webhook", wrap(async (req, res) => {
  const b = req.body || {};
  const expected = crypto.createHash("sha512")
    .update(`${b.order_id}${b.status_code}${b.gross_amount}${process.env.MIDTRANS_SERVER_KEY || ""}`).digest("hex");
  const given = String(b.signature_key || "");
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected)))
    return res.status(403).json({ message: "Signature tidak valid" });
  const status = await applyStatus(b.order_id, b);
  res.json({ message: status ? "OK" : "Diabaikan" });
}));

module.exports = router;
