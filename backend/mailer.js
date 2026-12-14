const nodemailer = require("nodemailer");

let transporter = null;
const smtpReady = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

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
  if (!smtpReady()) {
    console.log(`\n[MAIL-DEV] Kepada: ${to}\n[MAIL-DEV] Subjek: ${subject}\n${text}\n`);
    return { sent: false, dev: true };
  }
  try {
    await getTransporter().sendMail({
      from: process.env.MAIL_FROM || `"Oikos" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      html,
    });
    return { sent: true };
  } catch (err) {
    console.error("[SMTP_ERROR]", err.message);
    const e = new Error(`Gagal mengirim email OTP (${err.code || err.message}). Periksa konfigurasi SMTP di Vercel.`);
    e.status = 502;
    throw e;
  }
}

module.exports = { sendMail, smtpReady };