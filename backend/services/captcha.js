const crypto = require("crypto");

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TTL_MS = 5 * 60 * 1000;
const secret = () => process.env.JWT_SECRET || "oikos-captcha-fallback-secret";

function signPayload(payload) {
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

function verifyToken(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [b64, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", secret()).update(b64).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function makeSvg(code) {
  const w = 170, h = 52;
  const letters = code.split("").map((ch, i) => {
    const x = 18 + i * 28;
    const y = 34 + crypto.randomInt(-5, 6);
    const rot = crypto.randomInt(-18, 19);
    return `<text x="${x}" y="${y}" font-family="Georgia,serif" font-size="25" font-weight="bold" fill="#1f3a7a" transform="rotate(${rot} ${x} ${y})">${ch}</text>`;
  }).join("");
  const lines = Array.from({ length: 3 }, () => {
    const x1 = crypto.randomInt(0, w), y1 = crypto.randomInt(0, h);
    const x2 = crypto.randomInt(0, w), y2 = crypto.randomInt(0, h);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#c4622d" stroke-opacity="0.45" stroke-width="1.4"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" rx="8" fill="#fbf7ef"/>${lines}${letters}</svg>`;
}

function create() {
  let code = "";
  for (let i = 0; i < 5; i++) code += CHARS[crypto.randomInt(0, CHARS.length)];
  const captcha_id = signPayload({ c: code, exp: Date.now() + TTL_MS });
  const svg = makeSvg(code);
  return {
    captcha_id,
    image: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
    svg,
  };
}

function verify(captchaId, text) {
  const data = verifyToken(captchaId);
  if (!data || Date.now() > data.exp) return false;
  const given = String(text || "").trim().toUpperCase();
  return given.length === data.c.length && given === data.c;
}

module.exports = { create, verify };