"use strict";
/* =====================================================================
   OIKOS – Frontend (Vanilla JS)
   Bagian 1: utilitas, API, navigasi, autentikasi, notifikasi
   ===================================================================== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const rupiah = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");
const esc = (v) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const fmtDate = (s) =>
  s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "-";
const fmtMonth = (s) =>
  s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("id-ID", { month: "long", year: "numeric" }) : "-";
const fmtDateTime = (s) =>
  s ? new Date(s).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const ROLE_LABEL = { ADMIN: "Admin", PEMILIK: "Pemilik", PENCARI: "Pencari Kos", PENYEWA: "Penyewa" };
const DASH_LABEL = { PENCARI: "Dashboard Pencari", PENYEWA: "Dashboard Penyewa", PEMILIK: "Dashboard Pemilik", ADMIN: "Dashboard Admin" };
const SATUAN_LABEL = { JAM: "Jam", HARI: "Hari", MINGGU: "Minggu", BULAN: "Bulan" };
const STATUS_PILL = {
  MENUNGGU_ACC: ["pill-warn", "Menunggu persetujuan"], DISETUJUI: ["pill-info", "Disetujui"], DITOLAK: ["pill-err", "Ditolak"],
  DIKONFIRMASI: ["pill-info", "Melengkapi data"], DIBATALKAN: ["pill-gray", "Dibatalkan"], SELESAI: ["pill-ok", "Selesai"],
  LUNAS: ["pill-ok", "LUNAS"], BELUM_LUNAS: ["pill-warn", "BELUM LUNAS"],
  SETTLEMENT: ["pill-ok", "Lunas"], PENDING: ["pill-warn", "Menunggu bayar"], EXPIRE: ["pill-gray", "Kedaluwarsa"],
  CANCEL: ["pill-gray", "Dibatalkan"], DENY: ["pill-err", "Ditolak"], AKTIF: ["pill-ok", "AKTIF"], NONAKTIF: ["pill-gray", "NONAKTIF"], TRIAL: ["pill-info", "TRIAL GRATIS"],
  TERBUKA: ["pill-warn", "Terbuka"],
};
const pill = (st) => {
  const [cls, label] = STATUS_PILL[st] || ["pill-gray", st];
  return `<span class="pill ${cls}">${esc(label)}</span>`;
};

const state = {
  token: null, user: null, listings: [], rooms: [], peminat: [],
  notif: { items: [], unread: 0 }, pendingEmail: null, otp: { expiresAt: 0, resendAt: 0 },
};
try { state.token = localStorage.getItem("oikos_token"); } catch { /* storage diblokir */ }

/* ---------- API ---------- */
const authHeaders = () => (state.token ? { Authorization: "Bearer " + state.token } : {});

async function api(path, { method = "GET", body, form } = {}) {
  const headers = authHeaders();
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch("/api" + path, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || "Terjadi kesalahan (HTTP " + res.status + ")");
    err.status = res.status;
    err.data = data;
    if (res.status === 401 && state.token) logout(true);
    throw err;
  }
  return data;
}

/* ---------- Toast & Modal ---------- */
function toast(msg, type = "info") {
  const t = document.createElement("div");
  t.className = "toast" + (type === "error" ? " toast-error" : type === "ok" ? " toast-ok" : "");
  t.textContent = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), 4500);
}
function openModal(html) {
  closeModal();
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + "</div>";
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(); });
  $("#modalRoot").appendChild(back);
  return back.firstElementChild;
}
const closeModal = () => { $("#modalRoot").innerHTML = ""; };

const formMsg = (form, msg) => {
  const p = $(".form-error", form);
  if (!p) return;
  p.hidden = !msg;
  p.textContent = msg || "";
};
const busy = (form, on) => $$("button[type=submit]", form).forEach((b) => (b.disabled = on));

/* ---------- Navigasi (hash routing) ---------- */
const ALIAS = { pemilik: "dashboard", penyewa: "dashboard" };
const HOOKS = {};
const dashView = () => (state.user ? { PENCARI: "dash-pencari", PENYEWA: "dash-penyewa", PEMILIK: "dash-pemilik", ADMIN: "dash-admin" }[state.user.role] : null);

function showView(name) {
  $$(".view").forEach((v) => { v.hidden = v.dataset.view !== name; });
  $$("#mainNav .role-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.go === name || (t.dataset.go === "dashboard" && name.startsWith("dash-")));
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function go(name) {
  name = ALIAS[name] || name;
  if (location.hash.slice(1) === name) route();
  else location.hash = name;
}

function route() {
  const raw = location.hash.slice(1);
  let name = ALIAS[raw] || raw || "landing";
  const wantsDash = name === "dashboard" || name.startsWith("dash-");
  if (name === "dashboard") name = dashView() || "login";
  if (!$(`[data-view="${name}"]`)) name = "landing";
  if (name.startsWith("dash-")) {
    if (!state.user) name = "login";
    else if (dashView() !== name) name = dashView();
  }
  if (wantsDash && !state.user) toast("Silakan masuk terlebih dahulu");
  if ((name === "login" || name === "register") && state.user) name = dashView();
  if (location.hash.slice(1) !== name) history.replaceState(null, "", "#" + name);
  showView(name);
  if (name !== "otp") clearInterval(otpTimer);
  if (HOOKS[name]) HOOKS[name]();
}
window.addEventListener("hashchange", route);

/* ---------- Sesi & chrome (navbar) ---------- */
function renderChrome() {
  const u = state.user;
  $("#btnMasuk").hidden = !!u;
  $("#userArea").hidden = !u;
  $("#userLabel").textContent = u ? `${u.nama} · ${ROLE_LABEL[u.role]}` : "";
  $("#mainNav").innerHTML =
    '<button type="button" class="role-tab" data-go="landing">Beranda</button>' +
    '<button type="button" class="role-tab" data-go="pencari">Cari Kos</button>' +
    (u ? `<button type="button" class="role-tab" data-go="dashboard">${DASH_LABEL[u.role]}</button>` : "");
  renderBell();
}

let notifPoll = null;
function setSession(token, user) {
  state.token = token;
  state.user = user;
  try { localStorage.setItem("oikos_token", token); } catch { /* abaikan */ }
  renderChrome();
  loadNotif();
  clearInterval(notifPoll);
  notifPoll = setInterval(loadNotif, 60000);
}
function logout(expired) {
  state.token = null;
  state.user = null;
  state.notif = { items: [], unread: 0 };
  try { localStorage.removeItem("oikos_token"); } catch { /* abaikan */ }
  clearInterval(notifPoll);
  renderChrome();
  $$(".banner-slot").forEach((s) => (s.innerHTML = ""));
  if (expired) toast("Sesi berakhir, silakan masuk kembali", "error");
  go("landing");
}
async function loadMe() {
  if (!state.token) return;
  try { state.user = (await api("/auth/me")).user; }
  catch { state.token = null; state.user = null; try { localStorage.removeItem("oikos_token"); } catch { /* abaikan */ } }
}

/* ---------- Notifikasi (lonceng + banner) ---------- */
async function loadNotif() {
  if (!state.user) return;
  try { state.notif = await api("/notifikasi"); renderBell(); renderBanners(); } catch { /* diam */ }
}
function renderBell() {
  const n = state.notif.unread;
  const badge = $("#bellBadge");
  badge.hidden = !n;
  badge.textContent = n > 9 ? "9+" : n;
  const items = state.notif.items;
  $("#notifPanel").innerHTML =
    '<div class="notif-head"><span>Notifikasi</span><button type="button" class="link-btn" data-act="notif-all">Tandai semua dibaca</button></div>' +
    (items.length
      ? items.map((i) => `<div class="notif-item ${i.is_read ? "" : "unread"}" data-notif="${i.id}"><b>${esc(i.judul)}</b>${esc(i.pesan)}<br><small>${fmtDateTime(i.created_at)}</small></div>`).join("")
      : '<div class="notif-item muted">Belum ada notifikasi.</div>');
}
function renderBanners() {
  const html = state.notif.items
    .filter((n) => !n.is_read && n.jenis === "KONTRAK_HABIS")
    .map((n) => `<div class="banner"><span aria-hidden="true">⚠️</span><div><b>${esc(n.judul)}</b>${esc(n.pesan)}</div></div>`).join("");
  $$(".banner-slot").forEach((s) => (s.innerHTML = html));
}

/* ---------- CAPTCHA, Login, Registrasi, OTP ---------- */
async function loadCaptcha(form) {
  try {
    const d = await api("/auth/captcha");
    form.dataset.captchaId = d.captcha_id || d.id;
    $(".captcha-img", form).src = d.image;
    $('[name="captcha_text"]', form).value = "";
  } catch (e) { formMsg(form, "Gagal memuat CAPTCHA: " + e.message); }
}

function bindLogin() {
  const form = $("#loginForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formMsg(form, "");
    const email = form.email.value.trim();
    if (!email || !form.password.value) return formMsg(form, "Email dan password wajib diisi");
    busy(form, true);
    try {
      const d = await api("/auth/login", { method: "POST", body: { email, password: form.password.value } });
      form.reset();
      setSession(d.token, d.user);
      toast("Selamat datang, " + d.user.nama, "ok");
      go("dashboard");
    } catch (err) {
      if (err.data && err.data.needs_otp) {
        state.pendingEmail = email.toLowerCase();
        state.otp = { expiresAt: 0, resendAt: 0 };
        toast(err.message, "error");
        go("otp");
      } else formMsg(form, err.message);
    } finally { busy(form, false); }
  });
}

function bindRegister(form, endpoint) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formMsg(form, "");
    const f = Object.fromEntries(new FormData(form));
    if (f.password !== f.konfirmasi_password) return formMsg(form, "Konfirmasi password tidak sama");
    if (!f.captcha_text) return formMsg(form, "Isi kode CAPTCHA terlebih dahulu");
    busy(form, true);
    try {
      const d = await api(endpoint, { method: "POST", body: { ...f, captcha_id: form.dataset.captchaId } });
      state.pendingEmail = d.email;
      setOtpTimers(d.expires_in, d.resend_in);
      form.reset();
      toast("Kode OTP dikirim ke " + d.email, "ok");
      go("otp");
    } catch (err) {
      formMsg(form, err.message);
      loadCaptcha(form);
    } finally { busy(form, false); }
  });
}

let otpTimer = null;
function setOtpTimers(expiresSec, resendSec) {
  state.otp.expiresAt = Date.now() + expiresSec * 1000;
  state.otp.resendAt = Date.now() + resendSec * 1000;
}
function otpTick() {
  const left = Math.max(0, Math.ceil((state.otp.expiresAt - Date.now()) / 1000));
  $("#otpExpire").textContent = left
    ? `Kode berlaku ${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`
    : "Kode kedaluwarsa / belum dikirim";
  const wait = Math.max(0, Math.ceil((state.otp.resendAt - Date.now()) / 1000));
  const b = $("#otpResend");
  b.disabled = wait > 0;
  b.textContent = wait > 0 ? `Kirim ulang OTP (${wait} dtk)` : "Kirim ulang OTP";
}
function renderOtp() {
  if (!state.pendingEmail) return go("login");
  $("#otpEmail").textContent = state.pendingEmail;
  $("#otpKode").value = "";
  formMsg($("#otpForm"), "");
  otpTick();
  clearInterval(otpTimer);
  otpTimer = setInterval(otpTick, 1000);
  $("#otpKode").focus();
}
function bindOtp() {
  const form = $("#otpForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formMsg(form, "");
    busy(form, true);
    try {
      await api("/auth/verify-otp", { method: "POST", body: { email: state.pendingEmail, kode: $("#otpKode").value.trim() } });
      const email = state.pendingEmail;
      state.pendingEmail = null;
      toast("Email terverifikasi. Silakan masuk.", "ok");
      go("login");
      $("#lEmail").value = email;
      $("#lPass").focus();
    } catch (err) { formMsg(form, err.message); } finally { busy(form, false); }
  });
  $("#otpResend").addEventListener("click", async () => {
    try {
      const d = await api("/auth/resend-otp", { method: "POST", body: { email: state.pendingEmail } });
      setOtpTimers(d.expires_in, d.resend_in);
      otpTick();
      toast("OTP baru dikirim", "ok");
    } catch (err) { formMsg(form, err.message); }
  });
}

HOOKS.login = () => $("#lEmail").focus();
HOOKS.register = () => loadCaptcha($("#registerForm"));
HOOKS["admin-register"] = () => loadCaptcha($("#adminForm"));
HOOKS.otp = renderOtp;

/* =====================================================================
   Bagian 2: direktori KAMAR (lokasi bertingkat), hero, detail, minat, pencari, wizard, penyewa
   ===================================================================== */
const FILTER_KAMAR = [["AC", "AC"], ["NON_AC", "Non-AC"], ["KM_DALAM", "KM dalam"], ["KM_LUAR", "KM luar"], ["KIPAS", "Kipas angin"]];
const FILTER_KOS = ["Wi-Fi", "Parkir Mobil", "Parkir Motor", "Dapur umum", "Jemuran umum", "Kulkas bersama", "Gazebo"];
const favKamar = new Set();
const favKos = new Set();
let LOKASI = {};

/* ---------- Data & kartu kamar ---------- */
function buildRooms() {
  state.rooms = state.listings.flatMap((k) =>
    k.tipe.map((t) => ({
      key: `${k.id}:${t.id}`, kos: k, tipe: t, harga: t.harga,
      foto: t.foto_kamar[0] || t.foto_depan[0] || (k.foto.DEPAN || [])[0] || null,
    })));
}

function roomChips(r) {
  const f = r.tipe.fasilitas, k = r.kos;
  const c = [f.includes("AC") ? "AC" : "Non-AC"];
  if (f.includes("Kamar mandi dalam")) c.push("KM dalam");
  else if (f.includes("Kamar mandi luar")) c.push("KM luar");
  c.push(r.tipe.jenis_listrik === "PASCABAYAR" ? "Listrik pascabayar" : "Listrik token");
  if (k.fasilitas_umum.includes("Parkir Mobil")) c.push("Parkir mobil");
  if (k.fasilitas_umum.includes("Parkir Motor")) c.push("Parkir motor");
  if (k.fasilitas_umum.includes("Wi-Fi")) c.push("Wi-Fi");
  return c.map((x) => `<span class="chip">${esc(x)}</span>`).join("");
}

function roomCard(r) {
  const { kos: k, tipe: t } = r;
  const full = t.sisa_kamar < 1;
  const jmlSewa = Number(t.jumlah_disewa || 0);
  const img = r.foto ? `<img src="${esc(r.foto)}" alt="Foto kamar ${esc(t.nama)} di ${esc(k.nama)}" loading="lazy" />` : esc(k.icon);
  const badgeRekom = t.is_rekomendasi
    ? `<span class="pill" style="background:#fef3c7;color:#92400e;font-weight:600;font-size:11px;margin-left:6px;">⭐ Rekomendasi · ${jmlSewa}x disewa</span>`
    : (jmlSewa > 0 ? `<span class="pill pill-gray" style="font-size:11px;margin-left:6px;">${jmlSewa}x disewa</span>` : "");

  return '<article class="card">' +
    `<div class="card-img has-photo" aria-hidden="${r.foto ? "false" : "true"}">${img}<span class="badge-corner ${full ? "full" : ""}">${full ? "Penuh" : "Sisa " + t.sisa_kamar + " kamar"}</span></div>` +
    '<div class="card-body">' +
    `<h4>${esc(t.nama)} <span class="muted" style="font-weight:500">· ${esc(k.nama)}</span>${badgeRekom}</h4>` +
    `<div class="card-price">${rupiah(t.harga)}<span class="muted" style="font-weight:500"> / bln</span></div>` +
    `<div class="card-meta">${esc(k.kota || k.lokasi)}${k.provinsi ? ", " + esc(k.provinsi) : ""} · ${esc(k.jenis)} · maks. ${t.kapasitas} orang</div>` +
    `<div class="chips">${roomChips(r)}</div>` +
    (t.harga_dp || t.harga_deposit ? `<div class="card-meta">DP ${rupiah(t.harga_dp)} · Deposit ${rupiah(t.harga_deposit)}</div>` : "") +
    '<div class="actions" style="margin-top:6px">' +
    `<button type="button" class="btn btn-ghost btn-sm" data-detail="${r.key}">Lihat detail</button>` +
    `<button type="button" class="btn btn-primary btn-sm" data-minat="${k.id}:${t.id}" ${full ? "disabled" : ""}>${full ? "Tidak tersedia" : "Minat / Ajukan Sewa"}</button>` +
    "</div></div></article>";
}
const renderRoomCards = (el, list, empty = "Belum ada kamar yang cocok. Coba longgarkan filter.") => {
  el.innerHTML = list.length ? list.map(roomCard).join("") : `<p class="muted">${empty}</p>`;
};

/* ---------- Detail kamar (galeri + deskripsi + aturan) ---------- */
function openDetail(key) {
  const r = state.rooms.find((x) => x.key === key);
  if (!r) return;
  const { kos: k, tipe: t } = r;
  const kf = (j, label) => (k.foto[j] || []).map((src) => ({ src, label }));
  const pics = [
    ...t.foto_kamar.map((src) => ({ src, label: "Kamar" })), ...t.foto_dalam.map((src) => ({ src, label: "Kamar mandi dalam" })),
    ...t.foto_depan.map((src) => ({ src, label: "Depan kamar" })), ...kf("DEPAN", "Tampak depan kos"), ...kf("KANAN", "Samping kanan"),
    ...kf("KIRI", "Samping kiri"), ...kf("PARKIR", "Parkiran"), ...kf("LINGKUNGAN", "Lingkungan"), ...kf("KM_LUAR", "Kamar mandi luar"),
  ];
  const list = (a) => (a.length ? a.map((x) => `<span class="chip">${esc(x)}</span>`).join("") : '<span class="muted">-</span>');
  const m = openModal(
    `<h3>${esc(t.nama)} — ${esc(k.nama)}</h3><p class="muted" style="margin:-4px 0 10px">${esc(k.alamat || "")} · ${esc(k.kota || "")}, ${esc(k.provinsi || "")}</p>` +
    (pics.length
      ? `<div class="gallery"><div class="gallery-main"><img id="galMain" src="${esc(pics[0].src)}" alt="" /><span id="galLabel" class="badge-corner">${esc(pics[0].label)}</span></div>` +
        `<div class="gallery-thumbs">${pics.map((p, i) => `<img src="${esc(p.src)}" alt="${esc(p.label)}" data-gal="${i}" class="${i === 0 ? "on" : ""}" />`).join("")}</div></div>`
      : "") +
    '<div class="kv" style="margin:14px 0">' +
    `<div><small>Sewa bulanan</small><b>${rupiah(t.harga)}</b></div><div><small>Mingguan</small><b>${t.harga_mingguan ? rupiah(t.harga_mingguan) : "-"}</b></div>` +
    `<div><small>Harian</small><b>${t.harga_harian ? rupiah(t.harga_harian) : "-"}</b></div><div><small>DP</small><b>${rupiah(t.harga_dp)}</b></div>` +
    `<div><small>Deposit</small><b>${rupiah(t.harga_deposit)}</b></div><div><small>Listrik</small><b>${t.jenis_listrik === "PASCABAYAR" ? "Pascabayar · " + rupiah(t.tarif_kwh) + "/kWh" : "Token (isi sendiri)"}</b></div></div>` +
    `<h4>Fasilitas kamar</h4><div class="chips">${list(t.fasilitas)}</div>` +
    (t.detail_km.length ? `<h4>Kamar mandi dalam</h4><div class="chips">${list(t.detail_km)}</div>` : "") +
    `<h4>Fasilitas umum kos</h4><div class="chips">${list(k.fasilitas_umum)}</div>` +
    `<h4>Deskripsi</h4><p>${esc(k.deskripsi || "-")}</p><h4>Peraturan kos</h4><p style="white-space:pre-line">${esc(k.peraturan || "-")}</p>` +
    `<div class="actions" style="margin-top:14px"><button type="button" class="btn btn-primary" data-minat="${k.id}:${t.id}" ${t.sisa_kamar < 1 ? "disabled" : ""}>Minat / Ajukan Sewa</button><button type="button" class="btn btn-ghost" data-act="close-modal">Tutup</button></div>`);
  m.classList.add("modal-wide");
  m.dataset.pics = JSON.stringify(pics);
}

/* ---------- Lokasi bertingkat: Pulau -> Provinsi -> Kota ---------- */
function fillLokasiSelects() {
  const pu = $("#fPulau"), pr = $("#fProv"), ko = $("#fKota");
  const curPu = pu.value, curPr = pr.value, curKo = ko.value;
  const opt = (arr, all) => `<option value="">${all}</option>` + arr.map((x) => `<option>${esc(x)}</option>`).join("");
  pu.innerHTML = opt(Object.keys(LOKASI), "Semua pulau");
  pu.value = LOKASI[curPu] ? curPu : "";
  const provs = pu.value ? Object.keys(LOKASI[pu.value]) : [];
  pr.innerHTML = opt(provs, pu.value ? "Semua provinsi" : "Pilih pulau dulu");
  pr.disabled = !pu.value;
  pr.value = provs.includes(curPr) ? curPr : "";
  const fromListing = state.listings.filter((k) => k.provinsi === pr.value).map((k) => k.kota);
  const kotas = pr.value ? [...new Set([...(LOKASI[pu.value][pr.value] || []), ...fromListing])].sort() : [];
  ko.innerHTML = opt(kotas, pr.value ? "Semua kota/kabupaten" : "Pilih provinsi dulu");
  ko.disabled = !pr.value;
  ko.value = kotas.includes(curKo) ? curKo : "";
}

/* ---------- Filter: hasil yang tampil adalah KAMAR ---------- */
function roomMatches(r) {
  const f = r.tipe.fasilitas, k = r.kos, ac = f.includes("AC");
  if (favKamar.has("AC") && !ac) return false;
  if (favKamar.has("NON_AC") && ac) return false;
  if (favKamar.has("KM_DALAM") && !f.includes("Kamar mandi dalam")) return false;
  if (favKamar.has("KM_LUAR") && !f.includes("Kamar mandi luar")) return false;
  if (favKamar.has("KIPAS") && !f.includes("Kipas angin")) return false;
  for (const x of favKos) if (!k.fasilitas_umum.includes(x)) return false;
  const pu = $("#fPulau").value, pr = $("#fProv").value, ko = $("#fKota").value, jenis = $("#fJenis").value;
  if (pu && k.pulau !== pu) return false;
  if (pr && k.provinsi !== pr) return false;
  if (ko && k.kota !== ko) return false;
  if (jenis && k.jenis !== jenis) return false;
  const min = Number($("#fMin").value) || 0, max = Number($("#fMax").value) || Infinity;
  return r.harga >= min && r.harga <= max;
}

function applyFilters() {
  const res = (state.rooms || [])
    .filter(roomMatches)
    .sort((a, b) => {
      const ra = a.tipe.is_rekomendasi ? 1 : 0;
      const rb = b.tipe.is_rekomendasi ? 1 : 0;
      if (rb !== ra) return rb - ra;
      return Number(b.tipe.jumlah_disewa || 0) - Number(a.tipe.jumlah_disewa || 0);
    });
  $("#resultCount").textContent = res.length + " kamar ditemukan";
  renderRoomCards($("#finderResults"), res);
}

function renderFasChips() {
  const chip = (on, attr, label) => `<button type="button" class="chip ${on ? "on" : ""}" ${attr} aria-pressed="${on}">${esc(label)}</button>`;
  $("#fFasKamar").innerHTML = FILTER_KAMAR.map(([id, label]) => chip(favKamar.has(id), `data-fk="${id}"`, label)).join("");
  $("#fFasKos").innerHTML = FILTER_KOS.map((f) => chip(favKos.has(f), `data-fo="${esc(f)}"`, f)).join("");
}

function resetFilters() {
  ["#fPulau", "#fProv", "#fKota", "#fJenis"].forEach((s) => ($(s).value = ""));
  $("#fMin").value = 0; $("#fMax").value = 3000000; $("#fRange").value = 3000000;
  favKamar.clear(); favKos.clear();
  fillLokasiSelects(); renderFasChips();
}

function initFinder() {
  renderFasChips();
  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  $("#fFasKamar").addEventListener("click", (e) => { const b = e.target.closest("[data-fk]"); if (b) { toggle(favKamar, b.dataset.fk); renderFasChips(); applyFilters(); } });
  $("#fFasKos").addEventListener("click", (e) => { const b = e.target.closest("[data-fo]"); if (b) { toggle(favKos, b.dataset.fo); renderFasChips(); applyFilters(); } });
  $("#fRange").addEventListener("input", (e) => { $("#fMax").value = e.target.value; applyFilters(); });
  $("#fMax").addEventListener("input", (e) => { $("#fRange").value = e.target.value; applyFilters(); });
  ["#fPulau", "#fProv", "#fKota"].forEach((s) => $(s).addEventListener("change", () => { fillLokasiSelects(); applyFilters(); }));
  ["#fJenis", "#fMin"].forEach((s) => $(s).addEventListener("input", applyFilters));
  $("#fReset").addEventListener("click", () => { resetFilters(); applyFilters(); });
}

/* ---------- Beranda: kategori, hero foto kamar, kamar terbaru ---------- */
function renderLandingStatic() {
  const cats = [["Putra", "Khusus penghuni putra"], ["Putri", "Khusus penghuni putri"], ["Campur", "Putra & putri"], ["AC", "Kamar ber-AC"]];
  $("#categories").innerHTML = cats.map(([n, d]) => `<button type="button" class="cat" data-cat="${n}"><b>${n}</b><span>${d}</span></button>`).join("");
  $("#categories").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    resetFilters();
    if (b.dataset.cat === "AC") favKamar.add("AC"); else $("#fJenis").value = b.dataset.cat;
    renderFasChips(); applyFilters(); go("pencari");
  });
}

function renderHero() {
  const pics = [...new Set((state.rooms || []).map((r) => r.foto).filter(Boolean))].slice(0, 4);
  $("#heroGallery").innerHTML = pics.length
    ? `<div class="hero-grid ${pics.length % 2 ? "odd" : ""}">${pics.map((p) => `<img src="${esc(p)}" alt="Foto kamar kos" loading="lazy" />`).join("")}</div>`
    : '<img src="oikos_full.png" alt="Logo Oikos" class="hero-img" />';
}

async function loadListings(force) {
  if (!force && state.listings.length) return;
  try {
    const [rows, lok] = await Promise.all([api("/kos"), Object.keys(LOKASI).length ? Promise.resolve(LOKASI) : api("/kos/lokasi")]);
    LOKASI = lok;
    state.listings = rows.map((k) => ({
      ...k, fasilitas_umum: k.fasilitas_umum || [], foto: k.foto || {},
      tipe: (k.tipe || []).map((t) => ({ ...t, fasilitas: t.fasilitas || [], detail_km: t.detail_km || [], foto_kamar: t.foto_kamar || [], foto_dalam: t.foto_dalam || [], foto_depan: t.foto_depan || [] })),
    }));
  } catch (e) { toast("Gagal memuat daftar kamar: " + e.message, "error"); }
  renderListings();
}

function renderListings() {
  buildRooms();
  fillLokasiSelects();
  renderHero();
  renderRoomCards($("#latestListings"), state.rooms.slice(-6).reverse(), "Belum ada kamar.");
  applyFilters();
  const box = $("#pencariListings");
  if (box) renderRoomCards(box, state.rooms, "Belum ada kamar.");
}
HOOKS.landing = () => loadListings(true);
HOOKS.pencari = () => loadListings(true);

/* ---------- Ajukan minat -> catat ke DB -> buka WhatsApp pemilik ---------- */
function openMinat(kosId, tipeId) {
  if (!state.user) { toast("Masuk terlebih dahulu untuk mengajukan sewa"); return go("login"); }
  if (state.user.role !== "PENCARI") return toast("Pengajuan sewa hanya untuk akun Pencari Kos", "error");
  const k = state.listings.find((x) => x.id === kosId);
  const t = k && k.tipe.find((x) => x.id === tipeId);
  if (!t) return;
  openModal(
    `<h3>Ajukan minat sewa</h3><p><b>${esc(k.nama)}</b> — ${esc(t.nama)}<br><span class="muted">${rupiah(t.harga)} / bulan · maks. ${t.kapasitas} orang</span></p>` +
    '<div class="field"><label for="minatNote">Catatan untuk pemilik (opsional)</label><textarea id="minatNote" maxlength="300" placeholder="mis. rencana mulai tinggal bulan depan"></textarea></div>' +
    '<p class="muted">Pengajuan dicatat di dashboard pemilik, lalu Anda diarahkan ke WhatsApp pemilik kos.</p>' +
    '<div class="actions"><button type="button" class="btn btn-primary" id="minatGo">Kirim &amp; buka WhatsApp</button><button type="button" class="btn btn-ghost" id="minatCancel">Batal</button></div>');
  $("#minatCancel").onclick = closeModal;
  $("#minatGo").onclick = async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    const w = window.open("", "_blank"); // dibuka saat klik agar tidak diblokir popup blocker
    try {
      const d = await api("/peminat", { method: "POST", body: { kos_id: kosId, tipe_id: tipeId, keterangan: $("#minatNote").value } });
      closeModal();
      toast("Pengajuan tercatat. Membuka WhatsApp pemilik…", "ok");
      if (w) w.location.href = d.wa_url; else window.location.href = d.wa_url;
      loadListings(true);
      if (location.hash === "#dash-pencari") renderDashPencari();
    } catch (err) {
      if (w) w.close();
      toast(err.message, "error");
      btn.disabled = false;
    }
  };
}

/* ---------- Dashboard Pencari ---------- */
function confirmCard(p) {
  return `<div class="confirm-card"><h3>🎉 Pengajuan Anda disetujui</h3>` +
    `<p>Selamat! Proses penyewaan Anda telah disetujui oleh pemilik kos. Apakah Anda benar-benar jadi menginap di <b>${esc(p.nama_kos)}</b> — <b>${esc(p.nama_tipe)} (Kamar No. ${p.no_kamar}, Lantai ${p.lantai})</b> milik <b>${esc(p.nama_pemilik)}</b>?</p>` +
    `<div class="actions"><button type="button" class="btn btn-primary" data-konfirm="${p.id}:1">Ya, Saya Jadi Menginap</button><button type="button" class="btn btn-ghost" data-konfirm="${p.id}:0">Tidak Jadi</button></div></div>`;
}

async function renderDashPencari() {
  const el = $("#dashPencari");
  el.innerHTML = '<div class="loading">Memuat…</div>';
  let list;
  try {
    [list] = await Promise.all([api("/peminat/saya"), loadListings(true)]);
  } catch (e) { el.innerHTML = `<div class="preview-error">${esc(e.message)}</div>`; return; }
  state.peminat = list;
  const parts = [];
  list.filter((p) => p.status === "DISETUJUI").forEach((p) => parts.push(confirmCard(p)));
  const konf = list.find((p) => p.status === "DIKONFIRMASI");
  if (konf) parts.push('<div id="wizardBox"></div>');

  const rows = list.filter((p) => p.status !== "SELESAI");
  parts.push('<div class="card-panel"><div class="section-head"><h3>Pengajuan saya</h3></div>' +
    (rows.length
      ? '<div class="table-wrap"><table class="table"><thead><tr><th>Kos</th><th>Tipe kamar</th><th>Tanggal</th><th>Status</th><th></th></tr></thead><tbody>' +
        rows.map((p) => `<tr><td>${esc(p.nama_kos)}</td><td>${esc(p.nama_tipe)}${p.no_kamar ? " · Kamar " + p.no_kamar : ""}</td><td>${fmtDateTime(p.created_at)}</td><td>${pill(p.status)}</td>` +
          `<td>${["MENUNGGU_ACC", "DISETUJUI", "DIKONFIRMASI"].includes(p.status) ? `<button type="button" class="btn btn-ghost btn-sm" data-batal-minat="${p.id}">Batalkan</button>` : ""}</td></tr>`).join("") +
        "</tbody></table></div>"
      : '<p class="muted">Belum ada pengajuan. Pilih kos di bawah lalu tekan “Minat / Ajukan Sewa”.</p>') + "</div>");
  parts.push('<div class="section"><div class="section-head"><h3>Kamar tersedia</h3></div><div class="grid-cards" id="pencariListings"></div></div>');
  el.innerHTML = '<div class="stack">' + parts.join("") + "</div>";
  renderRoomCards($("#pencariListings"), state.rooms, "Belum ada kamar.");
  if (konf) startWizard(konf);
}
HOOKS["dash-pencari"] = () => { renderDashPencari(); loadNotif(); };

/* ---------- Wizard 3 langkah ---------- */
const wiz = { id: null, step: 1, f: {}, files: {}, p: null };
const MAX_FILE = 5 * 1024 * 1024;

function unitPrice(p, satuan) {
  if (satuan === "BULAN") return p.harga;
  if (satuan === "MINGGU") return p.harga_mingguan ?? Math.round(p.harga / 4);
  return p.harga_harian ?? Math.round(p.harga / 30);
}
function startWizard(p) {
  if (wiz.id !== p.id) {
    wiz.id = p.id; wiz.step = 1; wiz.files = {};
    wiz.f = {
      jumlah_orang: "1", durasi_nilai: "1", durasi_satuan: p.satuan_diizinkan[0] || "BULAN", tanggal_mulai: todayISO(),
      nama_penghuni: state.user.nama, no_wa: state.user.no_wa, email: state.user.email, jenis_kelamin: "L",
      nik: "", tempat_tanggal_lahir: "", asal: "",
    };
  }
  wiz.p = p;
  renderWizard();
}
const fileField = (name, label) =>
  `<div class="field"><label for="w_${name}">${label}</label><input type="file" id="w_${name}" data-wfile="${name}" accept="image/jpeg,image/png,image/webp,application/pdf" />` +
  `<div class="file-name" data-wname="${name}">${wiz.files[name] ? "✓ " + esc(wiz.files[name].name) : ""}</div><small>JPG / PNG / WEBP / PDF, maks. 5 MB</small></div>`;
const wf = (name, label, type = "text", extra = "") =>
  `<div class="field"><label for="w_${name}">${label}</label><input type="${type}" id="w_${name}" data-wf="${name}" value="${esc(wiz.f[name])}" ${extra} /></div>`;

function wizEstimate() {
  const el = $("#wizEst");
  if (!el) return;
  const n = Number(wiz.f.durasi_nilai) || 0;
  el.textContent = n > 0 ? rupiah(unitPrice(wiz.p, wiz.f.durasi_satuan) * n) : "-";
}

function renderWizard() {
  const p = wiz.p, s = wiz.step, f = wiz.f;
  const el = $("#wizardBox");
  if (!el) return;
  const stepper = ["Bukti & pembayaran", "Detail kamar & durasi", "Identitas & dokumen"]
    .map((t, i) => `<div class="step ${s === i + 1 ? "active" : s > i + 1 ? "done" : ""}">${i + 1}. ${t}</div>`).join("");
  let body = "";
  if (s === 1) {
    body = '<p class="muted">Unggah bukti kesepakatan dengan pemilik kos dan bukti pembayaran awal.</p>' +
      fileField("bukti_chat", "Screenshot bukti chat / kesepakatan dengan pemilik kos") + fileField("bukti_bayar", "Bukti transaksi pembayaran awal");
  } else if (s === 2) {
    const maxOrang = Math.min(3, p.kapasitas);
    body = `<div class="kv" style="margin-bottom:14px"><div><small>Tipe kamar</small><b>${esc(p.nama_tipe)}</b></div><div><small>Lantai · No. kamar</small><b>${p.lantai} · ${p.no_kamar}</b></div><div><small>Harga bulanan</small><b>${rupiah(p.harga)}</b></div></div>` +
      '<div class="form-row"><div class="field"><label for="w_jumlah_orang">Jumlah orang dalam kamar</label>' +
      `<select id="w_jumlah_orang" data-wf="jumlah_orang">${Array.from({ length: maxOrang }, (_, i) => `<option ${String(i + 1) === String(f.jumlah_orang) ? "selected" : ""}>${i + 1}</option>`).join("")}</select><small>Maksimal ${maxOrang} orang per kamar</small></div>` +
      wf("tanggal_mulai", "Tanggal mulai menginap", "date", `min="${todayISO()}"`) + "</div>" +
      '<div class="form-row">' + wf("durasi_nilai", "Lama menetap", "number", 'min="1" step="1"') +
      `<div class="field"><label for="w_durasi_satuan">Satuan waktu</label><select id="w_durasi_satuan" data-wf="durasi_satuan">${p.satuan_diizinkan.map((u) => `<option value="${u}" ${u === f.durasi_satuan ? "selected" : ""}>${SATUAN_LABEL[u]}</option>`).join("")}</select></div></div>` +
      '<p>Estimasi biaya sewa: <b id="wizEst"></b></p>';
  } else {
    body = '<div class="form-row">' + wf("nama_penghuni", "Nama penghuni") +
      `<div class="field"><label for="w_jenis_kelamin">Jenis kelamin</label><select id="w_jenis_kelamin" data-wf="jenis_kelamin"><option value="L" ${f.jenis_kelamin === "L" ? "selected" : ""}>Laki-laki</option><option value="P" ${f.jenis_kelamin === "P" ? "selected" : ""}>Perempuan</option></select></div></div>` +
      wf("nik", "NIK (16 digit)", "text", 'inputmode="numeric" maxlength="16"') + wf("tempat_tanggal_lahir", "Tempat, tanggal lahir", "text", 'placeholder="Sidoarjo, 12 Mei 2002"') +
      wf("asal", "Asal daerah") + '<div class="form-row">' + wf("no_wa", "No. WhatsApp", "tel") + wf("email", "Email", "email") + "</div>" +
      fileField("foto_ktp", "Foto KTP") + fileField("foto_diri", "Foto diri (tanpa KTP)");
  }
  el.innerHTML = `<div class="card-panel"><h3>Lengkapi data sewa — ${esc(p.nama_kos)}</h3><div class="stepper">${stepper}</div>${body}<p class="form-error" id="wizErr" hidden></p>` +
    `<div class="actions" style="margin-top:16px">${s > 1 ? '<button type="button" class="btn btn-ghost" data-wiz="prev">Kembali</button>' : ""}` +
    `<button type="button" class="btn btn-primary" id="wizNext" data-wiz="next">${s === 3 ? "Selesai & masuk dashboard" : "Lanjut"}</button></div></div>`;
  wizEstimate();
}

function wizValidate(step) {
  const f = wiz.f, p = wiz.p;
  if (step === 1) {
    if (!wiz.files.bukti_chat || !wiz.files.bukti_bayar) return "Unggah bukti chat dan bukti pembayaran terlebih dahulu";
  } else if (step === 2) {
    const jml = Number(f.jumlah_orang), dur = Number(f.durasi_nilai);
    if (!(jml >= 1 && jml <= Math.min(3, p.kapasitas))) return "Jumlah orang maksimal " + Math.min(3, p.kapasitas);
    if (!Number.isInteger(dur) || dur < 1) return "Lama menetap harus bilangan bulat minimal 1";
    if (!f.tanggal_mulai || f.tanggal_mulai < todayISO()) return "Tanggal mulai tidak boleh sebelum hari ini";
  } else {
    if (f.nama_penghuni.trim().length < 3) return "Nama penghuni minimal 3 karakter";
    if (!/^\d{16}$/.test(f.nik)) return "NIK harus 16 digit angka";
    if (!f.tempat_tanggal_lahir.trim() || !f.asal.trim()) return "Tempat/tanggal lahir dan asal wajib diisi";
    if (!/^(\+62|62|0)8\d{7,12}$/.test(f.no_wa.replace(/[\s.-]/g, ""))) return "Nomor WhatsApp tidak valid";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) return "Email tidak valid";
    if (!wiz.files.foto_ktp || !wiz.files.foto_diri) return "Unggah foto KTP dan foto diri";
  }
  return "";
}

async function wizSubmit() {
  const fd = new FormData();
  fd.append("peminat_id", wiz.id);
  Object.entries(wiz.f).forEach(([k, v]) => fd.append(k, v));
  Object.entries(wiz.files).forEach(([k, file]) => fd.append(k, file));
  const btn = $("#wizNext");
  btn.disabled = true;
  try {
    await api("/penyewa/onboarding", { method: "POST", form: fd });
    wiz.id = null;
    await loadMe();
    renderChrome();
    toast("Data tersimpan. Selamat datang di dashboard penyewa!", "ok");
    go("dashboard");
  } catch (err) {
    const e = $("#wizErr");
    e.hidden = false;
    e.textContent = err.message;
    btn.disabled = false;
  }
}

/* ---------- Dashboard Penyewa ---------- */
const fmtKwh = (v) => (v === null || v === undefined ? "-" : Number(v).toLocaleString("id-ID", { maximumFractionDigits: 1 }));

async function renderDashPenyewa() {
  const el = $("#dashPenyewa");
  el.innerHTML = '<div class="loading">Memuat…</div>';
  let d;
  try { d = await api("/penyewa/dashboard"); } catch (e) { el.innerHTML = `<div class="preview-error">${esc(e.message)}</div>`; return; }
  if (!d.kontrak) {
    el.innerHTML = '<div class="card-panel"><p>Anda belum memiliki kontrak aktif.</p><button type="button" class="btn btn-primary" data-go="pencari">Cari kamar</button></div>';
    return;
  }
  const k = d.kontrak, pn = d.penghuni;
  const pasca = k.jenis_listrik === "PASCABAYAR";
  const pct = Math.max(0, Math.min(100, Math.round((k.hari_menetap / Math.max(1, k.total_hari_kontrak)) * 100)));
  const sisaTxt = k.sisa_hari_kontrak < 0 ? "Kontrak sudah berakhir" : k.sisa_hari_kontrak + " hari lagi";
  const wa = "https://wa.me/" + String(k.wa_pemilik).replace(/\D/g, "").replace(/^0/, "62");
  const fileBtn = (url, label, ok) => (ok ? `<button type="button" class="btn btn-ghost btn-sm" data-file="${url}">${label}</button>` : "");
  const chips = (a) => (a && a.length ? a.map((x) => `<span class="chip">${esc(x)}</span>`).join("") : '<span class="muted">-</span>');
  const head = '<tr><th>Periode</th><th class="r">Sewa</th>' + (pasca ? '<th class="r">kWh awal</th><th class="r">kWh akhir</th><th class="r">Pemakaian</th>' : "") +
    '<th class="r">Listrik</th><th class="r">Tambahan</th><th class="r">Total</th><th>Jatuh tempo</th><th>Status</th></tr>';
  const rows = d.tagihan.map((t) => `<tr><td>${fmtMonth(t.periode)}</td><td class="r">${rupiah(t.biaya_sewa)}</td>` +
    (pasca ? `<td class="r">${fmtKwh(t.kwh_awal)}</td><td class="r">${fmtKwh(t.kwh_akhir)}</td><td class="r">${t.kwh_awal != null && t.kwh_akhir != null ? fmtKwh(t.kwh_akhir - t.kwh_awal) + " kWh" : "-"}</td>` : "") +
    `<td class="r">${rupiah(t.biaya_listrik)}</td><td class="r">${rupiah(t.biaya_tambahan)}</td><td class="r"><b>${rupiah(t.total_tagihan)}</b></td><td>${fmtDate(t.jatuh_tempo)}</td><td>${pill(t.status_pembayaran)}</td></tr>`).join("");
  el.innerHTML = '<div class="stack">' +
    `<div class="card-panel split"><div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">` +
    (k.foto_kamar ? `<img class="room-photo" src="${esc(k.foto_kamar)}" alt="Foto kamar Anda" />` : "") +
    `<div class="room open big-door" style="padding:10px">${doorSVG(d.occupants)}<span class="room-no">Lantai ${k.lantai} · No. ${k.no_kamar}</span></div>` +
    `<div><h3 style="margin:0">${esc(k.nama_kos)}</h3><p class="muted" style="margin:2px 0 10px">${esc(k.lokasi)}${k.alamat ? " · " + esc(k.alamat) : ""}</p>` +
    `<a class="btn btn-ghost btn-sm" href="${wa}" target="_blank" rel="noopener">Hubungi pemilik (${esc(k.nama_pemilik)})</a></div></div>` +
    `<div class="kv"><div><small>Tipe kamar</small><b>${esc(k.nama_tipe || "-")}</b></div><div><small>Lantai / No. kamar</small><b>Lantai ${k.lantai} · ${k.no_kamar}</b></div>` +
    `<div><small>Jumlah penghuni</small><b>${k.jumlah_orang} orang</b></div><div><small>Lama sudah menetap</small><b>${esc(k.lama_menetap)}</b></div>` +
    `<div><small>Sisa masa kontrak</small><b>${sisaTxt}</b></div><div><small>DP / Deposit</small><b>${rupiah(k.harga_dp)} / ${rupiah(k.harga_deposit)}</b></div></div></div>` +
    `<div class="card-panel"><div class="section-head"><h3>Fasilitas kamar & listrik</h3></div><div class="chips">${chips(k.fasilitas)}</div>` +
    (k.detail_km && k.detail_km.length ? `<p class="muted" style="margin:10px 0 4px">Kamar mandi dalam</p><div class="chips">${chips(k.detail_km)}</div>` : "") +
    `<p style="margin:12px 0 0">${pasca ? `<b>Listrik pascabayar</b> — tarif ${rupiah(k.tarif_kwh)}/kWh. Tagihan = (kWh akhir − kWh awal) × tarif, dicatat pemilik tiap bulan.` : "<b>Listrik token</b> — Anda mengisi token sendiri, tidak ada tagihan listrik bulanan."}</p>` +
    `<p class="muted" style="margin:10px 0 4px">Fasilitas umum kos</p><div class="chips">${chips(k.fasilitas_umum)}</div>` +
    (k.peraturan ? `<details style="margin-top:12px"><summary><b>Peraturan kos</b></summary><p style="white-space:pre-line">${esc(k.peraturan)}</p></details>` : "") + "</div>" +
    `<div class="card-panel"><div class="section-head"><h3>Masa aktif kontrak</h3><span class="muted">${fmtDate(k.tanggal_mulai)} – ${fmtDate(k.tanggal_selesai)} (${k.durasi_nilai} ${SATUAN_LABEL[k.durasi_satuan].toLowerCase()})</span></div>` +
    `<div class="progress" aria-label="Progres kontrak ${pct}%"><span style="width:${pct}%"></span></div></div>` +
    `<div class="card-panel"><div class="section-head"><h3>Riwayat tagihan (sewa + listrik)</h3></div><div class="table-wrap"><table class="table"><thead>${head}</thead><tbody>` +
    (rows || '<tr><td colspan="10" class="muted">Belum ada tagihan.</td></tr>') + "</tbody></table></div></div>" +
    (pn ? `<div class="card-panel"><div class="section-head"><h3>Biodata & dokumen kontrak</h3></div><div class="kv"><div><small>Nama</small><b>${esc(pn.nama_penghuni)}</b></div><div><small>NIK</small><b>${esc(pn.nik)}</b></div><div><small>TTL</small><b>${esc(pn.tempat_tanggal_lahir)}</b></div><div><small>Asal</small><b>${esc(pn.asal)}</b></div><div><small>WhatsApp</small><b>${esc(pn.no_wa)}</b></div><div><small>Email</small><b>${esc(pn.email)}</b></div></div>` +
      `<div class="doc-links" style="margin-top:14px">${fileBtn(`/files/penghuni/${pn.id}/foto_ktp`, "Foto KTP", pn.ada_ktp)}${fileBtn(`/files/penghuni/${pn.id}/foto_diri`, "Foto diri", pn.ada_diri)}${fileBtn(`/files/kontrak/${k.id}/bukti_chat`, "Bukti chat", k.ada_bukti_chat)}${fileBtn(`/files/kontrak/${k.id}/bukti_bayar`, "Bukti bayar", k.ada_bukti_bayar)}</div></div>` : "") +
    "</div>";
}
HOOKS["dash-penyewa"] = () => { renderDashPenyewa(); loadNotif(); };

async function openFile(url) {
  const w = window.open("", "_blank");
  try {
    const r = await fetch("/api" + url, { headers: authHeaders() });
    if (!r.ok) throw new Error("Berkas tidak tersedia");
    const href = URL.createObjectURL(await r.blob());
    if (w) w.location.href = href; else window.open(href);
  } catch (e) { if (w) w.close(); toast(e.message, "error"); }
}

