const path = require("path");
const fs = require("fs");
const pool = require("./db");

const UPLOAD_DIR = path.join(__dirname, "uploads");

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || {};
  }
}
const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const WA_RE = /^(\+62|62|0)8[0-9]{7,12}$/;
const isValidWA = (raw) => WA_RE.test(String(raw || "").replace(/[\s.-]/g, ""));

// 0812xxx / +62812xxx -> 62812xxx (format wa.me)
function normalizeWA(raw) {
  let d = String(raw || "").replace(/[^\d]/g, "");
  if (d.startsWith("0")) d = "62" + d.slice(1);
  return d;
}

function logAction(userId, aksi, detail, req) {
  return pool
    .query("INSERT INTO log_sistem (user_id, aksi, detail, ip) VALUES ($1,$2,$3,$4)", [
      userId || null,
      aksi,
      detail || null,
      (req && req.ip) || null,
    ])
    .catch(() => {});
}

function removeFiles(files) {
  Object.values(files || {})
    .flat()
    .forEach((f) => fs.unlink(f.path, () => {}));
}

module.exports = { UPLOAD_DIR, HttpError, fail, wrap, EMAIL_RE, isValidWA, normalizeWA, logAction, removeFiles };
