-- =====================================================================
-- OIKOS - Skema PostgreSQL (Basis Data Lanjut)
-- Jalankan: npm run db:init   (atau psql -f backend/sql/schema.sql)
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- 1. USERS & OTP ----------
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  nama          VARCHAR(120) NOT NULL,
  no_wa         VARCHAR(20)  NOT NULL,
  email         VARCHAR(160) NOT NULL UNIQUE,
  password_hash TEXT         NOT NULL,
  role          VARCHAR(10)  NOT NULL CHECK (role IN ('ADMIN','PEMILIK','PENCARI','PENYEWA')),
  is_verified   BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts   INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- 2. KOS, TIPE KAMAR, KAMAR ----------
CREATE TABLE IF NOT EXISTS kos (
  id               SERIAL PRIMARY KEY,
  pemilik_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nama             VARCHAR(120) NOT NULL,
  lokasi           VARCHAR(80)  NOT NULL,
  jenis            VARCHAR(8)   NOT NULL CHECK (jenis IN ('Putra','Putri','Campur')),
  alamat           TEXT,
  fasilitas        TEXT[] NOT NULL DEFAULT '{}',
  icon             VARCHAR(8) NOT NULL DEFAULT '🏠',
  grid_cols        INT NOT NULL DEFAULT 3 CHECK (grid_cols BETWEEN 1 AND 100),
  grid_rows        INT NOT NULL DEFAULT 2 CHECK (grid_rows BETWEEN 1 AND 100),
  -- satuan sewa yang diizinkan pemilik (Harian/Mingguan/Bulanan)
  satuan_diizinkan TEXT[] NOT NULL DEFAULT ARRAY['HARI','MINGGU','BULAN'],
  -- ambang pengingat kontrak (angka + satuan sebelum tanggal_selesai)
  reminder_nilai   INT NOT NULL DEFAULT 1 CHECK (reminder_nilai > 0),
  reminder_satuan  VARCHAR(8) NOT NULL DEFAULT 'BULAN' CHECK (reminder_satuan IN ('JAM','HARI','MINGGU','BULAN')),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tipe_kamar (
  id             SERIAL PRIMARY KEY,
  kos_id         INT NOT NULL REFERENCES kos(id) ON DELETE CASCADE,
  nama           VARCHAR(80) NOT NULL,
  harga          NUMERIC(12,0) NOT NULL CHECK (harga >= 0),   -- per bulan
  harga_harian   NUMERIC(12,0) CHECK (harga_harian >= 0),     -- opsional
  harga_mingguan NUMERIC(12,0) CHECK (harga_mingguan >= 0),   -- opsional
  fasilitas      TEXT[] NOT NULL DEFAULT '{}',
  kapasitas      SMALLINT NOT NULL DEFAULT 3 CHECK (kapasitas BETWEEN 1 AND 3)
);

CREATE TABLE IF NOT EXISTS kamar (
  id       SERIAL PRIMARY KEY,
  kos_id   INT NOT NULL REFERENCES kos(id) ON DELETE CASCADE,
  tipe_id  INT REFERENCES tipe_kamar(id) ON DELETE RESTRICT,
  no_kamar INT NOT NULL,
  UNIQUE (kos_id, no_kamar)
);

-- Penghuni "visual" di kamar (sumber data SVG pintu: 1-3 karakter)
CREATE TABLE IF NOT EXISTS kamar_penghuni (
  id       SERIAL PRIMARY KEY,
  kamar_id INT NOT NULL REFERENCES kamar(id) ON DELETE CASCADE,
  gender   CHAR(1) NOT NULL CHECK (gender IN ('L','P')),
  usia     VARCHAR(6) NOT NULL DEFAULT 'dewasa' CHECK (usia IN ('dewasa','anak'))
);

CREATE OR REPLACE FUNCTION trg_batas_kamar() RETURNS trigger AS $$
BEGIN
  IF (SELECT COUNT(*) FROM kamar_penghuni WHERE kamar_id = NEW.kamar_id) >= 3 THEN
    RAISE EXCEPTION 'Satu kamar maksimal 3 penghuni';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS batas_kamar ON kamar_penghuni;
CREATE TRIGGER batas_kamar BEFORE INSERT ON kamar_penghuni
  FOR EACH ROW EXECUTE FUNCTION trg_batas_kamar();

-- ---------- 3. PEMINAT -> KONTRAK -> PENGHUNI ----------
CREATE TABLE IF NOT EXISTS peminat (
  id          SERIAL PRIMARY KEY,
  pencari_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kos_id      INT NOT NULL REFERENCES kos(id) ON DELETE CASCADE,
  tipe_id     INT NOT NULL REFERENCES tipe_kamar(id) ON DELETE CASCADE,
  kamar_id    INT REFERENCES kamar(id) ON DELETE SET NULL,
  status      VARCHAR(14) NOT NULL DEFAULT 'MENUNGGU_ACC'
              CHECK (status IN ('MENUNGGU_ACC','DISETUJUI','DITOLAK','DIKONFIRMASI','DIBATALKAN','SELESAI')),
  keterangan  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kontrak (
  id               SERIAL PRIMARY KEY,
  penyewa_id       INT NOT NULL REFERENCES users(id),
  peminat_id       INT REFERENCES peminat(id) ON DELETE SET NULL,
  kos_id           INT NOT NULL REFERENCES kos(id),
  kamar_id         INT NOT NULL REFERENCES kamar(id),
  tipe_id          INT REFERENCES tipe_kamar(id) ON DELETE SET NULL,
  jumlah_orang     SMALLINT NOT NULL CHECK (jumlah_orang BETWEEN 1 AND 3),
  durasi_nilai     INT NOT NULL CHECK (durasi_nilai > 0),
  durasi_satuan    VARCHAR(6) NOT NULL CHECK (durasi_satuan IN ('HARI','MINGGU','BULAN')),
  harga_per_satuan NUMERIC(12,0) NOT NULL,
  tanggal_mulai    DATE NOT NULL,
  tanggal_selesai  DATE NOT NULL,
  status           VARCHAR(8) NOT NULL DEFAULT 'AKTIF' CHECK (status IN ('AKTIF','SELESAI')),
  bukti_chat       TEXT,
  bukti_bayar      TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (tanggal_selesai >= tanggal_mulai)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kontrak_aktif_user  ON kontrak(penyewa_id) WHERE status = 'AKTIF';
CREATE UNIQUE INDEX IF NOT EXISTS ux_kontrak_aktif_kamar ON kontrak(kamar_id)   WHERE status = 'AKTIF';

CREATE TABLE IF NOT EXISTS penghuni (
  id                   SERIAL PRIMARY KEY,
  kontrak_id           INT NOT NULL UNIQUE REFERENCES kontrak(id) ON DELETE CASCADE,
  user_id              INT NOT NULL REFERENCES users(id),
  nama_penghuni        VARCHAR(120) NOT NULL,
  nik                  CHAR(16) NOT NULL,
  tempat_tanggal_lahir VARCHAR(120) NOT NULL,
  asal                 VARCHAR(120) NOT NULL,
  no_wa                VARCHAR(20) NOT NULL,
  email                VARCHAR(160) NOT NULL,
  jenis_kelamin        CHAR(1) NOT NULL DEFAULT 'L' CHECK (jenis_kelamin IN ('L','P')),
  foto_ktp             TEXT,
  foto_diri            TEXT
);

-- ---------- 4. TAGIHAN, NOTIFIKASI ----------
CREATE TABLE IF NOT EXISTS data_tagihan (
  id                SERIAL PRIMARY KEY,
  kontrak_id        INT NOT NULL REFERENCES kontrak(id) ON DELETE CASCADE,
  periode           DATE NOT NULL,                       -- selalu tanggal 1 bulan tagihan
  biaya_sewa        NUMERIC(12,0) NOT NULL DEFAULT 0,
  biaya_listrik     NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (biaya_listrik >= 0),
  biaya_tambahan    NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (biaya_tambahan >= 0),
  total_tagihan     NUMERIC(12,0) GENERATED ALWAYS AS (biaya_sewa + biaya_listrik + biaya_tambahan) STORED,
  jatuh_tempo       DATE NOT NULL,
  status_pembayaran VARCHAR(11) NOT NULL DEFAULT 'BELUM_LUNAS' CHECK (status_pembayaran IN ('BELUM_LUNAS','LUNAS')),
  tanggal_bayar     DATE,
  UNIQUE (kontrak_id, periode)
);

CREATE TABLE IF NOT EXISTS notifikasi (
  id                 SERIAL PRIMARY KEY,
  user_id            INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kontrak_id         INT REFERENCES kontrak(id) ON DELETE CASCADE,
  jenis              VARCHAR(30) NOT NULL,
  judul              VARCHAR(160) NOT NULL,
  pesan              TEXT NOT NULL,
  is_read            BOOLEAN NOT NULL DEFAULT FALSE,
  email_terkirim     BOOLEAN NOT NULL DEFAULT FALSE,
  email_dikirim_pada TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Mencegah notifikasi/email ganda untuk kontrak & jenis yang sama
CREATE UNIQUE INDEX IF NOT EXISTS ux_notifikasi_kontrak ON notifikasi(user_id, kontrak_id, jenis) WHERE kontrak_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_notifikasi_user ON notifikasi(user_id, is_read);

-- ---------- 5. LANGGANAN OIKOS (QRIS MIDTRANS) & LOG ----------
CREATE TABLE IF NOT EXISTS langganan (
  pemilik_id   INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status       VARCHAR(8) NOT NULL DEFAULT 'NONAKTIF' CHECK (status IN ('AKTIF','NONAKTIF')),
  aktif_sampai DATE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pembayaran_langganan (
  id                      SERIAL PRIMARY KEY,
  pemilik_id              INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id                VARCHAR(60) NOT NULL UNIQUE,
  gross_amount            NUMERIC(12,0) NOT NULL,
  status                  VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SETTLEMENT','EXPIRE','CANCEL','DENY')),
  midtrans_transaction_id VARCHAR(80),
  qris_url                TEXT,
  qr_string               TEXT,
  expiry_time             TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at                 TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS log_sistem (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  aksi       VARCHAR(60) NOT NULL,
  detail     TEXT,
  ip         VARCHAR(60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_kos_pemilik     ON kos(pemilik_id);
CREATE INDEX IF NOT EXISTS ix_peminat_kos     ON peminat(kos_id, status);
CREATE INDEX IF NOT EXISTS ix_peminat_pencari ON peminat(pencari_id);
CREATE INDEX IF NOT EXISTS ix_tagihan_kontrak ON data_tagihan(kontrak_id);

-- ---------- 6. FUNGSI ----------
-- Menghitung tanggal selesai kontrak dari tanggal mulai + durasi + satuan
CREATE OR REPLACE FUNCTION hitung_tanggal_selesai(p_mulai DATE, p_nilai INT, p_satuan TEXT)
RETURNS DATE AS $$
  SELECT CASE p_satuan
    WHEN 'HARI'   THEN p_mulai + p_nilai
    WHEN 'MINGGU' THEN p_mulai + (p_nilai * 7)
    WHEN 'BULAN'  THEN (p_mulai + make_interval(months => p_nilai))::date
  END;
$$ LANGUAGE sql IMMUTABLE;

-- ---------- 6b. REVISI 2 (idempoten: aman dijalankan di database lama) ----------
-- Lokasi bertingkat, properti, deskripsi, peraturan, fasilitas umum, status aktif
ALTER TABLE kos ADD COLUMN IF NOT EXISTS pulau           VARCHAR(40);
ALTER TABLE kos ADD COLUMN IF NOT EXISTS provinsi        VARCHAR(60);
ALTER TABLE kos ADD COLUMN IF NOT EXISTS kota            VARCHAR(80);
ALTER TABLE kos ADD COLUMN IF NOT EXISTS deskripsi       TEXT;
ALTER TABLE kos ADD COLUMN IF NOT EXISTS peraturan       TEXT;
ALTER TABLE kos ADD COLUMN IF NOT EXISTS fasilitas_umum  TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE kos ADD COLUMN IF NOT EXISTS nonaktif_alasan TEXT;
ALTER TABLE kos ADD COLUMN IF NOT EXISTS nonaktif_oleh   VARCHAR(10);   -- ADMIN / PEMILIK / OTOMATIS
ALTER TABLE kos ADD COLUMN IF NOT EXISTS nonaktif_pada   TIMESTAMPTZ;

UPDATE kos SET grid_cols = 3 WHERE grid_cols > 3;   -- denah revisi: maks. 3 kolom per lantai
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_kos_kolom_maks3') THEN
    ALTER TABLE kos ADD CONSTRAINT ck_kos_kolom_maks3 CHECK (grid_cols BETWEEN 1 AND 3);
  END IF;
END $$;

-- Isi lokasi bertingkat dari kolom lokasi lama (kota -> provinsi -> pulau)
UPDATE kos SET kota = lokasi WHERE kota IS NULL;
UPDATE kos SET provinsi = 'Jawa Timur', pulau = 'Jawa' WHERE provinsi IS NULL;

-- Tipe kamar: DP, deposit, listrik (token / pascabayar), detail kamar mandi dalam
ALTER TABLE tipe_kamar ADD COLUMN IF NOT EXISTS harga_dp      NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (harga_dp >= 0);
ALTER TABLE tipe_kamar ADD COLUMN IF NOT EXISTS harga_deposit NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (harga_deposit >= 0);
ALTER TABLE tipe_kamar ADD COLUMN IF NOT EXISTS jenis_listrik VARCHAR(10) NOT NULL DEFAULT 'TOKEN' CHECK (jenis_listrik IN ('TOKEN','PASCABAYAR'));
ALTER TABLE tipe_kamar ADD COLUMN IF NOT EXISTS tarif_kwh     NUMERIC(10,0) NOT NULL DEFAULT 1500 CHECK (tarif_kwh >= 0);
ALTER TABLE tipe_kamar ADD COLUMN IF NOT EXISTS detail_km     TEXT[] NOT NULL DEFAULT '{}';

-- Kamar: lantai (maks. 20) & status aktif
ALTER TABLE kamar ADD COLUMN IF NOT EXISTS lantai          SMALLINT NOT NULL DEFAULT 1 CHECK (lantai BETWEEN 1 AND 20);
ALTER TABLE kamar ADD COLUMN IF NOT EXISTS is_active       BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE kamar ADD COLUMN IF NOT EXISTS nonaktif_alasan TEXT;

-- Tagihan listrik pascabayar: kWh awal & akhir
ALTER TABLE data_tagihan ADD COLUMN IF NOT EXISTS kwh_awal   NUMERIC(10,1) CHECK (kwh_awal >= 0);
ALTER TABLE data_tagihan ADD COLUMN IF NOT EXISTS kwh_akhir  NUMERIC(10,1) CHECK (kwh_akhir >= 0);
ALTER TABLE data_tagihan ADD COLUMN IF NOT EXISTS tarif_kwh  NUMERIC(10,0);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_kwh_urut') THEN
    ALTER TABLE data_tagihan ADD CONSTRAINT ck_kwh_urut CHECK (kwh_akhir IS NULL OR kwh_awal IS NULL OR kwh_akhir >= kwh_awal);
  END IF;
END $$;

-- Freemium: TRIAL (30 hari gratis) atau BERBAYAR
ALTER TABLE langganan ADD COLUMN IF NOT EXISTS mode VARCHAR(10) NOT NULL DEFAULT 'TRIAL' CHECK (mode IN ('TRIAL','BERBAYAR'));
UPDATE langganan l SET mode = 'BERBAYAR'
 WHERE EXISTS (SELECT 1 FROM pembayaran_langganan p WHERE p.pemilik_id = l.pemilik_id AND p.status = 'SETTLEMENT');
-- Pemilik lama yang belum punya baris langganan mendapat trial 30 hari
INSERT INTO langganan (pemilik_id, status, aktif_sampai, mode)
SELECT u.id, 'AKTIF', CURRENT_DATE + 30, 'TRIAL' FROM users u
 WHERE u.role = 'PEMILIK' AND u.is_verified AND NOT EXISTS (SELECT 1 FROM langganan l WHERE l.pemilik_id = u.id);

-- Foto properti & tipe kamar (path = URL yang dapat dipakai <img src>)
CREATE TABLE IF NOT EXISTS kos_foto (
  id      SERIAL PRIMARY KEY,
  kos_id  INT NOT NULL REFERENCES kos(id) ON DELETE CASCADE,
  jenis   VARCHAR(12) NOT NULL CHECK (jenis IN ('DEPAN','KANAN','KIRI','PARKIR','LINGKUNGAN','KM_LUAR')),
  path    TEXT NOT NULL,
  urutan  SMALLINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tipe_foto (
  id      SERIAL PRIMARY KEY,
  tipe_id INT NOT NULL REFERENCES tipe_kamar(id) ON DELETE CASCADE,
  jenis   VARCHAR(8) NOT NULL CHECK (jenis IN ('KAMAR','DALAM','DEPAN')),
  path    TEXT NOT NULL,
  urutan  SMALLINT NOT NULL DEFAULT 0
);
-- Dokumen pendukung kos (privat: hanya pemilik & admin)
CREATE TABLE IF NOT EXISTS kos_dokumen (
  id         SERIAL PRIMARY KEY,
  kos_id     INT NOT NULL REFERENCES kos(id) ON DELETE CASCADE,
  judul      VARCHAR(120) NOT NULL,
  path       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Pesan / teguran admin ke pemilik
CREATE TABLE IF NOT EXISTS pesan_admin (
  id           SERIAL PRIMARY KEY,
  kos_id       INT NOT NULL REFERENCES kos(id) ON DELETE CASCADE,
  tipe_id      INT REFERENCES tipe_kamar(id) ON DELETE SET NULL,
  admin_id     INT REFERENCES users(id) ON DELETE SET NULL,
  jenis        VARCHAR(20) NOT NULL DEFAULT 'KETIDAKSESUAIAN' CHECK (jenis IN ('KETIDAKSESUAIAN','TEGURAN_PEMINAT','INFO')),
  pesan        TEXT NOT NULL,
  batas_waktu  TIMESTAMPTZ,
  status       VARCHAR(8) NOT NULL DEFAULT 'TERBUKA' CHECK (status IN ('TERBUKA','SELESAI')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  selesai_pada TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_kos_foto_kos   ON kos_foto(kos_id, jenis);
CREATE INDEX IF NOT EXISTS ix_tipe_foto_tipe ON tipe_foto(tipe_id, jenis);
CREATE INDEX IF NOT EXISTS ix_pesan_admin    ON pesan_admin(kos_id, status);

-- Batas denah: maks. 100 kamar per kos dan 45 kamar per lantai (3 kolom x 15 baris)
CREATE OR REPLACE FUNCTION trg_batas_kamar_kos() RETURNS trigger AS $$
BEGIN
  IF (SELECT COUNT(*) FROM kamar WHERE kos_id = NEW.kos_id) >= 100 THEN
    RAISE EXCEPTION 'Satu kos maksimal 100 kamar';
  END IF;
  IF (SELECT COUNT(*) FROM kamar WHERE kos_id = NEW.kos_id AND lantai = NEW.lantai) >= 45 THEN
    RAISE EXCEPTION 'Satu lantai maksimal 45 kamar (3 kolom x 15 baris)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS batas_kamar_kos ON kamar;
CREATE TRIGGER batas_kamar_kos BEFORE INSERT ON kamar
  FOR EACH ROW EXECUTE FUNCTION trg_batas_kamar_kos();

-- Konversi fasilitas lama: AC / KM dalam / KM luar pindah ke tipe kamar, sisanya jadi fasilitas umum kos
UPDATE tipe_kamar t SET fasilitas = ARRAY(SELECT DISTINCT e FROM unnest(
       t.fasilitas
       || CASE WHEN 'AC'       = ANY(k.fasilitas) THEN ARRAY['AC'] ELSE ARRAY[]::text[] END
       || CASE WHEN 'KM dalam' = ANY(k.fasilitas) THEN ARRAY['Kamar mandi dalam'] ELSE ARRAY[]::text[] END
       || CASE WHEN 'KM luar'  = ANY(k.fasilitas) THEN ARRAY['Kamar mandi luar'] ELSE ARRAY[]::text[] END) e)
FROM kos k
WHERE k.id = t.kos_id AND k.fasilitas && ARRAY['AC','KM dalam','KM luar']
  AND NOT (t.fasilitas && ARRAY['AC','Kamar mandi dalam','Kamar mandi luar']);
UPDATE kos SET
  fasilitas_umum = ARRAY(SELECT DISTINCT CASE e WHEN 'Parkir' THEN 'Parkir Motor' ELSE e END
                           FROM unnest(fasilitas) e WHERE e NOT IN ('AC','KM dalam','KM luar')),
  fasilitas = '{}'
WHERE fasilitas_umum = '{}' AND fasilitas <> '{}';

-- ---------- 7. VIEW ----------
-- (DROP dulu agar skema ini bisa dijalankan ulang tanpa error perubahan kolom)
DROP VIEW IF EXISTS v_keuangan_bulanan, v_export_tagihan_listrik, v_export_penghuni,
                    v_export_kamar, v_data_tagihan, v_lama_menetap, v_kamar_status CASCADE;

-- Status ketersediaan tiap kamar (kamar nonaktif tidak dianggap tersedia)
CREATE VIEW v_kamar_status AS
SELECT x.*,
       (x.jumlah_penghuni = 0 AND NOT x.ada_kontrak AND NOT x.direservasi AND x.is_active) AS tersedia
FROM (
  SELECT ka.id AS kamar_id, ka.kos_id, ka.tipe_id, ka.no_kamar, ka.lantai, ka.is_active,
         (SELECT COUNT(*) FROM kamar_penghuni kp WHERE kp.kamar_id = ka.id)::int AS jumlah_penghuni,
         EXISTS (SELECT 1 FROM kontrak c WHERE c.kamar_id = ka.id AND c.status = 'AKTIF') AS ada_kontrak,
         EXISTS (SELECT 1 FROM peminat p WHERE p.kamar_id = ka.id AND p.status IN ('DISETUJUI','DIKONFIRMASI')) AS direservasi
  FROM kamar ka
) x;

-- LAMA PENGHUNI SUDAH MENETAP (bulan + hari) memakai AGE(CURRENT_DATE, tanggal_mulai)
CREATE VIEW v_lama_menetap AS
SELECT c.id AS kontrak_id, c.kos_id, c.kamar_id, c.penyewa_id,
       c.tanggal_mulai, c.tanggal_selesai, c.status,
       GREATEST((EXTRACT(YEAR FROM x.usia) * 12 + EXTRACT(MONTH FROM x.usia))::int, 0) AS lama_bulan,
       GREATEST(EXTRACT(DAY FROM x.usia)::int, 0)                                      AS lama_sisa_hari,
       GREATEST((EXTRACT(YEAR FROM x.usia) * 12 + EXTRACT(MONTH FROM x.usia))::int, 0)::text || ' bulan '
         || GREATEST(EXTRACT(DAY FROM x.usia)::int, 0)::text || ' hari'                AS lama_menetap,
       GREATEST(CURRENT_DATE - c.tanggal_mulai, 0)                                     AS hari_menetap,
       (c.tanggal_selesai - CURRENT_DATE)                                              AS sisa_hari_kontrak
FROM kontrak c
CROSS JOIN LATERAL (SELECT AGE(CURRENT_DATE, c.tanggal_mulai) AS usia) x;

-- DATA TAGIHAN LENGKAP (penghuni, kamar, periode, sewa, listrik + kWh, total, jatuh tempo, status)
CREATE VIEW v_data_tagihan AS
SELECT t.id AS id_tagihan, t.kontrak_id, c.penyewa_id, ko.pemilik_id, ko.id AS kos_id,
       ko.nama AS nama_kos, p.nama_penghuni, ka.no_kamar, ka.lantai,
       COALESCE(tk.jenis_listrik, 'TOKEN') AS jenis_listrik,
       COALESCE(t.tarif_kwh, tk.tarif_kwh, 0) AS tarif_kwh,
       t.periode, t.biaya_sewa, t.kwh_awal, t.kwh_akhir,
       t.biaya_listrik, t.biaya_tambahan, t.total_tagihan,
       t.jatuh_tempo, t.status_pembayaran, t.tanggal_bayar
FROM data_tagihan t
JOIN kontrak c  ON c.id  = t.kontrak_id
JOIN kos ko     ON ko.id = c.kos_id
JOIN kamar ka   ON ka.id = c.kamar_id
LEFT JOIN tipe_kamar tk ON tk.id = ka.tipe_id
LEFT JOIN penghuni p ON p.kontrak_id = c.id;

-- 4 view untuk Pratinjau & Export Excel (per 1 kos: kolom kos_id dipakai untuk filter)
CREATE VIEW v_export_kamar AS
SELECT ko.nama AS nama_kos, s.lantai, s.no_kamar, t.nama AS tipe_kamar,
       t.harga AS harga_sewa_bulanan, t.harga_dp AS dp, t.harga_deposit AS deposit,
       t.kapasitas AS kapasitas_maks, t.jenis_listrik, s.jumlah_penghuni,
       CASE WHEN NOT s.is_active THEN 'NONAKTIF'
            WHEN s.jumlah_penghuni > 0 OR s.ada_kontrak THEN 'TERISI'
            WHEN s.direservasi THEN 'DIPESAN' ELSE 'KOSONG' END AS status_kamar,
       ko.pemilik_id, ko.id AS kos_id
FROM v_kamar_status s
JOIN kos ko ON ko.id = s.kos_id
LEFT JOIN tipe_kamar t ON t.id = s.tipe_id
ORDER BY ko.nama, s.lantai, s.no_kamar;

CREATE VIEW v_export_penghuni AS
SELECT p.nama_penghuni, p.nik, p.no_wa, p.email, p.asal,
       ko.nama AS nama_kos, ka.lantai, ka.no_kamar, c.jumlah_orang,
       c.tanggal_mulai, c.tanggal_selesai,
       lm.lama_menetap, lm.lama_bulan, lm.sisa_hari_kontrak,
       c.status AS status_kontrak, ko.pemilik_id, ko.id AS kos_id
FROM kontrak c
JOIN penghuni p ON p.kontrak_id = c.id
JOIN kos ko     ON ko.id = c.kos_id
JOIN kamar ka   ON ka.id = c.kamar_id
JOIN v_lama_menetap lm ON lm.kontrak_id = c.id
ORDER BY ko.nama, ka.lantai, ka.no_kamar;

CREATE VIEW v_export_tagihan_listrik AS
SELECT nama_kos, nama_penghuni, lantai, no_kamar, periode, jenis_listrik,
       kwh_awal, kwh_akhir, (kwh_akhir - kwh_awal) AS pemakaian_kwh, tarif_kwh AS tarif_per_kwh,
       biaya_sewa, biaya_listrik, biaya_tambahan, total_tagihan,
       jatuh_tempo, status_pembayaran, tanggal_bayar, pemilik_id, kos_id
FROM v_data_tagihan
ORDER BY periode DESC, lantai, no_kamar;

CREATE VIEW v_keuangan_bulanan AS
SELECT ko.nama AS nama_kos, to_char(t.periode, 'YYYY-MM') AS periode,
       COUNT(*)::int AS jumlah_lembar,
       SUM(t.biaya_sewa)    AS total_sewa,
       SUM(t.biaya_listrik) AS total_listrik,
       SUM(t.total_tagihan) AS total_tagihan,
       COALESCE(SUM(t.total_tagihan) FILTER (WHERE t.status_pembayaran = 'LUNAS'), 0)       AS total_lunas,
       COALESCE(SUM(t.total_tagihan) FILTER (WHERE t.status_pembayaran = 'BELUM_LUNAS'), 0) AS total_belum_lunas,
       ko.pemilik_id, ko.id AS kos_id
FROM data_tagihan t
JOIN kontrak c ON c.id = t.kontrak_id
JOIN kos ko    ON ko.id = c.kos_id
GROUP BY ko.id, ko.nama, ko.pemilik_id, to_char(t.periode, 'YYYY-MM')
ORDER BY periode DESC, nama_kos;
