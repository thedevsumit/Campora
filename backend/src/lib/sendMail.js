const nodemailer = require("nodemailer");
module.exports = async function sendOtpMail(email, otp, purpose) {
  if (!process.env.MAIL_USER || !process.env.MAIL_PASS) throw new Error("SMTP not configured");
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000,
  });
  return transporter.sendMail({
    from: process.env.MAIL_USER, to: email,
    subject: purpose === "reset" ? "Campora password reset" : "Campora verification code",
    text: `Your Campora code is ${otp}. It expires in 5 minutes.`,
  });
};
