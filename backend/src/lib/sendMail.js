const nodemailer = require("nodemailer");

// Render free web services block SMTP ports. Use HTTPS delivery when
// RESEND_API_KEY and a verified sender are configured; keep SMTP for hosts
// that permit it. Never include provider response bodies or codes in logs.
async function sendOtpMail(email, otp, purpose, deps = {}) {
  const env = deps.env || process.env;
  const sendFetch = deps.fetch || fetch;
  const subject = purpose === "reset" ? "Campora password reset" : "Campora verification code";
  const text = `Your Campora code is ${otp}. It expires in 5 minutes.`;

  if (env.MAIL_PROVIDER === "resend") {
    if (!env.RESEND_API_KEY || !env.MAIL_FROM) throw new Error("HTTPS email provider not configured");
    const response = await sendFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject, text }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("HTTPS email delivery failed");
    return { provider: "resend", accepted: true };
  }

  if (!env.MAIL_USER || !env.MAIL_PASS) throw new Error("SMTP not configured");
  const transporter = (deps.createTransport || nodemailer.createTransport)({
    host: env.SMTP_HOST || "smtp.gmail.com",
    port: Number(env.SMTP_PORT || 465),
    secure: Number(env.SMTP_PORT || 465) === 465,
    auth: { user: env.MAIL_USER, pass: env.MAIL_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000,
  });
  try {
    return await transporter.sendMail({ from: env.MAIL_FROM || env.MAIL_USER, to: email, subject, text });
  } finally {
    transporter.close();
  }
}

module.exports = sendOtpMail;
