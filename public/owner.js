/* =====================================================================
   OIKOS – Dashboard Pemilik (owner.js)
   ===================================================================== */
const MAX_LANTAI = 20, MAX_PER_LANTAI = 45, MAX_ROOMS = 100;
const own = {
  list: [], kosId: null, d: null, tab: "kamar", lantai: 1, jmlLantai: 1, gridPerLantai: {},
  peminat: [], selected: null, sub: null, pesan: [], editProp: null, props: [],
  filter: {
    peminat: { tahun: "all", bulan: "all" },
    tagihan: { tahun: "all", bulan: "all" },
    langganan: { tahun: "all", bulan: "all" },
  },
};

const BULAN_OPT = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];

function getTahunBulan(dateVal) {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  if (isNaN(d)) return null;
  return { tahun: String(d.getFullYear()), bulan: String(d.getMonth()) };
}

function filterByTahunBulan(list, getDateFn, key) {
  const f = own.filter[key];
  return list.filter((item) => {
    const tb = getTahunBulan(getDateFn(item));
    if (f.tahun !== "all" && (!tb || tb.tahun !== f.tahun)) return false;
    if (f.bulan !== "all" && (!tb || tb.bulan !== f.bulan)) return false;
    return true;
  });
}

function renderFilterBar(key, list, getDateFn) {
  const f = own.filter[key];
  const years = [...new Set(list.map((i) => getTahunBulan(getDateFn(i))?.tahun).filter(Boolean))].sort((a, b) => b - a);
  return `
    <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
      <div class="field" style="margin:0;min-width:130px;">
        <label style="display:block;font-size:12px;margin-bottom:4px;">Tahun</label>
        <select data-filter-key="${key}" data-filter-type="tahun" style="width:100%;height:38px;box-sizing:border-box;">
          <option value="all">Semua tahun</option>
          ${years.map((y) => `<option value="${y}" ${f.tahun === y ? "selected" : ""}>${y}</option>`).join("")}
        </select>
      </div>
      <div class="field" style="margin:0;min-width:150px;">
        <label style="display:block;font-size:12px;margin-bottom:4px;">Bulan</label>
        <select data-filter-key="${key}" data-filter-type="bulan" style="width:100%;height:38px;box-sizing:border-box;">
          <option value="all">Semua bulan</option>
          ${BULAN_OPT.map((b, i) => `<option value="${i}" ${f.bulan === String(i) ? "selected" : ""}>${b}</option>`).join("")}
        </select>
      </div>
    </div>`;
}

document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-filter-key]");
  if (!el) return;
  const key = el.dataset.filterKey;
  own.filter[key][el.dataset.filterType] = el.value;
  if (key === "peminat") renderOwnerPeminat();
  if (key === "tagihan") renderOwnerTagihan();
  if (key === "langganan") renderLangganan();
});
const FAS_KAMAR = ["Kamar mandi dalam", "Kamar mandi luar", "Kipas angin", "AC", "Meja", "Kasur", "Spring bed", "Bantal", "Guling", "Kursi", "Lemari"];
const DETAIL_KM = ["Shower", "Bak mandi", "Gayung", "Selang", "Closet duduk", "Closet jongkok", "Water heater"];
const FAS_UMUM = ["Wi-Fi", "Dapur umum", "Jemuran umum", "Kulkas bersama", "Parkir Mobil", "Parkir Motor", "Gazebo", "Mushola", "CCTV", "Ruang tamu", "Laundry"];
const TABS_BUTUH_KOS = ["kamar", "peminat", "tagihan", "pengaturan", "export"];
const ACTIONS = {};   // data-act -> handler (didaftarkan di owner.js & admin.js, dipanggil dari main.js)
const FORMS = {};     // data-form -> handler submit formulir

const roomById = (id) => own.d && own.d.kamar.find((k) => k.id === id);
const floorsOf = () => [...new Set(own.d.kamar.map((k) => k.lantai))].sort((a, b) => a - b);
const checks = (name, all, sel = [], labels = {}) =>
  `<div class="check-row">${all.map((v) => `<label><input type="checkbox" name="${name}" value="${esc(v)}" ${sel.includes(v) ? "checked" : ""} /> ${esc(labels[v] || v)}</label>`).join("")}</div>`;
const thumbs = (arr) => (arr && arr.length ? `<div class="thumbs">${arr.map((p) => `<img src="${esc(p)}" alt="" loading="lazy" />`).join("")}</div>` : "");

async function ensureLokasi() {
  if (!Object.keys(LOKASI).length) { try { LOKASI = await api("/kos/lokasi"); } catch { /* diam */ } }
}

/* ---------- Muat data ---------- */
async function loadOwner() {
  await ensureLokasi();
  try { own.list = await api("/owner/kos"); } catch (e) { return toast(e.message, "error"); }
  if (!own.list.length) {
    own.d = null; own.kosId = null;
    $("#kosPicker").innerHTML = "";
    own.tab = ["langganan", "properti"].includes(own.tab) ? own.tab : "properti";
    await loadOwnerAlerts();
    return showOwnerTab(own.tab);
  }
  if (!own.list.some((k) => k.id === own.kosId)) own.kosId = own.list[0].id;
  await loadOwnerKos();
}
HOOKS["dash-pemilik"] = () => { loadOwner(); loadNotif(); };

async function loadOwnerKos() {
  try { own.d = await api("/owner/kos/" + own.kosId); } catch (e) { return toast(e.message, "error"); }
  const fl = floorsOf();
  if (!fl.includes(own.lantai)) own.lantai = fl[0] || 1;
  if (own.selected && !roomById(own.selected)) own.selected = null;
  $("#kosPicker").innerHTML = own.list.length > 1
    ? `<select id="kosSelect" aria-label="Pilih kos">${own.list.map((k) => `<option value="${k.id}" ${k.id === own.kosId ? "selected" : ""}>${esc(k.nama)}</option>`).join("")}</select>`
    : `<b>${esc(own.d.kos.nama)}</b>`;
  await loadOwnerAlerts();
  showOwnerTab(own.tab);
  fetchPeminat();
}

// Banner: status langganan (trial/aktif/nonaktif), pesan admin, status kos
async function loadOwnerAlerts() {
  try { [own.sub, own.pesan] = await Promise.all([api("/subscription/me"), api("/owner/pesan")]); } catch { /* diam */ }
  const out = [];
  const s = own.sub;
  if (s) {
    if (s.status === "NONAKTIF") out.push(`<div class="banner err"><span>⛔</span><div><b>Langganan nonaktif</b>Masa aktif Anda habis, sehingga kos tidak tampil di pencarian. <button type="button" class="link-btn" data-act="goto-langganan">Bayar &amp; aktifkan kembali</button></div></div>`);
    else if (s.status === "TRIAL") out.push(`<div class="banner info"><span>🎁</span><div><b>Masa percobaan gratis · sisa ${s.sisa_hari} hari</b>Gratis sampai ${fmtDate(s.aktif_sampai)}. Setelah itu ${rupiah(s.harga)} / ${s.durasi_hari} hari. <button type="button" class="link-btn" data-act="goto-langganan">Lihat langganan</button></div></div>`);
    else if (s.sisa_hari <= 5) out.push(`<div class="banner"><span>⚠️</span><div><b>Langganan berakhir ${s.sisa_hari} hari lagi</b>Perpanjang sebelum ${fmtDate(s.aktif_sampai)}. <button type="button" class="link-btn" data-act="goto-langganan">Perpanjang</button></div></div>`);
  }
  if (own.d && !own.d.kos.is_active) out.push(`<div class="banner err"><span>⛔</span><div><b>Kos dinonaktifkan admin</b>${esc(own.d.kos.nonaktif_alasan || "-")}. Hubungi admin setelah memperbaiki.</div></div>`);
  (own.pesan || []).forEach((p) => out.push(`<div class="banner"><span>📩</span><div><b>Pesan admin · ${esc(p.nama_kos)}${p.nama_tipe ? " · " + esc(p.nama_tipe) : ""}</b>${esc(p.pesan)}${p.batas_waktu ? `<br><small>Batas perbaikan: ${fmtDateTime(p.batas_waktu)}</small>` : ""}<br><button type="button" class="btn btn-ghost btn-sm" data-act="pesan-selesai" data-id="${p.id}" style="margin-top:6px">Tandai sudah diperbaiki</button></div></div>`));
  $("#ownerAlerts").innerHTML = out.join("");
}

function showOwnerTab(tab) {
  const punyaKos = own.list.length > 0;
  if (!punyaKos && TABS_BUTUH_KOS.includes(tab)) tab = "properti";
  own.tab = tab;
  $$("#ownerTabs [data-otab]").forEach((b) => {
    b.hidden = !punyaKos && TABS_BUTUH_KOS.includes(b.dataset.otab);
    b.classList.toggle("active", b.dataset.otab === tab);
  });
  $$("[data-opanel]").forEach((p) => (p.hidden = p.dataset.opanel !== tab));
  if (tab === "kamar") { renderDenah(); renderPenghuniList(); }
  if (tab === "peminat") renderOwnerPeminat();
  if (tab === "tagihan") renderOwnerTagihan();
  if (tab === "pengaturan") renderSettings();
  if (tab === "properti") renderProperti();
  if (tab === "export") $("#exportKosName").textContent = own.d ? own.d.kos.nama : "-";
  if (tab === "langganan") renderLangganan();
}

/* ---------- Denah per lantai ---------- */
function getGridLantai(lt) {
  if (!own.gridPerLantai[lt]) {
    own.gridPerLantai[lt] = { baris: 15, kolom: (own.d && own.d.kos.grid_cols) || 1 };
  }
  return own.gridPerLantai[lt];
}

function renderDenah() {
  if (!own.d) return;
  const { kamar } = own.d;
  const flData = floorsOf();
  const maxLantaiData = flData.length ? Math.max(...flData) : 1;
  if (own.jmlLantai < maxLantaiData) own.jmlLantai = maxLantaiData;

  const cfg = getGridLantai(own.lantai);
  const cols = cfg.kolom;
  const rowsLimit = cfg.baris;

  // Sembunyikan teks keterangan lama & ubah area kontrol atas menjadi input Lantai, Baris, Kolom
  const floorInfo = $("#floorInfo");
  floorInfo.textContent = "";
  const gColsEl = $("#gCols");
  const ctrlWrap = gColsEl.closest("div") || gColsEl.parentElement;

  if (!document.getElementById("customDenahCtrl")) {
    gColsEl.hidden = true;
    const labelLama = ctrlWrap.querySelector('label[for="gCols"]');
    if (labelLama) labelLama.hidden = true;
    [...ctrlWrap.childNodes].forEach((n) => { if (n.nodeType === 3) n.textContent = ""; });

    const box = document.createElement("div");
    box.id = "customDenahCtrl";
    box.style.cssText = "display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start;margin-bottom:8px;";
    box.innerHTML = `
      <div>
        <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px">Jumlah Lantai</label>
        <input type="number" id="inpJmlLantai" min="1" max="20" value="${own.jmlLantai}" style="width:80px;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px" />
        <div id="errJmlLantai" style="color:#dc2626;font-size:11px;margin-top:3px;display:none"></div>
      </div>
      <div>
        <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px">Baris (Lantai <span id="lblLtBaris">${own.lantai}</span>)</label>
        <input type="number" id="inpBaris" min="1" max="15" value="${rowsLimit}" style="width:80px;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px" />
        <div id="errBaris" style="color:#dc2626;font-size:11px;margin-top:3px;display:none"></div>
      </div>
      <div>
        <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px">Kolom (Lantai <span id="lblLtKolom">${own.lantai}</span>)</label>
        <input type="number" id="inpKolom" min="1" max="3" value="${cols}" style="width:80px;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px" />
        <div id="errKolom" style="color:#dc2626;font-size:11px;margin-top:3px;display:none"></div>
      </div>
    `;
    ctrlWrap.prepend(box);
  } else {
    $("#inpJmlLantai").value = own.jmlLantai;
    $("#inpBaris").value = rowsLimit;
    $("#inpKolom").value = cols;
    $("#lblLtBaris").textContent = own.lantai;
    $("#lblLtKolom").textContent = own.lantai;
  }

  // Render tab lantai sejumlah own.jmlLantai (1 sampai own.jmlLantai)
  const daftarLantai = Array.from({ length: own.jmlLantai }, (_, i) => i + 1);
  $("#floorTabs").innerHTML = daftarLantai
    .map((l) => `<button type="button" class="subtab ${l === own.lantai ? "active" : ""}" data-lantai="${l}">Lantai ${l}</button>`)
    .join("");

  const list = kamar
    .filter((k) => k.lantai === own.lantai)
    .sort((a, b) => a.no_kamar - b.no_kamar)
    .slice(0, rowsLimit * cols);

  const grid = $("#roomGrid");
  grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  grid.innerHTML = list.length
    ? list.map((k) =>
        `<button type="button" class="room ${k.occ.length ? "open" : "locked"} ${own.selected === k.id ? "sel" : ""} ${k.is_active ? "" : "inactive"}" data-kid="${k.id}" ` +
        `aria-label="Kamar ${k.no_kamar} lantai ${k.lantai}, ${k.occ.length ? k.occ.length + " penghuni" : "kosong"}">${doorSVG(k.occ)}<span class="room-no">${k.no_kamar}</span><span class="room-type">${esc(k.nama_tipe || "-")}</span></button>`).join("")
    : `<p class="muted" style="grid-column:1/-1;padding:12px 0">Belum ada kamar di Lantai ${own.lantai}.</p>`;

  renderEditor();
  renderStats();
}

function renderStats() {
  const all = own.d.kamar;
  const terisi = all.filter((k) => k.occ.length).length;
  const jiwa = all.reduce((n, k) => n + k.occ.length, 0), anak = all.reduce((n, k) => n + k.occ.filter((p) => p.age === "anak").length, 0);
  $("#stats").innerHTML = [["Total kamar", all.length + " / " + MAX_ROOMS], ["Lantai", own.jmlLantai], ["Terisi", terisi], ["Kosong", all.length - terisi], ["Jiwa / anak", jiwa + " / " + anak]]
    .map(([l, v]) => `<div class="stat"><small>${l}</small><b>${v}</b></div>`).join("");
}

function renderEditor() {
  const el = $("#roomEditor");
  const room = own.selected && roomById(own.selected);
  if (!room) { el.innerHTML = '<h4>Detail kamar</h4><p class="muted">Klik pintu kamar untuk mengatur penghuni (1–3 orang), nomor, lantai, dan tipe.</p>'; return; }
  const rows = room.occ.map((p, i) =>
    `<div class="occ-row"><select data-i="${i}" data-k="g" aria-label="Gender penghuni ${i + 1}"><option value="L" ${p.g === "L" ? "selected" : ""}>Cowok</option><option value="P" ${p.g === "P" ? "selected" : ""}>Cewek</option></select>` +
    `<select data-i="${i}" data-k="age" aria-label="Usia penghuni ${i + 1}"><option value="dewasa" ${p.age === "dewasa" ? "selected" : ""}>Dewasa</option><option value="anak" ${p.age === "anak" ? "selected" : ""}>Anak</option></select>` +
    `<button type="button" class="mini" data-del="${i}" aria-label="Hapus penghuni ${i + 1}">✕</button></div>`).join("");
  const k = room.kontrak;
  el.innerHTML = `<h4>Lantai ${room.lantai} · Kamar ${room.no_kamar}</h4>` +
    `<p class="muted" style="margin-bottom:10px">${room.occ.length ? room.occ.length + " penghuni" : "Kosong · pintu terkunci"}${room.is_active ? "" : " · <b>NONAKTIF (admin)</b>: " + esc(room.nonaktif_alasan || "-")}</p>` +
    `<div class="form-row"><div class="field"><label for="edNo">Nomor</label><input type="number" id="edNo" min="1" max="9999" value="${room.no_kamar}" /></div><div class="field"><label for="edLt">Lantai</label><input type="number" id="edLt" min="1" max="${MAX_LANTAI}" value="${room.lantai}" /></div></div>` +
    `<button type="button" class="btn btn-ghost btn-sm" data-act="kamar-pindah" style="margin-bottom:12px">Simpan nomor / lantai</button>` +
    `<div class="field"><label for="roomTipe">Tipe kamar</label><select id="roomTipe"><option value="">— belum diatur —</option>${own.d.tipe.map((t) => `<option value="${t.id}" ${t.id === room.tipe_id ? "selected" : ""}>${esc(t.nama)} · ${rupiah(t.harga)}</option>`).join("")}</select></div>` +
    rows +
    `<div class="actions"><button type="button" class="btn btn-ghost btn-sm" id="addOcc" ${room.occ.length >= 3 ? "disabled" : ""}>+ Tambah penghuni</button>` +
    (room.occ.length ? '<button type="button" class="btn btn-ghost btn-sm" id="clearRoom">Kosongkan kamar</button>' : "") + "</div>" +
    (k ? `<div class="tile" style="margin-top:12px"><b>${esc(k.nama_penghuni)}</b><br><small class="muted">${fmtDate(k.tanggal_mulai)} – ${fmtDate(k.tanggal_selesai)}<br>Sudah menetap ${esc(k.lama_menetap)}</small></div>` : "") +
    `<button type="button" class="btn btn-danger btn-sm" data-act="kamar-hapus" style="margin-top:12px">Hapus kamar</button>`;
}

async function saveRoom(room, patch) {
  try { await api("/owner/kamar/" + room.id, { method: "PUT", body: patch }); }
  catch (err) { toast(err.message, "error"); await loadOwnerKos(); }
}

function initOwner() {
  document.addEventListener("input", async (e) => {
    const id = e.target.id;
    if (!["inpJmlLantai", "inpBaris", "inpKolom"].includes(id)) return;
    const val = Number(e.target.value);

    if (id === "inpJmlLantai") {
      const err = $("#errJmlLantai");
      if (val > 20) { err.textContent = "Maksimal 20 lantai"; err.style.display = "block"; e.target.value = 20; own.jmlLantai = 20; }
      else if (val < 1 || !val) { err.style.display = "none"; return; }
      else { err.style.display = "none"; own.jmlLantai = val; }
      if (own.lantai > own.jmlLantai) own.lantai = own.jmlLantai;
      renderDenah();
    }

    if (id === "inpBaris") {
      const err = $("#errBaris");
      const cfg = getGridLantai(own.lantai);
      if (val > 15) { err.textContent = "Maksimal 15 baris"; err.style.display = "block"; e.target.value = 15; cfg.baris = 15; }
      else if (val < 1 || !val) { err.style.display = "none"; return; }
      else { err.style.display = "none"; cfg.baris = val; }
      renderDenah();
    }

    if (id === "inpKolom") {
      const err = $("#errKolom");
      const cfg = getGridLantai(own.lantai);
      if (val > 3) { err.textContent = "Maksimal 3 kolom"; err.style.display = "block"; e.target.value = 3; cfg.kolom = 3; }
      else if (val < 1 || !val) { err.style.display = "none"; return; }
      else { err.style.display = "none"; cfg.kolom = val; }
      renderDenah();
      try { await api("/owner/kos/" + own.kosId, { method: "PUT", body: { grid_cols: cfg.kolom } }); } catch { /* diam */ }
    }
  });

  $("#floorTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-lantai]");
    if (b) { own.lantai = Number(b.dataset.lantai); own.selected = null; renderDenah(); }
  });
  $("#roomGrid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-kid]");
    if (b) { own.selected = Number(b.dataset.kid); renderDenah(); }
  });
  $("#roomEditor").addEventListener("click", (e) => {
    const room = own.selected && roomById(own.selected);
    if (!room) return;
    if (e.target.id === "addOcc" && room.occ.length < 3) room.occ.push({ g: "L", age: "dewasa" });
    else if (e.target.dataset.del !== undefined) room.occ.splice(Number(e.target.dataset.del), 1);
    else if (e.target.id === "clearRoom") room.occ = [];
    else return;
    renderDenah();
    saveRoom(room, { occupants: room.occ });
  });
  $("#roomEditor").addEventListener("change", (e) => {
    const room = own.selected && roomById(own.selected);
    if (!room) return;
    if (e.target.id === "roomTipe") {
      room.tipe_id = e.target.value ? Number(e.target.value) : null;
      const t = own.d.tipe.find((x) => x.id === room.tipe_id);
      room.nama_tipe = t ? t.nama : null;
      renderDenah();
      return saveRoom(room, { tipe_id: room.tipe_id });
    }
    const { i, k } = e.target.dataset;
    if (i === undefined) return;
    room.occ[Number(i)][k] = e.target.value;
    renderDenah();
    saveRoom(room, { occupants: room.occ });
  });
}

ACTIONS["kamar-pindah"] = async () => {
  const room = roomById(own.selected);
  if (!room) return;
  try {
    await api("/owner/kamar/" + room.id, { method: "PUT", body: { no_kamar: Number($("#edNo").value), lantai: Number($("#edLt").value) } });
    own.lantai = Number($("#edLt").value);
    toast("Nomor/lantai disimpan", "ok");
    await loadOwnerKos();
  } catch (err) { toast(err.message, "error"); }
};
ACTIONS["kamar-hapus"] = async () => {
  const room = roomById(own.selected);
  if (!room || !confirm(`Hapus kamar ${room.no_kamar} (lantai ${room.lantai})?`)) return;
  try { await api("/owner/kamar/" + room.id, { method: "DELETE" }); own.selected = null; toast("Kamar dihapus", "ok"); await loadOwnerKos(); }
  catch (err) { toast(err.message, "error"); }
};
ACTIONS["akhiri-kontrak"] = async (el) => {
  if (!confirm("Akhiri kontrak penghuni ini dan kosongkan kamar?")) return;
  try { await api(`/owner/kontrak/${el.dataset.id}/akhiri`, { method: "POST" }); toast("Kontrak diakhiri", "ok"); own.selected = null; await loadOwnerKos(); }
  catch (err) { toast(err.message, "error"); }
};

function renderPenghuniList() {
  const rows = own.d.kamar.filter((k) => k.kontrak);
  $("#penghuniList").innerHTML = rows.length
    ? '<table class="table"><thead><tr><th>Lantai</th><th>Kamar</th><th>Penghuni</th><th>Orang</th><th>Mulai</th><th>Selesai</th><th>Lama menetap</th><th>Sisa kontrak</th><th>Dokumen</th><th></th></tr></thead><tbody>' +
      rows.map((r) => { const k = r.kontrak; return `<tr><td>${r.lantai}</td><td>${r.no_kamar}</td><td>${esc(k.nama_penghuni)}</td><td>${k.jumlah_orang}</td><td>${fmtDate(k.tanggal_mulai)}</td><td>${fmtDate(k.tanggal_selesai)}</td><td>${esc(k.lama_menetap)}</td>` +
        `<td>${k.sisa_hari_kontrak < 0 ? '<span class="pill pill-err">Berakhir</span>' : k.sisa_hari_kontrak + " hari"}</td>` +
        `<td><div class="owner-table-actions"><button type="button" class="btn btn-ghost btn-sm" data-file="/files/penghuni/${k.penghuni_id}/foto_ktp">KTP</button><button type="button" class="btn btn-ghost btn-sm" data-file="/files/penghuni/${k.penghuni_id}/foto_diri">Foto</button><button type="button" class="btn btn-ghost btn-sm" data-file="/files/kontrak/${k.kontrak_id}/bukti_chat">Chat</button><button type="button" class="btn btn-ghost btn-sm" data-file="/files/kontrak/${k.kontrak_id}/bukti_bayar">Bayar</button></div></td>` +
        `<td><button type="button" class="btn btn-danger btn-sm" data-act="akhiri-kontrak" data-id="${k.kontrak_id}">Akhiri</button></td></tr>`; }).join("") + "</tbody></table>"
    : '<p class="muted">Belum ada penghuni dengan kontrak aktif.</p>';
}

/* ---------- Peminat ---------- */
async function fetchPeminat() {
  if (!own.kosId) return;
  try {
    own.peminat = await api("/owner/peminat?kos_id=" + own.kosId);
    const n = own.peminat.filter((p) => p.status === "MENUNGGU_ACC").length;
    const b = $("#peminatCount");
    b.hidden = !n;
    b.textContent = n;
  } catch { /* diam */ }
}
async function renderOwnerPeminat() {
  await fetchPeminat();
  const wa = (n) => "https://wa.me/" + String(n).replace(/\D/g, "").replace(/^0/, "62");
  const filtered = filterByTahunBulan(own.peminat, (p) => p.created_at, "peminat");
  const bar = renderFilterBar("peminat", own.peminat, (p) => p.created_at);

  $("#ownerPeminat").innerHTML = bar + (filtered.length
    ? '<table class="table"><thead><tr><th>Nama</th><th>No. WhatsApp</th><th>Tipe kamar</th><th>Tanggal pengajuan</th><th>Keterangan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' +
      filtered.map((p) => {
        let aksi = "";
        if (p.status === "MENUNGGU_ACC") {
          const opts = p.kamar_tersedia.map((k) => `<option value="${k.id}">Lt ${k.lantai} · No. ${k.no}</option>`).join("");
          aksi = `<div class="owner-table-actions">${opts ? `<select data-kamar-for="${p.id}" aria-label="Pilih kamar">${opts}</select>` : '<span class="muted">Kamar penuh</span>'}` +
            `<button type="button" class="btn btn-primary btn-sm" data-act="peminat-acc" data-id="${p.id}" ${opts ? "" : "disabled"}>Setujui (Acc)</button><button type="button" class="btn btn-danger btn-sm" data-act="peminat-tolak" data-id="${p.id}">Batalkan / Tolak</button></div>`;
        } else if (p.status === "DISETUJUI") {
          aksi = `<span class="muted">Lt ${p.lantai} · No. ${p.no_kamar}</span> <button type="button" class="btn btn-danger btn-sm" data-act="peminat-tolak" data-id="${p.id}">Batalkan</button>`;
        }
        return `<tr><td>${esc(p.nama_pencari)}</td><td><a href="${wa(p.wa_pencari)}" target="_blank" rel="noopener">${esc(p.wa_pencari)}</a></td><td>${esc(p.nama_tipe)}</td><td>${fmtDateTime(p.created_at)}</td><td class="wrap">${esc(p.keterangan || "-")}</td><td>${pill(p.status)}</td><td>${aksi}</td></tr>`;
      }).join("") + "</tbody></table>"
    : '<p class="muted">Tidak ada peminat pada tahun/bulan yang dipilih.</p>');
}
ACTIONS["peminat-acc"] = async (el) => {
  const sel = $(`[data-kamar-for="${el.dataset.id}"]`);
  try { await api(`/owner/peminat/${el.dataset.id}/acc`, { method: "POST", body: { kamar_id: sel ? Number(sel.value) : undefined } }); toast("Peminat disetujui", "ok"); await loadOwnerKos(); renderOwnerPeminat(); }
  catch (err) { toast(err.message, "error"); }
};
ACTIONS["peminat-tolak"] = async (el) => {
  if (!confirm("Batalkan / tolak pengajuan ini?")) return;
  try { await api(`/owner/peminat/${el.dataset.id}/tolak`, { method: "POST" }); toast("Pengajuan dibatalkan", "ok"); await loadOwnerKos(); renderOwnerPeminat(); }
  catch (err) { toast(err.message, "error"); }
};
ACTIONS["pesan-selesai"] = async (el) => {
  try { await api(`/owner/pesan/${el.dataset.id}/selesai`, { method: "POST" }); toast("Terima kasih, pesan ditandai selesai", "ok"); await loadOwnerAlerts(); }
  catch (err) { toast(err.message, "error"); }
};
ACTIONS["goto-langganan"] = () => showOwnerTab("langganan");

/* ---------- Tagihan & listrik (token / pascabayar kWh) ---------- */
async function renderOwnerTagihan() {
  const el = $("#ownerTagihan");
  el.innerHTML = '<div class="loading">Memuat…</div>';
  let rows;
  try { rows = await api("/owner/tagihan?kos_id=" + own.kosId); } catch (e) { el.innerHTML = `<div class="preview-error">${esc(e.message)}</div>`; return; }

  const filtered = filterByTahunBulan(rows, (t) => t.periode, "tagihan");
  const bar = renderFilterBar("tagihan", rows, (t) => t.periode);

  el.innerHTML = bar + (filtered.length
    ? '<table class="table"><thead><tr><th>Periode</th><th>Lt/Kamar</th><th>Penghuni</th><th>Listrik</th><th class="r">kWh awal</th><th class="r">kWh akhir</th><th class="r">Sewa</th><th class="r">Biaya listrik</th><th class="r">Tambahan</th><th class="r">Total</th><th>Jatuh tempo</th><th>Status</th><th></th></tr></thead><tbody>' +
      filtered.map((t) => {
        const pasca = t.jenis_listrik === "PASCABAYAR";
        const num = (f, v) => `<input class="cell-input" type="number" min="0" step="${f.startsWith("kwh") ? "0.1" : "1000"}" data-tf="${f}" value="${v ?? ""}" />`;
        return `<tr data-tid="${t.id_tagihan}"><td>${fmtMonth(t.periode)}</td><td>${t.lantai} / ${t.no_kamar}</td><td>${esc(t.nama_penghuni || "-")}</td>` +
          `<td>${pasca ? `<span class="pill pill-info">Pascabayar</span><br><small class="muted">${rupiah(t.tarif_kwh)}/kWh</small>` : '<span class="pill pill-gray">Token</span>'}</td>` +
          `<td class="r">${pasca ? num("kwh_awal", t.kwh_awal) : "—"}</td><td class="r">${pasca ? num("kwh_akhir", t.kwh_akhir) : "—"}</td><td class="r">${rupiah(t.biaya_sewa)}</td>` +
          `<td class="r">${pasca ? `<b>${rupiah(t.biaya_listrik)}</b>${t.kwh_awal != null && t.kwh_akhir != null ? `<br><small class="muted">${fmtKwh(t.kwh_akhir - t.kwh_awal)} kWh</small>` : ""}` : num("biaya_listrik", t.biaya_listrik)}</td>` +
          `<td class="r">${num("biaya_tambahan", t.biaya_tambahan)}</td><td class="r"><b>${rupiah(t.total_tagihan)}</b></td><td>${fmtDate(t.jatuh_tempo)}</td><td>${pill(t.status_pembayaran)}</td>` +
          `<td><div class="owner-table-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="tagihan-simpan" data-id="${t.id_tagihan}">Simpan</button><button type="button" class="btn btn-ghost btn-sm" data-act="tagihan-status" data-id="${t.id_tagihan}" data-st="${t.status_pembayaran === "LUNAS" ? "BELUM_LUNAS" : "LUNAS"}">${t.status_pembayaran === "LUNAS" ? "Tandai belum lunas" : "Tandai lunas"}</button></div></td></tr>`;
      }).join("") + "</tbody></table>"
    : '<p class="muted">Tidak ada tagihan pada tahun/bulan yang dipilih.</p>');
}
ACTIONS["tagihan-simpan"] = async (el) => {
  const row = el.closest("tr");
  const body = {};
  $$("[data-tf]", row).forEach((i) => { body[i.dataset.tf] = i.value; });
  try { await api("/owner/tagihan/" + el.dataset.id, { method: "PUT", body }); toast("Tagihan disimpan", "ok"); renderOwnerTagihan(); }
  catch (err) { toast(err.message, "error"); }
};
ACTIONS["tagihan-status"] = async (el) => {
  try { await api("/owner/tagihan/" + el.dataset.id, { method: "PUT", body: { status_pembayaran: el.dataset.st } }); toast("Status diperbarui", "ok"); renderOwnerTagihan(); }
  catch (err) { toast(err.message, "error"); }
};
ACTIONS["tagihan-generate"] = async () => {
  try { const r = await api("/owner/tagihan/generate", { method: "POST", body: { kos_id: own.kosId } }); toast(r.dibuat + " tagihan baru dibuat", "ok"); renderOwnerTagihan(); }
  catch (err) { toast(err.message, "error"); }
};

/* ---------- Lokasi bertingkat pada formulir pemilik ---------- */
let locSeq = 0;
function locFields(k = {}) {
  const id = "dlk" + ++locSeq;
  const opt = (arr, cur) => arr.map((x) => `<option ${x === cur ? "selected" : ""}>${esc(x)}</option>`).join("");
  const provs = k.pulau && LOKASI[k.pulau] ? Object.keys(LOKASI[k.pulau]) : [];
  const kotas = (k.pulau && k.provinsi && LOKASI[k.pulau] && LOKASI[k.pulau][k.provinsi]) || [];
  return '<div class="form-row">' +
    `<div class="field"><label>Pulau</label><select name="pulau" data-loc="pulau" required><option value="">Pilih pulau</option>${opt(Object.keys(LOKASI), k.pulau)}</select></div>` +
    `<div class="field"><label>Provinsi</label><select name="provinsi" data-loc="provinsi" required><option value="">Pilih provinsi</option>${opt(provs, k.provinsi)}</select></div></div>` +
    `<div class="field"><label>Kota / Kabupaten</label><input type="text" name="kota" list="${id}" value="${esc(k.kota || "")}" placeholder="Pilih dari saran atau ketik sendiri" required /><datalist id="${id}">${kotas.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></div>`;
}
function updateLoc(form, changed) {
  const { pulau, provinsi, kota } = form.elements;
  if (changed === "pulau") {
    const provs = pulau.value && LOKASI[pulau.value] ? Object.keys(LOKASI[pulau.value]) : [];
    provinsi.innerHTML = '<option value="">Pilih provinsi</option>' + provs.map((p) => `<option>${esc(p)}</option>`).join("");
    kota.value = "";
  }
  const cities = (LOKASI[pulau.value] || {})[provinsi.value] || [];
  $("datalist", form).innerHTML = cities.map((c) => `<option value="${esc(c)}">`).join("");
}

/* ---------- Pengaturan Kos: informasi, pengingat, satuan, tipe kamar ---------- */
function suggestRooms(n, lantaiAwal) {
  const used = new Set(own.d.kamar.map((k) => k.no_kamar));
  const perFloor = {};
  own.d.kamar.forEach((k) => { perFloor[k.lantai] = (perFloor[k.lantai] || 0) + 1; });
  const out = [];
  for (let lt = lantaiAwal; lt <= MAX_LANTAI && out.length < n; lt++) {
    let seq = 1;
    while (out.length < n && (perFloor[lt] || 0) + out.filter((r) => r.lantai === lt).length < MAX_PER_LANTAI) {
      const no = lt * 100 + seq++;
      if (no > 9999) break;
      if (used.has(no)) continue;
      used.add(no);
      out.push({ no_kamar: no, lantai: lt });
    }
  }
  return out;
}
const roomRowHtml = (r) =>
  `<div class="room-row"><label>No. kamar <input type="number" name="r_no" min="1" max="9999" value="${r.no_kamar}" required /></label><label>Lantai <input type="number" name="r_lantai" min="1" max="${MAX_LANTAI}" value="${r.lantai}" required /></label></div>`;

function tipeForm(t) {
  const edit = Boolean(t);
  t = t || { kapasitas: 3, jenis_listrik: "TOKEN", tarif_kwh: 1500, fasilitas: [], detail_km: [], harga_dp: 0, harga_deposit: 0 };
  const kmDalam = t.fasilitas.includes("Kamar mandi dalam");
  const lainFas = t.fasilitas.filter((f) => !FAS_KAMAR.includes(f)).join(", ");
  const lainKm = t.detail_km.filter((f) => !DETAIL_KM.includes(f)).join(", ");
  const num = (name, label, v, extra = "") => `<div class="field"><label>${label}</label><input type="number" name="${name}" min="0" value="${v ?? ""}" ${extra} /></div>`;
  const myRooms = edit ? own.d.kamar.filter((k) => k.tipe_id === t.id) : [];
  return `<form data-form="${edit ? "tipe-edit" : "tipe-new"}" ${edit ? `data-id="${t.id}"` : ""} class="stack">` +
    `<div class="form-row"><div class="field"><label>Nama tipe kamar</label><input type="text" name="nama" required value="${esc(t.nama || "")}" placeholder="mis. Standar, Deluxe" /></div>` +
    `<div class="field"><label>Kapasitas (maks. 3 orang)</label><select name="kapasitas">${[1, 2, 3].map((n) => `<option ${n === t.kapasitas ? "selected" : ""}>${n}</option>`).join("")}</select></div></div>` +
    '<h4>Harga sewa</h4><div class="form-row">' + num("harga", "Per bulan (Rp) *", t.harga, "required") + num("harga_mingguan", "Per minggu (opsional)", t.harga_mingguan) + "</div>" +
    '<div class="form-row">' + num("harga_harian", "Per hari (opsional)", t.harga_harian) + "<div></div></div>" +
    '<div class="form-row">' + num("harga_dp", "DP (Rp)", t.harga_dp) + num("harga_deposit", "Deposit (Rp)", t.harga_deposit) + "</div>" +
    '<h4>Listrik</h4><div class="check-row">' +
    `<label><input type="radio" name="jenis_listrik" value="TOKEN" ${t.jenis_listrik === "TOKEN" ? "checked" : ""} /> Token (penghuni isi sendiri)</label>` +
    `<label><input type="radio" name="jenis_listrik" value="PASCABAYAR" ${t.jenis_listrik === "PASCABAYAR" ? "checked" : ""} /> Meteran listrik pascabayar (kWh awal & akhir)</label></div>` +
    `<div class="field" data-pasca-box ${t.jenis_listrik === "PASCABAYAR" ? "" : "hidden"}><label>Tarif per kWh (Rp)</label><input type="number" name="tarif_kwh" min="0" value="${t.tarif_kwh}" /></div>` +
    `<h4>Fasilitas kamar</h4>${checks("fas", FAS_KAMAR, t.fasilitas)}<div class="field"><label>Fasilitas lain (pisahkan koma)</label><input type="text" name="fas_lain" value="${esc(lainFas)}" /></div>` +
    `<div data-km-box ${kmDalam ? "" : "hidden"}><h4>Detail kamar mandi dalam</h4>${checks("km", DETAIL_KM, t.detail_km)}<div class="field"><label>Lainnya (pisahkan koma)</label><input type="text" name="km_lain" value="${esc(lainKm)}" /></div></div>` +
    '<h4>Foto kamar</h4>' +
    `<div class="field"><label>Foto kamar ${edit ? "" : "<b>(wajib, 1–3 foto)</b>"}</label><input type="file" name="foto_kamar" accept="image/jpeg,image/png,image/webp" multiple data-max="3" />${thumbs(t.foto_kamar)}</div>` +
    `<div class="field"><label>Foto kamar mandi dalam (jika ada, maks. 2)</label><input type="file" name="foto_dalam" accept="image/jpeg,image/png,image/webp" multiple data-max="2" />${thumbs(t.foto_dalam)}</div>` +
    `<div class="field"><label>Foto depan kamar ${edit ? "" : "<b>(wajib, 1–3 foto)</b>"}</label><input type="file" name="foto_depan" accept="image/jpeg,image/png,image/webp" multiple data-max="3" />${thumbs(t.foto_depan)}${edit ? "<small>Pilih file baru hanya jika ingin mengganti foto lama.</small>" : ""}</div>` +
    `<h4>${edit ? "Kamar tipe ini" : "Jumlah kamar, nomor & lantai"}</h4>` +
    (edit ? `<div class="chips" style="margin-bottom:8px">${myRooms.map((k) => `<span class="chip">Lt ${k.lantai} · ${k.no_kamar}</span>`).join("") || '<span class="muted">Belum ada kamar</span>'}</div><p class="muted" style="margin:0 0 6px">Tambah kamar baru untuk tipe ini:</p>` : "") +
    '<div class="room-builder"><label>Jumlah kamar <input type="number" name="r_count" min="1" max="45" value="1" /></label><label>Mulai lantai <input type="number" name="r_start" min="1" max="20" value="1" /></label>' +
    '<button type="button" class="btn btn-ghost btn-sm" data-act="rooms-build">Buat daftar kamar</button></div>' +
    `<div data-rooms class="rooms-list"></div><small class="muted">Total kamar kos maks. ${MAX_ROOMS}; maks. ${MAX_PER_LANTAI} kamar per lantai; maks. ${MAX_LANTAI} lantai. Nomor & lantai bisa diedit sebelum disimpan.</small>` +
    `<div class="actions"><button type="submit" class="btn btn-primary">${edit ? "Simpan perubahan tipe" : "Tambah tipe kamar"}</button>` +
    (edit ? `<button type="button" class="btn btn-danger" data-act="tipe-hapus" data-id="${t.id}">Hapus tipe</button>` : "") + "</div></form>";
}

ACTIONS["rooms-build"] = (el) => {
  const form = el.closest("form");
  const n = Number(form.elements.r_count.value), start = Number(form.elements.r_start.value || 1);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PER_LANTAI) return toast(`Jumlah kamar 1–${MAX_PER_LANTAI} per pembuatan`, "error");
  if (own.d.kamar.length + n > MAX_ROOMS) return toast(`Total kamar kos maksimal ${MAX_ROOMS} (sudah ada ${own.d.kamar.length})`, "error");
  const rooms = suggestRooms(n, Math.min(Math.max(start, 1), MAX_LANTAI));
  if (rooms.length < n) toast("Lantai tersedia tidak cukup, kurangi jumlah kamar", "error");
  $("[data-rooms]", form).innerHTML = rooms.map(roomRowHtml).join("");
};
ACTIONS["tipe-hapus"] = async (el) => {
  if (!confirm("Hapus tipe kamar ini?")) return;
  try { await api("/owner/tipe/" + el.dataset.id, { method: "DELETE" }); toast("Tipe dihapus", "ok"); await loadOwnerKos(); }
  catch (err) { toast(err.message, "error"); }
};

function renderSettings() {
  const { kos, tipe } = own.d;
  $("#ownerSettings").innerHTML =
    `<div class="card-panel"><h3>Informasi kos</h3><form data-form="kos-info" class="stack"><div class="form-row"><div class="field"><label>Nama kos</label><input type="text" name="nama" required minlength="3" value="${esc(kos.nama)}" /></div>` +
    `<div class="field"><label>Jenis</label><select name="jenis">${["Putra", "Putri", "Campur"].map((j) => `<option ${j === kos.jenis ? "selected" : ""}>${j}</option>`).join("")}</select></div></div>` +
    `${locFields(kos)}<div class="field"><label>Alamat</label><input type="text" name="alamat" value="${esc(kos.alamat || "")}" /></div>` +
    '<button type="submit" class="btn btn-primary">Simpan informasi</button><p class="muted" style="margin:0">Foto, deskripsi, peraturan, dan fasilitas umum diatur di menu <b>Tambahkan Properti</b>.</p></form></div>' +
    `<div class="split"><div class="card-panel"><h3>Satuan sewa yang diizinkan</h3><p class="muted">Pilihan satuan lama menetap bagi calon penyewa.</p><form data-form="kos-satuan" class="stack">${checks("satuan", ["HARI", "MINGGU", "BULAN"], kos.satuan_diizinkan, { HARI: "Harian", MINGGU: "Mingguan", BULAN: "Bulanan" })}<button type="submit" class="btn btn-primary">Simpan satuan</button></form></div>` +
    `<div class="card-panel"><h3>Pengingat sewa habis</h3><p class="muted">Notifikasi web + email saat sisa kontrak ≤ nilai ini.</p><form data-form="kos-reminder" class="stack"><div class="form-row"><div class="field"><label>Angka</label><input type="number" name="reminder_nilai" min="1" max="1000" required value="${kos.reminder_nilai}" /></div><div class="field"><label>Satuan</label><select name="reminder_satuan">${["JAM", "HARI", "MINGGU", "BULAN"].map((s) => `<option value="${s}" ${s === kos.reminder_satuan ? "selected" : ""}>${SATUAN_LABEL[s]}</option>`).join("")}</select></div></div>` +
    '<div class="actions"><button type="submit" class="btn btn-primary">Simpan pengingat</button><button type="button" class="btn btn-ghost" data-act="run-reminder">Jalankan pengecekan sekarang</button></div></form></div></div>' +
    `<div class="card-panel"><div class="section-head"><div><h3>Tipe kamar</h3><p class="muted">Kamar kos: ${own.d.kamar.length} / ${MAX_ROOMS}</p></div></div>` +
    (tipe.map((t) => `<details class="tile" style="margin-bottom:10px"><summary><b>${esc(t.nama)}</b> · ${rupiah(t.harga)}/bln · ${t.jumlah_kamar} kamar · ${t.jenis_listrik === "PASCABAYAR" ? "listrik pascabayar" : "listrik token"}</summary><div style="margin-top:12px">${tipeForm(t)}</div></details>`).join("") || '<p class="muted">Belum ada tipe kamar. Tambahkan tipe pertama di bawah.</p>') +
    `<details class="tile" ${tipe.length ? "" : "open"}><summary><b>+ Tambah tipe kamar</b></summary><div style="margin-top:12px">${tipeForm(null)}</div></details></div>`;
}

ACTIONS["run-reminder"] = async () => {
  try { const r = await api("/owner/reminder/run", { method: "POST" }); toast(`Terdeteksi ${r.kontrak_terdeteksi} kontrak · ${r.notifikasi_baru} notifikasi baru · ${r.email_terkirim} email`, "ok"); loadNotif(); }
  catch (err) { toast(err.message, "error"); }
};

const splitList = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
function checkFiles(form, name, { min = 0, max, label }) {
  const n = form.elements[name] ? form.elements[name].files.length : 0;
  if (n < min) return `${label}: unggah minimal ${min} foto`;
  if (n > max) return `${label}: maksimal ${max} foto`;
  return "";
}
async function afterOwnerSave(msg) {
  toast(msg, "ok");
  own.list = await api("/owner/kos");
  if (own.d) await loadOwnerKos(); else await loadOwner();
}

FORMS["kos-info"] = async (form) => {
  const body = Object.fromEntries(new FormData(form));
  try { await api("/owner/kos/" + own.kosId, { method: "PUT", body }); await afterOwnerSave("Informasi kos disimpan"); } catch (err) { toast(err.message, "error"); }
};
FORMS["kos-satuan"] = async (form) => {
  try { await api("/owner/kos/" + own.kosId, { method: "PUT", body: { satuan_diizinkan: new FormData(form).getAll("satuan") } }); await afterOwnerSave("Satuan sewa disimpan"); } catch (err) { toast(err.message, "error"); }
};
FORMS["kos-reminder"] = async (form) => {
  const f = Object.fromEntries(new FormData(form));
  try { await api("/owner/kos/" + own.kosId, { method: "PUT", body: { reminder_nilai: Number(f.reminder_nilai), reminder_satuan: f.reminder_satuan } }); await afterOwnerSave("Pengingat disimpan"); } catch (err) { toast(err.message, "error"); }
};

async function submitTipe(form, isNew) {
  const e = form.elements;
  const err = (isNew && (checkFiles(form, "foto_kamar", { min: 1, max: 3, label: "Foto kamar" }) || checkFiles(form, "foto_depan", { min: 1, max: 3, label: "Foto depan kamar" })))
    || checkFiles(form, "foto_kamar", { max: 3, label: "Foto kamar" }) || checkFiles(form, "foto_dalam", { max: 2, label: "Foto kamar mandi dalam" })
    || checkFiles(form, "foto_depan", { max: 3, label: "Foto depan kamar" });
  if (err) return toast(err, "error");
  const rows = $$(".room-row", form).map((r) => ({ no_kamar: Number($('[name="r_no"]', r).value), lantai: Number($('[name="r_lantai"]', r).value) }));
  if (isNew && !rows.length) return toast("Klik “Buat daftar kamar” lalu isi nomor & lantai kamar", "error");
  const fd = new FormData();
  ["nama", "kapasitas", "harga", "harga_mingguan", "harga_harian", "harga_dp", "harga_deposit", "tarif_kwh"].forEach((n) => fd.append(n, e[n].value));
  fd.append("jenis_listrik", e.jenis_listrik.value);
  const fas = [...$$('[name="fas"]:checked', form).map((c) => c.value), ...splitList(e.fas_lain.value)];
  fd.append("fasilitas", JSON.stringify(fas));
  fd.append("detail_km", JSON.stringify(fas.includes("Kamar mandi dalam") ? [...$$('[name="km"]:checked', form).map((c) => c.value), ...splitList(e.km_lain.value)] : []));
  fd.append(isNew ? "kamar" : "kamar_baru", JSON.stringify(rows));
  ["foto_kamar", "foto_dalam", "foto_depan"].forEach((n) => [...e[n].files].forEach((f) => fd.append(n, f)));
  const btn = $("button[type=submit]", form);
  if (btn) btn.disabled = true;
  try {
    await api(isNew ? `/owner/kos/${own.kosId}/tipe` : "/owner/tipe/" + form.dataset.id, { method: isNew ? "POST" : "PUT", form: fd });
    await afterOwnerSave(isNew ? "Tipe kamar & kamar berhasil ditambahkan" : "Tipe kamar disimpan");
  } catch (er) {
    toast(er.message, "error");
    if (btn) btn.disabled = false;
  }
}
FORMS["tipe-new"] = (form) => submitTipe(form, true);
FORMS["tipe-edit"] = (form) => submitTipe(form, false);

/* ---------- Menu Tambahkan Properti ---------- */
const photoField = (name, label, max, current, req) =>
  `<div class="field"><label>${label} ${req ? "<b>(wajib)</b>" : ""}</label><input type="file" name="${name}" accept="image/jpeg,image/png,image/webp" ${max > 1 ? "multiple" : ""} data-max="${max}" />${thumbs(current)}<small>${max > 1 ? `Maks. ${max} foto. ` : ""}JPG/PNG/WEBP, maks. 5 MB per foto.${current && current.length ? " Pilih file baru hanya jika ingin mengganti." : ""}</small></div>`;
const docRow = () => '<div class="doc-row"><input type="text" name="dok_judul" maxlength="120" placeholder="Judul dokumen (mis. Pendataan anak kos)" /><input type="file" name="dok_file" accept="application/pdf,image/jpeg,image/png,image/webp" /></div>';

function propertiForm(k) {
  const edit = Boolean(k);
  const f = (k && k.foto) || {};
  k = k || {};
  return `<form data-form="properti" ${edit ? `data-id="${k.id}"` : ""} class="stack">` +
    `<div class="form-row"><div class="field"><label>Nama kos</label><input type="text" name="nama" required minlength="3" value="${esc(k.nama || "")}" /></div>` +
    `<div class="field"><label>Jenis</label><select name="jenis">${["Putra", "Putri", "Campur"].map((j) => `<option ${j === k.jenis ? "selected" : ""}>${j}</option>`).join("")}</select></div></div>` +
    `${locFields(k)}<div class="field"><label>Alamat lengkap</label><input type="text" name="alamat" value="${esc(k.alamat || "")}" /></div>` +
    `<div class="field"><label>Deskripsi kos <b>(wajib)</b></label><textarea name="deskripsi" required minlength="10" maxlength="3000">${esc(k.deskripsi || "")}</textarea></div>` +
    `<div class="field"><label>Peraturan kos <b>(wajib)</b></label><textarea name="peraturan" required minlength="5" maxlength="3000" placeholder="mis. jam malam, tamu, kebersihan">${esc(k.peraturan || "")}</textarea></div>` +
    `<h4>Fasilitas umum kos</h4><p class="muted" style="margin:0">Fasilitas bersama saja. AC / kamar mandi diatur pada tipe kamar.</p>${checks("fum", FAS_UMUM, k.fasilitas_umum || [])}` +
    '<h4>Foto tampak kos</h4><div class="photo-grid">' +
    photoField("p_depan", "Foto depan", 1, f.DEPAN, !edit) + photoField("p_kanan", "Foto samping kanan", 1, f.KANAN, !edit) + photoField("p_kiri", "Foto samping kiri", 1, f.KIRI, !edit) + "</div>" +
    '<div class="photo-grid">' + photoField("p_parkir", "Foto garasi / parkiran (minimal 1)", 3, f.PARKIR, !edit) + photoField("p_lingkungan", "Foto lingkungan kos (minimal 1)", 3, f.LINGKUNGAN, !edit) +
    photoField("p_km_luar", "Foto kamar mandi luar (jika ada)", 5, f.KM_LUAR, false) + "</div>" +
    `<h4>Dokumen yang diperlukan <span class="muted" style="font-weight:400">(boleh dilewati jika belum ada)</span></h4>` +
    (edit && k.dokumen.length ? `<div class="doc-links" style="margin-bottom:8px">${k.dokumen.map((d) => `<span class="doc-chip"><button type="button" class="link-btn" data-file="/dokumen/${d.id}">${esc(d.judul)}</button> <button type="button" class="mini" data-act="dok-hapus" data-id="${d.id}" data-kos="${k.id}" aria-label="Hapus dokumen">✕</button></span>`).join("")}</div>` : "") +
    `<div data-docs>${docRow()}</div><button type="button" class="btn btn-ghost btn-sm" data-act="dok-tambah">+ Tambah dokumen</button>` +
    `<div class="actions"><button type="submit" class="btn btn-primary">${edit ? "Simpan perubahan properti" : "Simpan properti"}</button>${edit ? '<button type="button" class="btn btn-ghost" data-act="properti-batal">Batal ubah</button>' : ""}</div></form>`;
}

async function renderProperti() {
  const el = $("#ownerProperti");
  el.innerHTML = '<div class="loading">Memuat…</div>';
  try { own.props = await api("/owner/properti"); } catch (e) { el.innerHTML = `<div class="preview-error">${esc(e.message)}</div>`; return; }
  const editing = own.editProp && own.props.find((p) => p.id === own.editProp);
  el.innerHTML = '<div class="stack">' +
    (own.props.length ? `<div class="card-panel"><h3>Properti saya</h3><div class="prop-list">${own.props.map((p) =>
      `<div class="prop-item"><img src="${esc((p.foto.DEPAN || [])[0] || "oikos_mark.png")}" alt="" /><div><b>${esc(p.nama)}</b> ${p.is_active ? "" : '<span class="pill pill-err">NONAKTIF</span>'}<br><small class="muted">${esc(p.kota || "-")}, ${esc(p.provinsi || "-")} · ${esc(p.jenis)}</small></div>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-act="properti-ubah" data-id="${p.id}">Ubah foto & info</button></div>`).join("")}</div></div>` : "") +
    `<div class="card-panel"><h3>${editing ? "Ubah properti: " + esc(editing.nama) : "Tambahkan properti baru"}</h3>` +
    `<p class="muted">${editing ? "Kosongkan kolom foto yang tidak ingin diganti." : "Lengkapi data properti. Setelah disimpan, tambahkan tipe kamar & nomor kamar di menu Pengaturan Kos."}</p>${propertiForm(editing || null)}</div></div>`;
}
ACTIONS["properti-ubah"] = (el) => { own.editProp = Number(el.dataset.id); renderProperti(); window.scrollTo({ top: 0, behavior: "smooth" }); };
ACTIONS["properti-batal"] = () => { own.editProp = null; renderProperti(); };
ACTIONS["dok-tambah"] = (el) => { $("[data-docs]", el.closest("form")).insertAdjacentHTML("beforeend", docRow()); };
ACTIONS["dok-hapus"] = async (el) => {
  if (!confirm("Hapus dokumen ini?")) return;
  try { await api(`/owner/properti/${el.dataset.kos}/dokumen/${el.dataset.id}`, { method: "DELETE" }); toast("Dokumen dihapus", "ok"); renderProperti(); }
  catch (err) { toast(err.message, "error"); }
};

FORMS["properti"] = async (form) => {
  const edit = Boolean(form.dataset.id);
  const e = form.elements;
  const err = (edit ? "" : checkFiles(form, "p_depan", { min: 1, max: 1, label: "Foto depan" }) || checkFiles(form, "p_kanan", { min: 1, max: 1, label: "Foto samping kanan" }) ||
      checkFiles(form, "p_kiri", { min: 1, max: 1, label: "Foto samping kiri" }) || checkFiles(form, "p_parkir", { min: 1, max: 3, label: "Foto garasi/parkiran" }) ||
      checkFiles(form, "p_lingkungan", { min: 1, max: 3, label: "Foto lingkungan" })) ||
    checkFiles(form, "p_depan", { max: 1, label: "Foto depan" }) || checkFiles(form, "p_kanan", { max: 1, label: "Foto samping kanan" }) || checkFiles(form, "p_kiri", { max: 1, label: "Foto samping kiri" }) ||
    checkFiles(form, "p_parkir", { max: 3, label: "Foto garasi/parkiran" }) || checkFiles(form, "p_lingkungan", { max: 3, label: "Foto lingkungan" }) || checkFiles(form, "p_km_luar", { max: 5, label: "Foto kamar mandi luar" });
  if (err) return toast(err, "error");
  const fd = new FormData();
  ["nama", "jenis", "pulau", "provinsi", "kota", "alamat", "deskripsi", "peraturan"].forEach((n) => fd.append(n, e[n].value));
  fd.append("fasilitas_umum", JSON.stringify($$('[name="fum"]:checked', form).map((c) => c.value)));
  ["p_depan", "p_kanan", "p_kiri", "p_parkir", "p_lingkungan", "p_km_luar"].forEach((n) => [...e[n].files].forEach((f) => fd.append(n, f)));
  $$(".doc-row", form).forEach((r) => {            // baris tanpa file dilewati (boleh skip)
    const file = $('[name="dok_file"]', r).files[0];
    if (!file) return;
    fd.append("dokumen_judul", $('[name="dok_judul"]', r).value.trim() || file.name);
    fd.append("dokumen", file);
  });
  const btn = $("button[type=submit]", form);
  if (btn) btn.disabled = true;
  try {
    const k = await api(edit ? "/owner/properti/" + form.dataset.id : "/owner/properti", { method: edit ? "PUT" : "POST", form: fd });
    own.editProp = null;
    own.kosId = k.id;
    toast(edit ? "Properti diperbarui" : "Properti tersimpan. Lanjut tambahkan tipe kamar di Pengaturan Kos.", "ok");
    own.list = await api("/owner/kos");
    own.tab = edit ? "properti" : "pengaturan";
    await loadOwnerKos();
  } catch (er) {
    toast(er.message, "error");
    if (btn) btn.disabled = false;
  }
};

/* ---------- Langganan Oikos (freemium: trial 30 hari -> QRIS Midtrans) ---------- */
async function renderLangganan() {
  const el = $("#ownerSub2");
  el.innerHTML = '<div class="loading">Memuat…</div>';
  let s;
  try { s = await api("/subscription/me"); own.sub = s; } catch (e) { el.innerHTML = `<div class="preview-error">${esc(e.message)}</div>`; return; }
  const info = {
    TRIAL: `<b>Masa percobaan gratis</b> — gratis sampai ${fmtDate(s.aktif_sampai)} (sisa ${s.sisa_hari} hari). Bayar lebih awal pun aman: masa berbayar dihitung mulai setelah trial berakhir.`,
    AKTIF: `<b>Langganan aktif</b> sampai ${fmtDate(s.aktif_sampai)} (sisa ${s.sisa_hari} hari).`,
    NONAKTIF: "<b>Langganan nonaktif</b> — masa aktif habis, kos Anda tidak tampil di pencarian. Bayar untuk mengaktifkan kembali.",
  }[s.status];
  const btn = { TRIAL: "Bayar / perpanjang sekarang", AKTIF: `Perpanjang ${s.durasi_hari} hari`, NONAKTIF: "Bayar & aktifkan kembali" }[s.status];

  const riwayat = s.riwayat || [];
  const filtered = filterByTahunBulan(riwayat, (r) => r.created_at, "langganan");
  const bar = renderFilterBar("langganan", riwayat, (r) => r.created_at);

  el.innerHTML = '<div class="stack"><div class="card-panel"><div class="section-head"><div><h3>Langganan Oikos</h3>' +
    `<p class="muted">Pemilik baru gratis 30 hari pertama, selanjutnya ${rupiah(s.harga)} / ${s.durasi_hari} hari via QRIS dinamis (Midtrans Sandbox). Admin & penyewa tidak dikenai biaya.</p></div>${pill(s.status)}</div>` +
    `<p>${info}</p><div class="actions"><button type="button" class="btn btn-primary" data-act="bayar-qris">${btn}</button></div></div>` +
    `<div class="card-panel"><h3>Riwayat pembayaran</h3>${bar}<div class="table-wrap">` +
    (filtered.length ? '<table class="table"><thead><tr><th>ID transaksi</th><th class="r">Nominal</th><th>Status</th><th>Dibuat</th><th>Dibayar</th><th></th></tr></thead><tbody>' +
      filtered.map((r) => `<tr><td>${esc(r.order_id)}</td><td class="r">${rupiah(r.gross_amount)}</td><td>${pill(r.status)}</td><td>${fmtDateTime(r.created_at)}</td><td>${fmtDateTime(r.paid_at)}</td>` +
        `<td>${r.status === "PENDING" && r.qris_url ? '<button type="button" class="btn btn-ghost btn-sm" data-act="bayar-qris">Lihat QR</button>' : ""}</td></tr>`).join("") + "</tbody></table>"
      : '<p class="muted">Tidak ada transaksi pada tahun/bulan yang dipilih.</p>') + "</div></div></div>";
}
ACTIONS["bayar-qris"] = () => bayarQris();


/* ---------- SVG pintu kamar (3 penghuni sudah diperbaiki) ---------- */
const NAVY = "#1f3a7a";
const TERRA = "#c4622d";
const SKIN = "#f2c9a0";

function person(p, x) {
  const adult = p.age !== "anak";
  const h = adult ? 34 : 22, w = 12, y = 60 - h, hr = adult ? 5.5 : 4.5, headY = y + hr, cx = x + 6;
  const col = p.g === "L" ? NAVY : TERRA;
  const body = p.g === "L"
    ? `<rect x="${x + 2}" y="${headY + hr + 1}" width="${w - 4}" height="${h - hr * 2 - 9}" rx="2" fill="${col}"/><rect x="${x + 2}" y="50" width="3.5" height="8" fill="#2b3350"/><rect x="${x + w - 5.5}" y="50" width="3.5" height="8" fill="#2b3350"/>`
    : `<path d="M${cx} ${headY + hr + 1} L${x + w} 58 L${x} 58 Z" fill="${col}"/>`;
  const hair = p.g === "P" ? `<path d="M${cx - hr - 1} ${headY + 3} a${hr + 1} ${hr + 1} 0 0 1 ${(hr + 1) * 2} 0 v${hr + 3} h-${(hr + 1) * 2} z" fill="#4a2c1a"/>` : "";
  const cap = p.g === "L" ? `<path d="M${cx - hr} ${headY - 1} a${hr} ${hr} 0 0 1 ${hr * 2} 0 z" fill="#2b1d12"/>` : "";
  return `<g>${body}${hair}<circle cx="${cx}" cy="${headY}" r="${hr}" fill="${SKIN}"/>${cap}</g>`;
}

const LOCKED_DOOR =
  `<svg class="door" viewBox="0 0 60 72" role="img" aria-label="Pintu terkunci"><rect x="6" y="4" width="48" height="66" rx="3" fill="#cdbb9b"/><rect x="11" y="9" width="38" height="61" rx="2" fill="#a48b66"/><rect x="16" y="14" width="12" height="20" rx="1" fill="#b69c76"/><rect x="32" y="14" width="12" height="20" rx="1" fill="#b69c76"/><circle cx="43" cy="46" r="2.2" fill="#6b5535"/><g transform="translate(23 36)"><path d="M3 8V5a5 5 0 0 1 10 0v3" fill="none" stroke="${NAVY}" stroke-width="2.4"/><rect x="0" y="8" width="16" height="12" rx="2.5" fill="${NAVY}"/><circle cx="8" cy="14" r="1.8" fill="#fff"/></g></svg>`;

/*
 * PERBAIKAN BUG (3 penghuni): sebelumnya daun pintu (lebar ±11 unit) digambar SETELAH karakter,
 * sehingga menutupi karakter pertama. Sekarang:
 *  1. daun pintu dipipihkan menjadi sisi engsel setebal 5 unit dan digambar SEBELUM karakter;
 *  2. karakter dipusatkan pada ruang kosong di kanan engsel (x = 32.5);
 *  3. untuk 3 orang, kelompok karakter diskalakan 0,84 terhadap titik pijak agar muat di kusen.
 */
function doorSVG(occ) {
  if (!occ.length) return LOCKED_DOOR;
  const list = occ.slice(0, 3);
  const n = list.length;
  const scale = n === 3 ? 0.84 : 1;
  const step = n === 1 ? 0 : n === 2 ? 15 : 12.5;
  const cx = 32.5;
  const startX = cx - ((n - 1) * step + 12) / 2;
  const people = list.map((p, i) => person(p, startX + i * step)).join("");
  return `<svg class="door" viewBox="0 0 60 72" role="img" aria-label="Pintu terbuka, ${n} penghuni">` +
    '<rect x="6" y="4" width="48" height="66" rx="3" fill="#e9d6b0"/><rect x="11" y="9" width="38" height="61" rx="2" fill="#fff3d6"/>' +
    '<rect x="11" y="62" width="38" height="2" fill="#e0c892"/><path d="M11 9 L16 11 V67 L11 70Z" fill="#a48b66"/>' +
    `<g transform="translate(0 4)"><g transform="translate(${cx} 58) scale(${scale}) translate(${-cx} -58)">${people}</g></g></svg>`;
}


/* ---------- QRIS ---------- */
async function bayarQris() {
  try { showQris(await api("/subscription/create", { method: "POST" })); } catch (e) { toast(e.message, "error"); }
}
function showQris(d) {
  openModal('<div class="qris-box"><h3>Bayar Langganan Oikos</h3><p class="muted">Scan QRIS dengan e-wallet, atau gunakan Midtrans Payment Simulator.</p>' +
    (d.qris_url ? `<img src="${esc(d.qris_url)}" alt="QRIS dinamis Midtrans" />` : '<p class="form-error">Gambar QRIS tidak tersedia</p>') +
    `<div class="kv" style="text-align:left"><div><small>Nominal</small><b>${rupiah(d.amount)}</b></div><div><small>ID transaksi</small><b>${esc(d.order_id)}</b></div><div><small>Berlaku sampai</small><b>${fmtDateTime(d.expiry_time)}</b></div></div>` +
    `<div class="field" style="text-align:left;margin-top:12px"><label>URL gambar QR (untuk simulator)</label><input type="text" readonly value="${esc(d.qris_url || "")}" onclick="this.select()" /></div>` +
    '<p class="form-ok" id="qrisStatus" hidden></p><div class="actions" style="justify-content:center;margin-top:14px"><button type="button" class="btn btn-primary" id="qrisCheck">Cek Status Pembayaran</button><button type="button" class="btn btn-ghost" id="qrisClose">Tutup</button></div></div>');
  $("#qrisClose").onclick = closeModal;
  $("#qrisCheck").onclick = async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const r = await api("/subscription/status/" + encodeURIComponent(d.order_id));
      if (r.status === "SETTLEMENT") { closeModal(); toast("Pembayaran berhasil! Langganan AKTIF.", "ok"); renderLangganan(); return; }
      const s = $("#qrisStatus");
      s.hidden = false;
      s.textContent = r.status === "PENDING" ? "Belum ada pembayaran terdeteksi (status: menunggu)." : "Status transaksi: " + r.status;
    } catch (e) { toast(e.message, "error"); }
    btn.disabled = false;
  };
}


/* ---------- Pratinjau & Export (per 1 kos) ---------- */
const escapeHtml = esc;
function formatCellValue(colName, val) {
  if (val === null || val === undefined || val === "") return '<span class="muted">-</span>';
  if (typeof val === "boolean") return val ? "Ya" : "Tidak";
  if (typeof val === "number" && /harga|sewa|biaya|tarif|tagihan|total|bayar|pemasukan|pengeluaran|saldo|nominal|iuran|listrik/i.test(colName)) return rupiah(val);
  return escapeHtml(val);
}
function tableHtml(rows, fmt = formatCellValue) {
  if (!Array.isArray(rows) || rows.length === 0) return '<div class="preview-empty">Belum ada baris data pada view ini.</div>';
  const cols = Object.keys(rows[0]);
  return '<table class="table"><thead><tr>' + cols.map((c) => `<th>${escapeHtml(c)}</th>`).join("") + "</tr></thead><tbody>" +
    rows.map((row) => "<tr>" + cols.map((c) => `<td>${fmt(c, row[c])}</td>`).join("") + "</tr>").join("") + "</tbody></table>";
}

function initExport() {
  const sheetSelect = $("#sheetSelect"), sheetPreview = $("#sheetPreview"), previewTitle = $("#previewTitle");
  const previewMeta = $("#previewMeta"), previewTableWrap = $("#previewTableWrap");
  const expPreset = $("#expPreset"), expFrom = $("#expFrom"), expTo = $("#expTo");

  const toISO = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

 function applyPreset() {
    const val = expPreset.value;
    if (val === "all") {
      expFrom.value = "";
      expTo.value = "";
      return;
    }
    if (val === "custom") return;

    const year = new Date().getFullYear();
    const month = Number(val); // 0 = Januari ... 11 = Desember
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    expFrom.value = toISO(firstDay);
    expTo.value = toISO(lastDay);
  }

  function buildExportQuery() {
    const p = new URLSearchParams({ kos_id: own.kosId });
    if (expFrom.value) p.set("from", expFrom.value);
    if (expTo.value) p.set("to", expTo.value);
    return p.toString();
  }

  async function loadPreview() {
    const sheet = sheetSelect.value;
    if (!sheet) { sheetPreview.hidden = true; return; }
    const label = sheetSelect.options[sheetSelect.selectedIndex].text.trim();
    sheetPreview.hidden = false;
    previewTitle.textContent = label;
    previewMeta.textContent = "Memuat data dari PostgreSQL...";
    previewTableWrap.innerHTML = '<p class="muted">Mengambil data...</p>';
    try {
      const res = await fetch(`/api/export/preview/${encodeURIComponent(sheet)}?${buildExportQuery()}`, { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal memuat data (HTTP " + res.status + ")");
      previewTitle.textContent = data.label || label;
      const rangeInfo = (expFrom.value || expTo.value) ? ` · ${expFrom.value || "awal"} s/d ${expTo.value || "sekarang"}` : " · semua riwayat";
      previewMeta.textContent = "Kos: " + (data.kos || "-") + rangeInfo + " · sumber view: " + data.view + " · " + data.rows.length + " baris data";
      previewTableWrap.innerHTML = tableHtml(data.rows);
    } catch (err) {
      previewMeta.textContent = "Gagal mengambil data dari database";
      previewTableWrap.innerHTML = '<div class="preview-error">' + escapeHtml(err.message) + "</div>";
    }
  }

  sheetSelect.addEventListener("change", loadPreview);
  expPreset.addEventListener("change", () => { applyPreset(); loadPreview(); });
  [expFrom, expTo].forEach((el) => el.addEventListener("change", () => { expPreset.value = "custom"; loadPreview(); }));

  $("#closePreview").addEventListener("click", () => {
    sheetPreview.hidden = true;
    sheetSelect.value = "";
  });

  const exportBtn = $("#exportBtn"), btnText = $("#btnText"), statusText = $("#statusText");
  exportBtn.addEventListener("click", async () => {
    exportBtn.disabled = true;
    btnText.textContent = "Menyiapkan file Excel...";
    statusText.className = "status-text";
    statusText.textContent = "Mengambil data dari database dan menyusun 4 sheet...";
    try {
      const response = await fetch(`/api/export/laporan?${buildExportQuery()}`, { headers: authHeaders() });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.message || "Gagal export (HTTP " + response.status + ")");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = "laporan_" + (own.d ? own.d.kos.nama : "kos").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") + ".xlsx";
      document.body.appendChild(link); link.click(); link.remove();
      URL.revokeObjectURL(url);
      statusText.className = "status-text success";
      statusText.textContent = "Berhasil! Laporan satu kos sudah mulai diunduh.";
    } catch (err) {
      statusText.className = "status-text error";
      statusText.textContent = "Terjadi kendala: " + err.message;
    } finally { exportBtn.disabled = false; btnText.textContent = "Export Excel (.xlsx)"; }
  });
}