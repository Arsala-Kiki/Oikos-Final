const pool = require("../db");
const { sendMail } = require("../mailer");

const fmtTanggal = (s) =>
  new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

// Tagihan bulan berjalan untuk kontrak BULANAN yang masih aktif (idempotent)
async function generateMonthlyInvoices(kosId = null) {
  const r = await pool.query(
    `INSERT INTO data_tagihan (kontrak_id, periode, biaya_sewa, jatuh_tempo, kwh_awal, tarif_kwh)
     SELECT c.id, date_trunc('month', CURRENT_DATE)::date, c.harga_per_satuan, date_trunc('month', CURRENT_DATE)::date + 9,
            -- kamar pascabayar: kWh awal bulan ini = kWh akhir bulan sebelumnya
            CASE WHEN tk.jenis_listrik = 'PASCABAYAR' THEN
              (SELECT d.kwh_akhir FROM data_tagihan d WHERE d.kontrak_id = c.id AND d.kwh_akhir IS NOT NULL ORDER BY d.periode DESC LIMIT 1) END,
            CASE WHEN tk.jenis_listrik = 'PASCABAYAR' THEN tk.tarif_kwh END
     FROM kontrak c
     JOIN kamar ka ON ka.id = c.kamar_id
     LEFT JOIN tipe_kamar tk ON tk.id = ka.tipe_id
     WHERE c.status = 'AKTIF' AND c.durasi_satuan = 'BULAN'
       AND c.tanggal_mulai <= (date_trunc('month', CURRENT_DATE) + interval '1 month - 1 day')::date
       AND c.tanggal_selesai >= date_trunc('month', CURRENT_DATE)::date
       AND ($1::int IS NULL OR c.kos_id = $1)
     ON CONFLICT (kontrak_id, periode) DO NOTHING`, [kosId]);
  return r.rowCount;
}

/**
 * Pengingat kontrak: jika sisa waktu <= ambang yang diatur pemilik (angka + JAM/HARI/MINGGU/BULAN),
 * buat notifikasi web untuk penyewa & pemilik, lalu kirim email. Indeks unik
 * (user_id, kontrak_id, jenis) + kolom email_terkirim menjamin tidak ada email ganda.
 */
async function runReminders() {
  const due = (await pool.query(
    `SELECT c.id AS kontrak_id, c.penyewa_id, k.pemilik_id, k.nama AS nama_kos, ka.no_kamar, c.tanggal_selesai,
            COALESCE(p.nama_penghuni, u.nama) AS nama_penghuni, (c.tanggal_selesai - CURRENT_DATE) AS sisa_hari
     FROM kontrak c
     JOIN kos k ON k.id = c.kos_id JOIN kamar ka ON ka.id = c.kamar_id JOIN users u ON u.id = c.penyewa_id
     LEFT JOIN penghuni p ON p.kontrak_id = c.id
     WHERE c.status = 'AKTIF'
       AND ((c.tanggal_selesai + 1)::timestamp - LOCALTIMESTAMP) <= CASE k.reminder_satuan
             WHEN 'JAM'    THEN make_interval(hours  => k.reminder_nilai)
             WHEN 'HARI'   THEN make_interval(days   => k.reminder_nilai)
             WHEN 'MINGGU' THEN make_interval(weeks  => k.reminder_nilai)
             WHEN 'BULAN'  THEN make_interval(months => k.reminder_nilai) END`)).rows;

  let dibuat = 0;
  for (const d of due) {
    const tgl = fmtTanggal(d.tanggal_selesai);
    const sisa = d.sisa_hari < 0 ? "sudah berakhir" : d.sisa_hari === 0 ? "berakhir hari ini" : `tersisa ${d.sisa_hari} hari`;
    const targets = [
      [d.penyewa_id, `Kontrak Anda di ${d.nama_kos} (Kamar ${d.no_kamar}) berakhir pada ${tgl} (${sisa}). Hubungi pemilik kos bila ingin memperpanjang.`],
      [d.pemilik_id, `Kontrak ${d.nama_penghuni} di Kamar ${d.no_kamar} (${d.nama_kos}) berakhir pada ${tgl} (${sisa}).`],
    ];
    for (const [uid, pesan] of targets) {
      const r = await pool.query(
        `INSERT INTO notifikasi (user_id, kontrak_id, jenis, judul, pesan)
         VALUES ($1,$2,'KONTRAK_HABIS','Kontrak segera berakhir',$3)
         ON CONFLICT (user_id, kontrak_id, jenis) WHERE kontrak_id IS NOT NULL DO NOTHING`, [uid, d.kontrak_id, pesan]);
      dibuat += r.rowCount;
    }
  }

  // Kirim email untuk notifikasi yang belum pernah diemailkan
  const pending = (await pool.query(
    `SELECT n.id, n.judul, n.pesan, u.email, u.nama FROM notifikasi n JOIN users u ON u.id = n.user_id
     WHERE n.jenis = 'KONTRAK_HABIS' AND n.email_terkirim = FALSE`)).rows;
  let email = 0;
  for (const n of pending) {
    try {
      await sendMail({
        to: n.email,
        subject: `[Oikos] ${n.judul}`,
        text: `Halo ${n.nama},\n\n${n.pesan}\n\n- Tim Oikos`,
        html: `<p>Halo <b>${n.nama.replace(/[<>&]/g, "")}</b>,</p><p>${n.pesan.replace(/[<>&]/g, "")}</p><p>- Tim Oikos</p>`,
      });
      await pool.query("UPDATE notifikasi SET email_terkirim = TRUE, email_dikirim_pada = NOW() WHERE id = $1", [n.id]);
      email++;
    } catch (err) {
      console.error("[reminder] gagal kirim email ke", n.email, "-", err.message); // akan dicoba lagi pada siklus berikutnya
    }
  }
  return { kontrak_terdeteksi: due.length, notifikasi_baru: dibuat, email_terkirim: email };
}

function startScheduler() {
  const everyMin = Math.max(1, Number(process.env.REMINDER_INTERVAL_MIN || 15));
  const tick = async () => {
    try {
      const gen = await generateMonthlyInvoices();
      const rem = await runReminders();
      if (gen || rem.notifikasi_baru || rem.email_terkirim) console.log("[jobs]", { tagihan_baru: gen, ...rem });
    } catch (err) {
      console.error("[jobs] error:", err.message);
    }
  };
  setTimeout(tick, 10 * 1000);
  setInterval(tick, everyMin * 60 * 1000);
  console.log(`Penjadwal pengingat aktif (tiap ${everyMin} menit)`);
}

module.exports = { generateMonthlyInvoices, runReminders, startScheduler };
