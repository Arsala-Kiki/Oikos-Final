const nodemailer = require("nodemailer");

let transporter = null;
const smtpReady = () =>
  Boolean(process.env.BREVO_API_KEY) ||
  Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

function getTransporter() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  return transporter;
}

async function sendMail({ to, subject, text, html }) {
  // 1. Prioritaskan Brevo HTTP API (untuk Vercel / Production)
  if (process.env.BREVO_API_KEY) {
    try {
      const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          accept: "application/json",
          "api-key": process.env.BREVO_API_KEY,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender: {
            name: "Oikos",
            email: process.env.BREVO_SENDER_EMAIL || process.env.SMTP_USER,
          },
          to: [{ email: to }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
      });

      if (!resp.ok) {
        const errText = await resp.text();
        console.error("[BREVO_ERROR]", resp.status, errText);
        const e = new Error(`Gagal mengirim email OTP via Brevo (${resp.status}).`);
        e.status = 502;
        throw e;
      }
      return { sent: true, provider: "brevo" };
    } catch (err) {
      if (err.status) throw err;
      console.error("[BREVO_ERROR]", err.message);
      const e = new Error(`Gagal mengirim email OTP (${err.message}).`);
      e.status = 502;
      throw e;
    }
  }

  // 2. Jika tidak ada Brevo maupun SMTP (mode dev lokal)
  if (!smtpReady()) {
    console.log(`\n[MAIL-DEV] Kepada: ${to}\n[MAIL-DEV] Subjek: ${subject}\n${text}\n`);
    return { sent: false, dev: true };
  }

  // 3. Fallback SMTP Gmail (untuk localhost)
  try {
    await getTransporter().sendMail({
      from: process.env.MAIL_FROM || `"Oikos" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, provider: "smtp" };
  } catch (err) {
    console.error("[SMTP_ERROR]", err.message);
    const e = new Error(`Gagal mengirim email OTP (${err.code || err.message}). Periksa konfigurasi SMTP di Vercel.`);
    e.status = 502;
    throw e;
  }
}

module.exports = { sendMail, smtpReady };