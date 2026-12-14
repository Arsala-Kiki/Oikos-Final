-- Menambahkan FOTO DUMMY (ilustrasi di public/img/dummy) ke kos & tipe kamar yang BELUM punya foto.
-- Aman dijalankan berulang. Jalankan: npm run db:dummy-foto
INSERT INTO kos_foto (kos_id, jenis, path, urutan)
SELECT k.id, v.jenis, '/img/dummy/' || v.file || '.jpg', v.urutan
FROM kos k
CROSS JOIN LATERAL (VALUES
  ('DEPAN',      'depan_' || ((k.id % 4) + 1), 0),
  ('KANAN',      'kanan_1', 0),
  ('KIRI',       'kiri_1', 0),
  ('PARKIR',     'parkir_' || ((k.id % 2) + 1), 0),
  ('LINGKUNGAN', 'lingkungan_' || ((k.id % 2) + 1), 0)) v(jenis, file, urutan)
WHERE NOT EXISTS (SELECT 1 FROM kos_foto f WHERE f.kos_id = k.id);

INSERT INTO tipe_foto (tipe_id, jenis, path, urutan)
SELECT t.id, v.jenis, '/img/dummy/' || v.file || '.jpg', 0
FROM tipe_kamar t
CROSS JOIN LATERAL (VALUES
  ('KAMAR', 'kamar_' || ((t.id % 6) + 1)),
  ('DEPAN', 'depan_' || ((t.id % 4) + 1))) v(jenis, file)
WHERE NOT EXISTS (SELECT 1 FROM tipe_foto f WHERE f.tipe_id = t.id);
