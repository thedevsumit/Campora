/*
 * Run with the existing Campora environment in an authorized deployment.
 * Explicit read-only aggregate and provider connectivity checks; no PII or
 * credentials are printed and no database records are created or changed.
 */
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const cloudinary = require("cloudinary").v2;
const User = require("../src/models/user.model");
const Club = require("../src/models/club.model");

const result = { checkedAt: new Date().toISOString() };
async function check(label, fn) {
  try { result[label] = await fn(); }
  catch (e) { result[label] = { status: "failed", code: typeof e?.code === "string" && /^[A-Z0-9_-]{1,40}$/.test(e.code) ? e.code : "CHECK_FAILED" }; }
}

async function main() {
  await check("database", async () => {
    if (!process.env.MONGO_DB) return { status: "not_configured" };
    // Disable schema initialization/index creation: this is a read-only evidence check.
    await mongoose.connect(process.env.MONGO_DB, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
    const [registeredUsers, approvedActiveClubs, members] = await Promise.all([
      User.countDocuments(),
      Club.countDocuments({ status: "approved", isActive: true }),
      Club.aggregate([
        { $match: { status: "approved", isActive: true } },
        { $unwind: "$members" },
        { $match: { "members.user": { $type: "objectId" } } },
        { $group: { _id: "$members.user" } },
        { $lookup: { from: User.collection.collectionName, localField: "_id", foreignField: "_id", pipeline: [{ $project: { _id: 1 } }], as: "existingUser" } },
        { $match: { "existingUser.0": { $exists: true } } },
        { $count: "count" },
      ]),
    ]);
    return { status: "verified", registeredUsers, approvedActiveClubs, distinctRegisteredClubMembers: members[0]?.count || 0, interpretation: "Registered accounts and approved clubs, not daily/monthly active users." };
  });
  await mongoose.disconnect().catch(() => {});
  await check("email", async () => {
    if (process.env.MAIL_PROVIDER === "resend") return process.env.RESEND_API_KEY && process.env.MAIL_FROM ? { status: "configured", interpretation: "HTTPS mail API configuration present; consented test delivery still required." } : { status: "not_configured" };
    if (!process.env.MAIL_USER || !process.env.MAIL_PASS) return { status: "not_configured" };
    const port = Number(process.env.SMTP_PORT || 465);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com", port, secure: port === 465,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000,
    });
    try { await transport.verify(); return { status: "authenticated", interpretation: "SMTP connection/authentication verified; no email sent." }; }
    finally { transport.close(); }
  });
  await check("cloudinary", async () => {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) return { status: "not_configured" };
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
    await cloudinary.api.ping({ timeout: 10000 });
    return { status: "authenticated", interpretation: "Authenticated Admin API ping; no image uploaded or deleted." };
  });
  await check("googleOAuth", async () => {
    const callback = process.env.NODE_ENV === "production" ? process.env.GOOGLE_CALLBACK_URL_PRODUCTION : process.env.GOOGLE_CALLBACK_URL_DEVELOPMENT;
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !callback) return { status: "not_configured" };
    const url = new URL(callback);
    if (process.env.NODE_ENV === "production" && url.protocol !== "https:") return { status: "invalid_callback_protocol" };
    return { status: "configured", interpretation: "Configuration present. A consenting real Google account must complete sign-in to prove the callback." };
  });
  console.log(JSON.stringify(result, null, 2));
  if (Object.values(result).some(value => ["failed", "not_configured", "invalid_callback_protocol"].includes(value?.status))) process.exitCode = 1;
}
main().catch(() => { console.error("Production verification did not complete."); process.exitCode = 1; });
