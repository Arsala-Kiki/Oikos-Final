const path = require("path");
const fs = require("fs");
const multer = require("multer");
const { UPLOAD_DIR, HttpError } = require("./utils");
const { cloudinary, uploadBufferToCloudinary } = require("./cloudinary");

const MEDIA_DIR = path.join(UPLOAD_DIR, "media");
const DOC_DIR = path.join(UPLOAD_DIR, "docs");

const IMG = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const DOC = { ...IMG, "application/pdf": ".pdf" };
const MAX_BYTES = 5 * 1024 * 1024;

function fileFilter(req, file, cb) {
  const ok = (file.fieldname === "dokumen" ? DOC : IMG)[file.mimetype];
  cb(
    ok ? null : new Error(file.fieldname === "dokumen" ? "Dokumen harus PDF/JPG/PNG/WEBP" : "Foto harus berformat JPG, PNG, atau WEBP"),
    Boolean(ok)
  );
}

// Gunakan memoryStorage & langsung unggah ke Cloudinary agar bebas EROFS di Vercel
function uploadFields(fields) {
  const mw = multer({
    storage: multer.memoryStorage(),
    fileFilter,
    limits: { fileSize: MAX_BYTES, files: 40 },
  }).fields(fields);

  return (req, res, next) =>
    mw(req, res, async (err) => {
      if (err) {
        const msg =
          err.code === "LIMIT_FILE_SIZE"
            ? "Ukuran setiap file maksimal 5 MB"
            : err.code === "LIMIT_UNEXPECTED_FILE"
            ? `Jumlah foto melebihi batas pada kolom "${err.field}"`
            : err.message;
        return next(new HttpError(400, msg));
      }

      try {
        const allFiles = Object.values(req.files || {}).flat();
        await Promise.all(
          allFiles.map(async (file) => {
            const isDoc = file.fieldname === "dokumen";
            const folder = isDoc ? "oikos/docs" : "oikos/media";
            const resourceType = file.mimetype === "application/pdf" ? "raw" : "image";
            file.cloudUrl = await uploadBufferToCloudinary(file.buffer, folder, resourceType);
          })
        );
        next();
      } catch (uploadErr) {
        next(new HttpError(502, `Gagal mengunggah file ke Cloudinary: ${uploadErr.message}`));
      }
    });
}

const mediaUrl = (file) => file.cloudUrl;
const docRel = (file) => file.cloudUrl;

// Hapus file lama baik yang tersimpan di Cloudinary maupun disk lokal lama
function deleteMediaUrl(url) {
  if (typeof url !== "string") return;

  if (url.includes("res.cloudinary.com")) {
    const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-z0-9]+$/i);
    if (match) cloudinary.uploader.destroy(match[1]).catch(() => {});
    return;
  }

  if (url.startsWith("/media/")) {
    const abs = path.resolve(MEDIA_DIR, url.slice("/media/".length));
    if (abs.startsWith(MEDIA_DIR)) fs.unlink(abs, () => {});
  }
}

module.exports = { MEDIA_DIR, DOC_DIR, uploadFields, mediaUrl, docRel, deleteMediaUrl };