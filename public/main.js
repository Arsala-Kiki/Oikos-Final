/* =====================================================================
   OIKOS – main.js: event delegation global & inisialisasi
   (dimuat paling akhir; modul lain mendaftarkan ACTIONS / FORMS / HOOKS)
   ===================================================================== */
document.addEventListener("click", async (e) => {
  const t = e.target instanceof Element ? e.target : e.target.parentElement;
  if (!t) return;

  // Navigasi: berlaku untuk semua [data-go], termasuk tombol "Masuk"
  const nav = t.closest("[data-go]");
  if (nav) { e.preventDefault(); return go(nav.dataset.go); }

  // Lonceng notifikasi
  if (t.closest("#bellBtn")) { const p = $("#notifPanel"); p.hidden = !p.hidden; return; }
  const ni = t.closest("[data-notif]");
  if (ni) { await api(`/notifikasi/${ni.dataset.notif}/baca`, { method: "POST" }).catch(() => {}); return loadNotif(); }
  if (t.closest('[data-act="notif-all"]')) { await api("/notifikasi/baca-semua", { method: "POST" }).catch(() => {}); return loadNotif(); }
  if (!t.closest("#userArea")) $("#notifPanel").hidden = true;

  // Tombol lihat/sembunyikan password
  const pwBtn = t.closest("[data-pw-toggle]");
  if (pwBtn) {
    const input = document.getElementById(pwBtn.dataset.pwToggle);
    if (input) {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      pwBtn.classList.toggle("is-shown", show);
      pwBtn.setAttribute("aria-pressed", String(show));
      pwBtn.setAttribute("aria-label", show ? "Sembunyikan password" : "Tampilkan password");
      pwBtn.textContent = show ? "🙈" : "👁";
    }
    return;
  }

  if (t.closest("#btnLogout")) return logout(false);
  const cap = t.closest("[data-captcha-refresh]");
  if (cap) return loadCaptcha(cap.closest("form"));

  // Galeri foto pada modal detail kamar
  const gal = t.closest("[data-gal]");
  if (gal) {
    const pics = JSON.parse(gal.closest(".modal").dataset.pics || "[]");
    const p = pics[Number(gal.dataset.gal)];
    if (p) {
      $("#galMain").src = p.src;
      $("#galLabel").textContent = p.label;
      $$("[data-gal]", gal.parentElement).forEach((x) => x.classList.toggle("on", x === gal));
    }
    return;
  }

  // Aksi bertanda data-act (didaftarkan di owner.js / admin.js)
  const actEl = t.closest("[data-act]");
  if (actEl && ACTIONS[actEl.dataset.act]) { e.preventDefault(); return ACTIONS[actEl.dataset.act](actEl); }
  if (actEl && actEl.dataset.act === "notif-all") return;

  const det = t.closest("[data-detail]");
  if (det) return openDetail(det.dataset.detail);
  const minat = t.closest("[data-minat]");
  if (minat) { const [k, ti] = minat.dataset.minat.split(":").map(Number); return openMinat(k, ti); }
  const file = t.closest("[data-file]");
  if (file) return openFile(file.dataset.file);

  // Pencari / wizard
  const run = async (fn, okMsg) => {
    try { await fn(); if (okMsg) toast(okMsg, "ok"); return true; } catch (err) { toast(err.message, "error"); return false; }
  };
  const kf = t.closest("[data-konfirm]");
  if (kf) {
    const [id, jadi] = kf.dataset.konfirm.split(":");
    if (await run(() => api(`/peminat/${id}/konfirmasi`, { method: "POST", body: { jadi: jadi === "1" } }))) renderDashPencari();
    return;
  }
  const bm = t.closest("[data-batal-minat]");
  if (bm) {
    if (confirm("Batalkan pengajuan ini?") && (await run(() => api(`/peminat/${bm.dataset.batalMinat}/batal`, { method: "POST" }), "Pengajuan dibatalkan"))) renderDashPencari();
    return;
  }
  const wz = t.closest("[data-wiz]");
  if (wz) {
    if (wz.dataset.wiz === "prev") { wiz.step--; return renderWizard(); }
    const err = wizValidate(wiz.step);
    if (err) { const el = $("#wizErr"); el.hidden = false; el.textContent = err; return; }
    if (wiz.step < 3) { wiz.step++; return renderWizard(); }
    return wizSubmit();
  }

  // Tab dashboard
  const tab = t.closest("[data-otab]");
  if (tab) return showOwnerTab(tab.dataset.otab);
  if (t.closest("#genTagihan")) return ACTIONS["tagihan-generate"]();
  const at = t.closest("[data-atab]");
  if (at) return showAdminTab(at.dataset.atab);
});

document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-form]");
  if (!f) return;
  e.preventDefault();
  if (FORMS[f.dataset.form]) FORMS[f.dataset.form](f);
});

document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.wf) { wiz.f[t.dataset.wf] = t.value; if (/durasi/.test(t.dataset.wf)) wizEstimate(); }
});

document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "kosSelect") { own.kosId = Number(t.value); own.selected = null; own.editProp = null; loadOwnerKos(); return; }
  if (t.dataset && t.dataset.loc) return updateLoc(t.closest("form"), t.dataset.loc);
  // formulir tipe kamar: tampilkan kolom tarif kWh / detail KM sesuai pilihan
  if (t.name === "jenis_listrik") { const box = $("[data-pasca-box]", t.closest("form")); if (box) box.hidden = t.value !== "PASCABAYAR"; }
  if (t.name === "fas" && t.value === "Kamar mandi dalam") { const box = $("[data-km-box]", t.closest("form")); if (box) box.hidden = !t.checked; }
  // batas jumlah foto pada input file
  if (t.type === "file" && t.dataset.max && t.files.length > Number(t.dataset.max)) {
    toast(`Maksimal ${t.dataset.max} foto pada kolom ini`, "error");
    t.value = "";
  }
  if (t.dataset && t.dataset.wfile) {
    const file = t.files[0];
    const label = $(`[data-wname="${t.dataset.wfile}"]`);
    if (file && file.size > MAX_FILE) { t.value = ""; delete wiz.files[t.dataset.wfile]; label.textContent = ""; return toast("Ukuran file maksimal 5 MB", "error"); }
    if (file) { wiz.files[t.dataset.wfile] = file; label.textContent = "✓ " + file.name; }
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

(async function init() {
  const safe = (fn) => { try { fn(); } catch (err) { console.error(err); } };
  safe(renderLandingStatic);
  safe(initFinder);
  safe(initOwner);
  safe(initExport);
  safe(bindLogin);
  safe(() => bindRegister($("#registerForm"), "/auth/register"));
  safe(() => bindRegister($("#adminForm"), "/auth/register-admin"));
  safe(bindOtp);
  if (location.pathname === "/admin-register") history.replaceState(null, "", "/#admin-register");
  await loadMe();
  renderChrome();
  if (state.user) { loadNotif(); notifPoll = setInterval(loadNotif, 60000); }
  route();
})();
