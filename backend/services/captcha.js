const crypto = require("crypto");

const store = new Map(); // id -> { text, exp }
const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // tanpa 0/O/1/I agar mudah dibaca

function svgFor(text) {
  const rnd = (a, b) => a + Math.random() * (b - a);
  let out = '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="50" viewBox="0 0 150 50"><rect width="150" height="50" rx="8" fill="#F3EFE8"/>';
  for (let i = 0; i < 6; i++) {
    out += `<line x1="${rnd(0, 150).toFixed(1)}" y1="${rnd(0, 50).toFixed(1)}" x2="${rnd(0, 150).toFixed(1)}" y2="${rnd(0, 50).toFixed(1)}" stroke="#C4622D" stroke-opacity="0.35" stroke-width="1.4"/>`;
  }
  [...text].forEach((ch, i) => {
    const x = 18 + i * 25;
    const y = rnd(31, 38).toFixed(1);
    out += `<text x="${x}" y="${y}" font-family="Georgia,serif" font-size="${rnd(24, 30).toFixed(0)}" font-weight="700" fill="#1E3A8A" transform="rotate(${rnd(-18, 18).toFixed(1)} ${x} ${y})">${ch}</text>`;
  });
  return out + "</svg>";
}

function create() {
  const now = Date.now();
  for (const [k, v] of store) if (v.exp < now) store.delete(k);
  let text = "";
  for (let i = 0; i < 5; i++) text += CHARS[crypto.randomInt(CHARS.length)];
  const id = crypto.randomUUID();
  store.set(id, { text, exp: now + 5 * 60 * 1000 });
  const image = "data:image/svg+xml;base64," + Buffer.from(svgFor(text)).toString("base64");
  return { id, image };
}

// Sekali pakai: setiap percobaan (benar/salah) menghabiskan CAPTCHA tersebut
function verify(id, input) {
  const entry = store.get(id);
  store.delete(id);
  return Boolean(entry && entry.exp > Date.now() && String(input || "").trim().toUpperCase() === entry.text);
}

module.exports = { create, verify };
