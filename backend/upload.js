const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const { UPLOAD_DIR, HttpError } = require("./utils");

// Foto properti/kamar bersifat publik (tampil di direktori) -> uploads/media dilayani di /media.
// Dokumen kos bersifat privat -> uploads/docs, hanya lewat route berotorisasi.
const MEDIA_DIR = path.join(UPLOAD_DIR, "media");
const DOC_DIR = path.join(UPLOAD_DIR, "docs");

const IMG = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const DOC = { ...IMG, "application/pdf": ".pdf" };
const MAX_BYTES = 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const base = file.fieldname === "dokumen" ? DOC_DIR : MEDIA_DIR;
    const dir = path.join(base, new Date().toISOString().slice(0, 7));
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    const ext = (file.fieldname === "dokumen" ? DOC : IMG)[file.mimetype];
    cb(null, crypto.randomBytes(16).toString("hex") + ext);
  },
});

function fileFilter(req, file, cb) {
  const ok = (file.fieldname === "dokumen" ? DOC : IMG)[file.mimetype];
  cb(ok ? null : new Error(file.fieldname === "dokumen" ? "Dokumen harus PDF/JPG/PNG/WEBP" : "Foto harus berformat JPG, PNG, atau WEBP"), Boolean(ok));
}

// fields: [{name, maxCount}]
function uploadFields(fields) {
  const mw = multer({ storage, fileFilter, limits: { fileSize: MAX_BYTES, files: 40 } }).fields(fields);
  return (req, res, next) =>
    mw(req, res, (err) => {
      if (!err) return next();
      const msg = err.code === "LIMIT_FILE_SIZE" ? "Ukuran setiap file maksimal 5 MB"
        : err.code === "LIMIT_UNEXPECTED_FILE" ? `Jumlah foto melebihi batas pada kolom "${err.field}"`
        : err.message;
      next(new HttpError(400, msg));
    });
}

const mediaUrl = (file) => "/media/" + path.relative(MEDIA_DIR, file.path).split(path.sep).join("/");
const docRel = (file) => path.relative(UPLOAD_DIR, file.path).split(path.sep).join("/");

// Hapus file foto lama bila berada di uploads/media (foto dummy di public/ tidak disentuh)
function deleteMediaUrl(url) {
  if (typeof url !== "string" || !url.startsWith("/media/")) return;
  const abs = path.resolve(MEDIA_DIR, url.slice("/media/".length));
  if (abs.startsWith(MEDIA_DIR)) fs.unlink(abs, () => {});
}

module.exports = { MEDIA_DIR, DOC_DIR, uploadFields, mediaUrl, docRel, deleteMediaUrl };
