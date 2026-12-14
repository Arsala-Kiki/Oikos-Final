/* =====================================================================
   OIKOS – Dashboard Admin (admin.js)
   Pengawas sistem: pemantauan kos & kamar, pesan/teguran, nonaktif/aktif dengan alasan, log.
   ===================================================================== */
const adm = { tab: "kos", cb: null, kosId: null };
const adminCell = (c, v) =>
  /_at$|^terlama$|^batas_waktu$/.test(c) && typeof v === "string" ? fmtDateTime(v)
  : c === "aktif_sampai" ? fmtDate(v)
  : c === "nominal" ? rupiah(v)
  : ["status", "status_kos", "langganan"].includes(c) ? pill(v)
  : formatCellValue(c, v);

async function loadAdmin() {
  try {
    const s = await api("/admin/summary");
    $("#adminStats").innerHTML = [["Total pengguna", s.total_user], ["Pemilik kos", s.pemilik], ["Pencari/Penyewa", s.pencari_penyewa], ["Total kos", s.total_kos],
      ["Kos nonaktif", s.kos_nonaktif], ["Kontrak aktif", s.kontrak_aktif], ["Peminat menunggu", s.peminat_menunggu], ["Pesan admin terbuka", s.pesan_terbuka], ["Pendapatan langganan", rupiah(s.pendapatan_langganan)]]
      .map(([l, v]) => `<div class="stat"><small>${l}</small><b>${v}</b></div>`).join("");
  } catch (e) { toast(e.message, "error"); }
  showAdminTab(adm.tab);
}
HOOKS["dash-admin"] = loadAdmin;

async function showAdminTab(tab) {
  adm.tab = tab;
  $$("#adminTabs [data-atab]").forEach((b) => b.classList.toggle("active", b.dataset.atab === tab));
  const el = $("#adminTable");
  el.innerHTML = '<div class="loading">Memuat…</div>';
  try {
    const rows = await api("/admin/" + ({ peminat: "peminat-menunggu" }[tab] || tab));
    if (tab === "kos") el.innerHTML = adminKosTable(rows);
    else if (tab === "peminat") el.innerHTML = adminPeminatTable(rows);
    else el.innerHTML = tableHtml(rows, adminCell);
  } catch (e) { el.innerHTML = `<div class="preview-error">${esc(e.message)}</div>`; }
}

function adminKosTable(rows) {
  if (!rows.length) return '<div class="preview-empty">Belum ada kos.</div>';
  return '<table class="table"><thead><tr><th>Kos</th><th>Pemilik</th><th>Kota</th><th>Status</th><th>Langganan</th><th class="r">Tipe</th><th class="r">Kamar</th><th class="r">Peminat menunggu</th><th class="r">Pesan terbuka</th><th>Aksi</th></tr></thead><tbody>' +
    rows.map((k) => `<tr><td><b>${esc(k.nama)}</b>${k.nonaktif_alasan ? `<br><small class="muted">${esc(k.nonaktif_alasan)}</small>` : ""}</td><td>${esc(k.pemilik)}</td><td>${esc(k.kota || "-")}</td>` +
      `<td>${pill(k.status_kos)}</td><td>${pill(k.langganan)}</td><td class="r">${k.tipe}</td><td class="r">${k.kamar}${k.kamar_nonaktif ? ` <small class="muted">(${k.kamar_nonaktif} nonaktif)</small>` : ""}</td><td class="r">${k.peminat_menunggu}</td><td class="r">${k.pesan_terbuka}</td>` +
      `<td><div class="owner-table-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="admin-detail" data-id="${k.id}">Detail</button><button type="button" class="btn btn-ghost btn-sm" data-act="admin-pesan" data-id="${k.id}" data-nama="${esc(k.nama)}">Kirim pesan</button>` +
      (k.status_kos === "AKTIF"
        ? `<button type="button" class="btn btn-danger btn-sm" data-act="admin-kos-off" data-id="${k.id}" data-nama="${esc(k.nama)}">Nonaktifkan</button>`
        : `<button type="button" class="btn btn-primary btn-sm" data-act="admin-kos-on" data-id="${k.id}">Aktifkan</button>`) + "</div></td></tr>").join("") + "</tbody></table>";
}

function adminPeminatTable(rows) {
  if (!rows.length) return '<div class="preview-empty">Tidak ada peminat yang menunggu respon pemilik.</div>';
  return '<table class="table"><thead><tr><th>Kos</th><th>Pemilik</th><th class="r">Peminat</th><th>Terlama sejak</th><th class="r">Menunggu (hari)</th><th>Aksi</th></tr></thead><tbody>' +
    rows.map((r) => `<tr><td>${esc(r.kos)}</td><td>${esc(r.pemilik)}</td><td class="r">${r.jumlah_peminat}</td><td>${fmtDateTime(r.terlama)}</td><td class="r">${r.hari_menunggu >= 90 ? `<span class="pill pill-err">${r.hari_menunggu}</span>` : r.hari_menunggu}</td>` +
      `<td><div class="owner-table-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="admin-teguran" data-id="${r.kos_id}" data-nama="${esc(r.kos)}">Kirim teguran</button>` +
      `<button type="button" class="btn btn-danger btn-sm" data-act="admin-kos-off" data-id="${r.kos_id}" data-nama="${esc(r.kos)}">Nonaktifkan kos</button></div></td></tr>`).join("") + "</tbody></table>";
}

/* ---------- Modal: pesan/teguran & alasan nonaktif ---------- */
function openPesanModal(id, nama, jenis, teks) {
  openModal(`<h3>Kirim pesan ke pemilik</h3><p class="muted" style="margin-top:-4px">${esc(nama)}</p>` +
    `<form data-form="admin-pesan" data-id="${id}" class="stack"><div class="form-row"><div class="field"><label>Jenis</label><select name="jenis">` +
    `<option value="KETIDAKSESUAIAN" ${jenis === "KETIDAKSESUAIAN" ? "selected" : ""}>Kos/tipe kamar tidak sesuai</option><option value="TEGURAN_PEMINAT" ${jenis === "TEGURAN_PEMINAT" ? "selected" : ""}>Teguran: peminat belum direspon</option><option value="INFO">Informasi</option></select></div>` +
    '<div class="field"><label>Batas perbaikan (hari, opsional)</label><input type="number" name="batas_hari" min="1" max="90" placeholder="mis. 3" /></div></div>' +
    `<div class="field"><label>Pesan (minimal 10 karakter)</label><textarea name="pesan" required minlength="10" maxlength="1000">${esc(teks || "")}</textarea></div>` +
    '<p class="muted" style="margin:0">Pemilik menerima notifikasi dan banner di dashboard. Bila batas waktu lewat tanpa perbaikan, admin dapat menonaktifkan kos/kamar secara manual.</p>' +
    '<div class="actions"><button type="submit" class="btn btn-primary">Kirim</button><button type="button" class="btn btn-ghost" data-act="close-modal">Batal</button></div></form>');
}
function askAlasan(judul, cb) {
  adm.cb = cb;
  openModal(`<h3>${esc(judul)}</h3><form data-form="admin-alasan" class="stack"><div class="field"><label>Alasan (wajib, akan dikirim ke pemilik)</label><textarea name="alasan" required minlength="5" maxlength="500"></textarea></div>` +
    '<div class="actions"><button type="submit" class="btn btn-danger">Nonaktifkan</button><button type="button" class="btn btn-ghost" data-act="close-modal">Batal</button></div></form>');
}
const adminDone = async (msg) => { toast(msg, "ok"); closeModal(); await loadAdmin(); };

FORMS["admin-pesan"] = async (form) => {
  const f = Object.fromEntries(new FormData(form));
  try { await api(`/admin/kos/${form.dataset.id}/pesan`, { method: "POST", body: f }); await adminDone("Pesan terkirim ke pemilik"); }
  catch (err) { toast(err.message, "error"); }
};
FORMS["admin-alasan"] = async (form) => {
  const alasan = new FormData(form).get("alasan");
  try { await adm.cb(alasan); } catch (err) { toast(err.message, "error"); }
};

ACTIONS["close-modal"] = closeModal;
ACTIONS["admin-pesan"] = (el) => openPesanModal(el.dataset.id, el.dataset.nama, "KETIDAKSESUAIAN", "");
ACTIONS["admin-teguran"] = (el) => openPesanModal(el.dataset.id, el.dataset.nama, "TEGURAN_PEMINAT",
  "Terdapat calon penyewa yang menunggu respon Anda. Mohon segera setujui atau tolak pengajuan pada tab Peminat. Kos tanpa respon dalam 90 hari dapat dinonaktifkan.");
ACTIONS["admin-kos-off"] = (el) => askAlasan(`Nonaktifkan kos: ${el.dataset.nama}`, async (alasan) => {
  await api(`/admin/kos/${el.dataset.id}/nonaktif`, { method: "POST", body: { alasan } }); await adminDone("Kos dinonaktifkan");
});
ACTIONS["admin-kos-on"] = async (el) => {
  try { await api(`/admin/kos/${el.dataset.id}/aktif`, { method: "POST" }); await adminDone("Kos diaktifkan kembali"); } catch (err) { toast(err.message, "error"); }
};
ACTIONS["admin-kamar-toggle"] = (el) => {
  const aktif = el.dataset.aktif === "1";
  if (aktif) return askAlasan(`Nonaktifkan kamar ${el.dataset.label}`, async (alasan) => {
    await api(`/admin/kamar/${el.dataset.id}/nonaktif`, { method: "POST", body: { alasan } }); toast("Kamar dinonaktifkan", "ok"); closeModal(); openAdminDetail(adm.kosId);
  });
  api(`/admin/kamar/${el.dataset.id}/aktif`, { method: "POST" }).then(() => { toast("Kamar diaktifkan kembali", "ok"); openAdminDetail(adm.kosId); }).catch((e) => toast(e.message, "error"));
};
ACTIONS["admin-tipe-toggle"] = (el) => {
  const off = el.dataset.aksi === "nonaktif";
  const run = (body) => api(`/admin/tipe/${el.dataset.id}/${el.dataset.aksi}`, { method: "POST", body }).then((r) => { toast(`${r.kamar} kamar tipe ini ${off ? "dinonaktifkan" : "diaktifkan"}`, "ok"); closeModal(); openAdminDetail(adm.kosId); });
  if (off) return askAlasan(`Nonaktifkan semua kamar tipe ${el.dataset.nama}`, (alasan) => run({ alasan }));
  run({}).catch((e) => toast(e.message, "error"));
};

/* ---------- Detail kos: foto, tipe, kamar per lantai, peminat, pesan ---------- */
async function openAdminDetail(id) {
  adm.kosId = id;
  let d;
  try { d = await api("/admin/kos/" + id); } catch (e) { return toast(e.message, "error"); }
  const k = d.kos;
  const fotoKos = d.foto.map((f) => `<figure><img src="${esc(f.path)}" alt="${esc(f.jenis)}" loading="lazy" /><figcaption>${esc(f.jenis.replace("_", " ").toLowerCase())}</figcaption></figure>`).join("");
  const lantai = [...new Set(d.kamar.map((x) => x.lantai))].sort((a, b) => a - b);
  const m = openModal(
    `<h3>${esc(k.nama)} ${pill(k.is_active ? "AKTIF" : "NONAKTIF")}</h3>` +
    `<p class="muted" style="margin-top:-4px">${esc(k.alamat || "-")} · ${esc(k.kota || "-")}, ${esc(k.provinsi || "-")} · pemilik ${esc(k.nama_pemilik)} (${esc(k.wa_pemilik)}) · langganan ${pill(k.langganan)}</p>` +
    (k.nonaktif_alasan ? `<div class="banner err"><span>⛔</span><div><b>Dinonaktifkan</b>${esc(k.nonaktif_alasan)}</div></div>` : "") +
    `<h4>Deskripsi & peraturan</h4><p>${esc(k.deskripsi || "-")}</p><p style="white-space:pre-line" class="muted">${esc(k.peraturan || "-")}</p>` +
    `<h4>Fasilitas umum</h4><div class="chips">${(k.fasilitas_umum || []).map((x) => `<span class="chip">${esc(x)}</span>`).join("") || "-"}</div>` +
    (fotoKos ? `<h4>Foto properti</h4><div class="admin-photos">${fotoKos}</div>` : "<h4>Foto properti</h4><p class='muted'>Belum ada foto.</p>") +
    (d.dokumen.length ? `<h4>Dokumen</h4><div class="doc-links">${d.dokumen.map((x) => `<button type="button" class="btn btn-ghost btn-sm" data-file="/dokumen/${x.id}">${esc(x.judul)}</button>`).join("")}</div>` : "") +
    `<h4>Tipe kamar</h4>` + (d.tipe.map((t) => `<div class="tile" style="margin-bottom:8px"><div class="actions" style="justify-content:space-between"><div><b>${esc(t.nama)}</b> · ${rupiah(t.harga)} · DP ${rupiah(t.harga_dp)} · deposit ${rupiah(t.harga_deposit)} · ${t.jumlah_kamar} kamar · ${t.jenis_listrik === "PASCABAYAR" ? "pascabayar" : "token"}<br><small class="muted">${esc((t.fasilitas || []).join(", ") || "-")}</small></div>` +
      `<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-act="admin-tipe-toggle" data-aksi="nonaktif" data-id="${t.id}" data-nama="${esc(t.nama)}">Nonaktifkan semua</button><button type="button" class="btn btn-ghost btn-sm" data-act="admin-tipe-toggle" data-aksi="aktif" data-id="${t.id}" data-nama="${esc(t.nama)}">Aktifkan semua</button></div></div>${thumbs(t.foto_kamar)}</div>`).join("") || '<p class="muted">Belum ada tipe kamar.</p>') +
    `<h4>Kamar per lantai <small class="muted">(klik untuk nonaktif/aktif)</small></h4>` +
    (lantai.map((l) => `<p style="margin:6px 0 2px"><b>Lantai ${l}</b></p><div class="chips">${d.kamar.filter((x) => x.lantai === l).map((x) =>
      `<button type="button" class="chip ${x.is_active ? "" : "chip-off"}" data-act="admin-kamar-toggle" data-id="${x.id}" data-aktif="${x.is_active ? 1 : 0}" data-label="${x.no_kamar}" title="${esc(x.nonaktif_alasan || x.nama_tipe || "")}">${x.no_kamar}${x.jumlah_penghuni ? " 👤" + x.jumlah_penghuni : ""}${x.is_active ? "" : " ⛔"}</button>`).join("")}</div>`).join("") || '<p class="muted">Belum ada kamar.</p>') +
    (d.peminat.length ? `<h4>Peminat menunggu respon</h4><ul>${d.peminat.map((p) => `<li>${esc(p.pencari)} · ${esc(p.tipe)} · <b>${p.hari_menunggu} hari</b></li>`).join("")}</ul>` : "") +
    (d.pesan.length ? `<h4>Pesan terkirim</h4><ul>${d.pesan.map((p) => `<li>${fmtDate(p.created_at)} · ${pill(p.status)} · ${esc(p.pesan)}</li>`).join("")}</ul>` : "") +
    `<div class="actions" style="margin-top:14px"><button type="button" class="btn btn-ghost" data-act="close-modal">Tutup</button></div>`);
  m.classList.add("modal-wide");
}
ACTIONS["admin-detail"] = (el) => openAdminDetail(el.dataset.id);
