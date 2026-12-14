-- =====================================================================
-- OIKOS - Seed data contoh. Semua akun memakai password:  Oikos1234
-- (di-hash dengan pgcrypto bcrypt, kompatibel dengan paket npm `bcrypt`)
-- Jalankan pada database yang masih kosong (setelah schema.sql).
-- Foto dummy: file ilustrasi di public/img/dummy/
-- =====================================================================

INSERT INTO users (id, nama, no_wa, email, password_hash, role, is_verified) VALUES
 (1, 'Admin Oikos',        '081200000001', 'admin@oikos.test',     crypt('Oikos1234', gen_salt('bf', 10)), 'ADMIN',   TRUE),
 (2, 'Bu Sari Wulandari',  '081200000002', 'pemilik@oikos.test',   crypt('Oikos1234', gen_salt('bf', 10)), 'PEMILIK', TRUE),
 (3, 'Pak Hendra Saputra', '081200000003', 'pemilik2@oikos.test',  crypt('Oikos1234', gen_salt('bf', 10)), 'PEMILIK', TRUE),
 (4, 'Dina Pratiwi',       '081200000004', 'pencari@oikos.test',   crypt('Oikos1234', gen_salt('bf', 10)), 'PENCARI', TRUE),
 (5, 'Budi Santoso',       '081200000005', 'budi@oikos.test',      crypt('Oikos1234', gen_salt('bf', 10)), 'PENCARI', TRUE),
 (6, 'Ani Lestari',        '081200000006', 'ani@oikos.test',       crypt('Oikos1234', gen_salt('bf', 10)), 'PENYEWA', TRUE),
 (7, 'Citra Maharani',     '081200000007', 'citra@oikos.test',     crypt('Oikos1234', gen_salt('bf', 10)), 'PENYEWA', TRUE),
 (8, 'Eko Prasetyo',       '081200000008', 'eko@oikos.test',       crypt('Oikos1234', gen_salt('bf', 10)), 'PENYEWA', TRUE);
SELECT setval(pg_get_serial_sequence('users','id'), (SELECT MAX(id) FROM users));

INSERT INTO kos (id, pemilik_id, nama, lokasi, pulau, provinsi, kota, jenis, alamat, deskripsi, peraturan,
                 fasilitas_umum, icon, grid_cols, grid_rows) VALUES
 (1, 2, 'Kos Melati Asri',     'Sidoarjo', 'Jawa', 'Jawa Timur', 'Sidoarjo', 'Putri',  'Jl. Melati No. 12, Sidoarjo',
  'Kos putri bersih dan tenang, 10 menit dari stasiun Sidoarjo. Dua lantai dengan lingkungan ramah.',
  E'Jam malam 22.00. Tamu lawan jenis dilarang masuk kamar. Jaga kebersihan area bersama.',
  ARRAY['Wi-Fi','Dapur umum','Jemuran umum','Parkir Motor'], '🌸', 3, 3),
 (2, 2, 'Kos Nusantara AC',    'Surabaya', 'Jawa', 'Jawa Timur', 'Surabaya', 'Campur', 'Jl. Nusantara No. 5, Surabaya',
  'Semua kamar ber-AC dengan kamar mandi dalam. Dekat kampus dan pusat perbelanjaan.',
  E'Tamu maksimal pukul 21.00. Dilarang merokok di dalam kamar.',
  ARRAY['Wi-Fi','Kulkas bersama','Parkir Mobil','Parkir Motor'], '❄️', 3, 2),
 (3, 2, 'Griya Teduh',         'Sidoarjo', 'Jawa', 'Jawa Timur', 'Sidoarjo', 'Putra',  'Jl. Teduh No. 8, Sidoarjo',
  'Kos putra sederhana dengan halaman luas dan parkir motor lega.',
  E'Dilarang membawa minuman keras. Pembayaran paling lambat tanggal 10.',
  ARRAY['Parkir Motor','Jemuran umum','Gazebo'], '🏠', 3, 2),
 (4, 2, 'Kos Eksklusif Panji', 'Malang',   'Jawa', 'Jawa Timur', 'Malang',   'Putri',  'Jl. Panji Suroso No. 3, Malang',
  'Kos putri premium dengan fasilitas lengkap dan keamanan 24 jam.',
  E'Jam malam 22.00. Dilarang membawa hewan peliharaan.',
  ARRAY['Wi-Fi','Dapur umum','Parkir Mobil','Parkir Motor','Gazebo'], '✨', 3, 2),
 (5, 3, 'Kos Harmoni',         'Gresik',   'Jawa', 'Jawa Timur', 'Gresik',   'Campur', 'Jl. Harmoni No. 21, Gresik',
  'Kos campur dengan area bersama yang nyaman, dekat kawasan industri.',
  E'Tamu wajib lapor. Dilarang membuat keributan setelah pukul 22.00.',
  ARRAY['Wi-Fi','Parkir Mobil','Parkir Motor'], '🌿', 3, 2),
 (6, 3, 'Kos Bintang Timur',   'Surabaya', 'Jawa', 'Jawa Timur', 'Surabaya', 'Putra',  'Jl. Bintang Timur No. 9, Surabaya',
  'Kos putra ber-AC di pusat kota, akses mudah ke transportasi umum.',
  E'Dilarang merokok di koridor. Kunci kamar dibawa penghuni.',
  ARRAY['Wi-Fi','Kulkas bersama','Parkir Motor'], '⭐', 3, 2),
 (7, 3, 'Rumah Kos Cempaka',   'Malang',   'Jawa', 'Jawa Timur', 'Malang',   'Putri',  'Jl. Cempaka No. 17, Malang',
  'Rumah kos putri bernuansa rumahan dengan dapur dan jemuran umum.',
  E'Jam malam 21.30. Tamu hanya di ruang tamu.',
  ARRAY['Dapur umum','Jemuran umum','Parkir Motor'], '🌼', 3, 2),
 (8, 3, 'Kos Samudra',         'Gresik',   'Jawa', 'Jawa Timur', 'Gresik',   'Putra',  'Jl. Samudra No. 30, Gresik',
  'Kos putra ber-AC dengan kamar mandi dalam, parkir luas, dan gazebo santai.',
  E'Dilarang membawa tamu menginap. Jaga ketenangan.',
  ARRAY['Wi-Fi','Parkir Mobil','Parkir Motor','Gazebo'], '🌊', 3, 2);
SELECT setval(pg_get_serial_sequence('kos','id'), (SELECT MAX(id) FROM kos));

-- Dua tipe kamar per kos. Kos bernomor genap: AC + KM dalam di semua tipe.
-- Kos ganjil: Standar = kipas angin + KM luar (token), Deluxe = AC + KM dalam (pascabayar).
INSERT INTO tipe_kamar (kos_id, nama, harga, harga_harian, harga_mingguan, harga_dp, harga_deposit,
                        fasilitas, detail_km, kapasitas, jenis_listrik, tarif_kwh)
SELECT b.kos_id, 'Standar', b.harga, ROUND(b.harga / 30.0, -3), ROUND(b.harga / 4.0, -3),
       ROUND(b.harga * 0.3, -3), ROUND(b.harga * 0.5, -3),
       CASE WHEN b.kos_id % 2 = 0
            THEN ARRAY['AC','Kasur','Bantal','Guling','Lemari','Meja','Kamar mandi dalam']
            ELSE ARRAY['Kipas angin','Kasur','Bantal','Guling','Lemari','Meja','Kamar mandi luar'] END,
       CASE WHEN b.kos_id % 2 = 0 THEN ARRAY['Shower','Gayung'] ELSE '{}'::text[] END,
       3, 'TOKEN', 1500
FROM (VALUES (1,850000),(2,1350000),(3,750000),(4,1800000),(5,950000),(6,1100000),(7,700000),(8,1250000)) b(kos_id, harga);

INSERT INTO tipe_kamar (kos_id, nama, harga, harga_harian, harga_mingguan, harga_dp, harga_deposit,
                        fasilitas, detail_km, kapasitas, jenis_listrik, tarif_kwh)
SELECT b.kos_id, 'Deluxe', ROUND(b.harga * 1.4, -4), ROUND(b.harga * 1.4 / 30.0, -3), ROUND(b.harga * 1.4 / 4.0, -3),
       ROUND(b.harga * 0.4, -3), ROUND(b.harga * 0.7, -3),
       ARRAY['AC','Spring bed','Bantal','Guling','Lemari','Meja','Kursi','Kamar mandi dalam'],
       ARRAY['Shower','Bak mandi','Selang'], 3, 'PASCABAYAR', 1500
FROM (VALUES (1,850000),(2,1350000),(3,750000),(4,1800000),(5,950000),(6,1100000),(7,700000),(8,1250000)) b(kos_id, harga);

-- Kamar per lantai: nomor = lantai*100 + urutan. Paruh pertama tiap lantai = Standar, sisanya Deluxe.
INSERT INTO kamar (kos_id, tipe_id, no_kamar, lantai)
SELECT k.id,
       (SELECT t.id FROM tipe_kamar t WHERE t.kos_id = k.id
         AND t.nama = CASE WHEN g2.n <= f.per_lantai / 2 THEN 'Standar' ELSE 'Deluxe' END),
       g1.l * 100 + g2.n, g1.l
FROM (VALUES (1,2,9),(2,1,6),(3,2,6),(4,1,6),(5,1,6),(6,2,6),(7,1,6),(8,1,6)) f(kos_id, lantai, per_lantai)
JOIN kos k ON k.id = f.kos_id
CROSS JOIN LATERAL generate_series(1, f.lantai) g1(l)
CROSS JOIN LATERAL generate_series(1, f.per_lantai) g2(n);

-- Kontrak aktif di Kos Melati Asri (kamar 102 sengaja hampir habis -> memicu pengingat)
INSERT INTO kontrak (penyewa_id, kos_id, kamar_id, tipe_id, jumlah_orang, durasi_nilai, durasi_satuan,
                     harga_per_satuan, tanggal_mulai, tanggal_selesai, status)
SELECT v.penyewa_id, 1, ka.id, ka.tipe_id, v.jumlah, v.durasi, 'BULAN', t.harga,
       v.mulai::date, hitung_tanggal_selesai(v.mulai::date, v.durasi, 'BULAN'), 'AKTIF'
FROM (VALUES (5, 101, '2026-03-01', 12, 1),
             (6, 102, '2026-06-15',  6, 2),
             (7, 104, '2026-09-01', 12, 1),
             (8, 107, '2026-10-01',  6, 3)) v(penyewa_id, no_kamar, mulai, durasi, jumlah)
JOIN kamar ka ON ka.kos_id = 1 AND ka.no_kamar = v.no_kamar
JOIN tipe_kamar t ON t.id = ka.tipe_id;

INSERT INTO penghuni (kontrak_id, user_id, nama_penghuni, nik, tempat_tanggal_lahir, asal, no_wa, email, jenis_kelamin)
SELECT c.id, u.id, u.nama,
       LPAD((3500000000000000 + u.id * 1111)::text, 16, '0'),
       'Sidoarjo, 12 Mei 2002', 'Sidoarjo', u.no_wa, u.email,
       CASE WHEN u.id IN (5, 8) THEN 'L' ELSE 'P' END
FROM kontrak c JOIN users u ON u.id = c.penyewa_id;

-- Penghuni visual (SVG pintu): 101 = 1 orang, 102 = 2 orang, 104 = 1 orang, 107 = 3 orang
INSERT INTO kamar_penghuni (kamar_id, gender, usia)
SELECT ka.id, v.g, v.usia
FROM (VALUES (101,'L','dewasa'),
             (102,'P','dewasa'), (102,'L','anak'),
             (104,'P','dewasa'),
             (107,'L','dewasa'), (107,'P','dewasa'), (107,'P','anak')) v(no_kamar, g, usia)
JOIN kamar ka ON ka.kos_id = 1 AND ka.no_kamar = v.no_kamar;

-- Tagihan bulanan sejak kontrak mulai. Kamar pascabayar punya kWh awal/akhir;
-- bulan berjalan: kWh awal terisi, kWh akhir menunggu diisi pemilik.
INSERT INTO data_tagihan (kontrak_id, periode, biaya_sewa, kwh_awal, kwh_akhir, tarif_kwh, biaya_listrik,
                          jatuh_tempo, status_pembayaran, tanggal_bayar)
SELECT x.id, x.m, x.sewa,
       CASE WHEN x.pasca THEN 1000 + x.idx * 110 END,
       CASE WHEN x.pasca AND NOT x.berjalan THEN 1000 + x.idx * 110 + 90 + (x.bulan * 7) % 40 END,
       CASE WHEN x.pasca THEN x.tarif END,
       CASE WHEN x.pasca AND NOT x.berjalan THEN (90 + (x.bulan * 7) % 40) * x.tarif ELSE 0 END,
       x.m + 9,
       CASE WHEN x.berjalan THEN 'BELUM_LUNAS' ELSE 'LUNAS' END,
       CASE WHEN NOT x.berjalan THEN x.m + 5 END
FROM (
  SELECT c.id, g.m::date AS m, c.harga_per_satuan AS sewa,
         (tk.jenis_listrik = 'PASCABAYAR') AS pasca, tk.tarif_kwh AS tarif,
         (ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY g.m) - 1)::int AS idx,
         EXTRACT(MONTH FROM g.m)::int AS bulan,
         (g.m >= date_trunc('month', CURRENT_DATE)) AS berjalan
  FROM kontrak c
  JOIN kamar ka ON ka.id = c.kamar_id
  JOIN tipe_kamar tk ON tk.id = ka.tipe_id
  CROSS JOIN LATERAL generate_series(
    date_trunc('month', c.tanggal_mulai),
    LEAST(date_trunc('month', CURRENT_DATE), date_trunc('month', c.tanggal_selesai)),
    interval '1 month') g(m)
) x;

-- Foto dummy properti (ilustrasi di public/img/dummy)
INSERT INTO kos_foto (kos_id, jenis, path, urutan)
SELECT k.id, v.jenis, '/img/dummy/' || v.file || '.jpg', v.urutan
FROM kos k
CROSS JOIN LATERAL (VALUES
  ('DEPAN',      'depan_' || ((k.id % 4) + 1), 0),
  ('KANAN',      'kanan_1', 0),
  ('KIRI',       'kiri_1', 0),
  ('PARKIR',     'parkir_' || ((k.id % 2) + 1), 0),
  ('PARKIR',     'parkir_' || (((k.id + 1) % 2) + 1), 1),
  ('LINGKUNGAN', 'lingkungan_' || ((k.id % 2) + 1), 0)) v(jenis, file, urutan);
INSERT INTO kos_foto (kos_id, jenis, path, urutan)
SELECT k.id, 'KM_LUAR', '/img/dummy/dalam_2.jpg', 0 FROM kos k WHERE k.id % 2 = 1;

-- Foto dummy kamar per tipe
INSERT INTO tipe_foto (tipe_id, jenis, path, urutan)
SELECT t.id, 'KAMAR', '/img/dummy/kamar_' || ((t.id % 6) + 1) || '.jpg', 0 FROM tipe_kamar t;
INSERT INTO tipe_foto (tipe_id, jenis, path, urutan)
SELECT t.id, 'KAMAR', '/img/dummy/kamar_' || (((t.id + 2) % 6) + 1) || '.jpg', 1 FROM tipe_kamar t;
INSERT INTO tipe_foto (tipe_id, jenis, path, urutan)
SELECT t.id, 'DEPAN', '/img/dummy/depan_' || ((t.id % 4) + 1) || '.jpg', 0 FROM tipe_kamar t;
INSERT INTO tipe_foto (tipe_id, jenis, path, urutan)
SELECT t.id, 'DALAM', '/img/dummy/dalam_' || ((t.id % 2) + 1) || '.jpg', 0 FROM tipe_kamar t
WHERE 'Kamar mandi dalam' = ANY (t.fasilitas);

-- Satu pencari kos dengan pengajuan menunggu ACC (Dina -> Kos Nusantara AC, tipe Standar)
INSERT INTO peminat (pencari_id, kos_id, tipe_id, status, keterangan)
SELECT 4, 2, t.id, 'MENUNGGU_ACC', 'Ingin survei akhir pekan ini'
FROM tipe_kamar t WHERE t.kos_id = 2 AND t.nama = 'Standar';

-- Langganan Oikos: pemilik 2 sudah berlangganan berbayar, pemilik 3 masih masa percobaan gratis 30 hari
INSERT INTO langganan (pemilik_id, status, aktif_sampai, mode) VALUES
 (2, 'AKTIF', CURRENT_DATE + 25, 'BERBAYAR'),
 (3, 'AKTIF', CURRENT_DATE + 14, 'TRIAL');
INSERT INTO pembayaran_langganan (pemilik_id, order_id, gross_amount, status, paid_at)
VALUES (2, 'OIKOS-SEED-0001', 50000, 'SETTLEMENT', NOW() - INTERVAL '5 days');

INSERT INTO log_sistem (user_id, aksi, detail) VALUES (1, 'SEED', 'Data contoh dimuat');
