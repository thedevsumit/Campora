const express = require("express");
const passport = require("passport");
const { signup, login, logout, sendOtp, checkAuth, getBrowseUsers, forgotPassword, resetPassword } = require("../controllers/auth.controller");
const protectRoute = require("../middleware/auth.middleware");
const { otpLimiter, authLimiter } = require("../middleware/rateLimit.middleware");
const authRoutes = express.Router();

const isProd = process.env.NODE_ENV === "production";
const FRONTEND_URL = isProd
  ? (process.env.FRONTEND_URL_PRODUCTION || "https://campora-8kb0.onrender.com")
  : "http://localhost:5173";

const generateToken = require("../lib/utils");
const { randomBytes, timingSafeEqual } = require("node:crypto");
const User = require("../models/user.model");
const { issueCode, consumeCode, isChallenge } = require("../lib/oauthExchange");
const { completeGoogleLink } = require("../lib/googleLink");
const oauthCookie = { httpOnly: true, secure: isProd, sameSite: "lax", path: "/api/auth/google/callback", maxAge: 600000 };
const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && (isProd ? process.env.GOOGLE_CALLBACK_URL_PRODUCTION : process.env.GOOGLE_CALLBACK_URL_DEVELOPMENT));
authRoutes.get("/providers", (req, res) => res.json({ google: googleEnabled() }));
authRoutes.get("/google", (req, res, next) => {
  if (!googleEnabled()) return res.status(503).json({ message: "Google sign-in not configured" });
  const challenge = req.query.challenge;
  if (!isChallenge(challenge)) return res.status(400).json({ message: "OAuth challenge required" });
  const state = randomBytes(32).toString("hex");
  res.cookie("oauth_state", state, oauthCookie);
  res.cookie("oauth_challenge", challenge, oauthCookie);
  passport.authenticate("google", { session: false, state })(req, res, next);
});
authRoutes.get("/google/callback", (req, res, next) => {
  if (!googleEnabled()) return res.status(503).json({ message: "Google sign-in not configured" });
  const state = req.query.state;
  const saved = req.cookies.oauth_state;
  const challenge = req.cookies.oauth_challenge;
  res.clearCookie("oauth_state", { ...oauthCookie, maxAge: undefined });
  res.clearCookie("oauth_challenge", { ...oauthCookie, maxAge: undefined });
  if (typeof state !== "string" || typeof saved !== "string" || state.length !== 64 || saved.length !== 64 || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(saved) || !timingSafeEqual(Buffer.from(state), Buffer.from(saved)) || !isChallenge(challenge)) {
    return res.status(400).json({ message: "Invalid OAuth state" });
  }
  passport.authenticate("google", { session: false }, async (err, user, info) => {
    if (err || !user) return res.redirect(`${FRONTEND_URL}/login#oauth_error=denied`);
    try {
      const link = info?.linkGoogleId ? { googleId: info.linkGoogleId, email: info.linkEmail } : undefined;
      const code = await issueCode(user._id, challenge, link);
      res.set("Cache-Control", "no-store");
      return res.redirect(link
        ? `${FRONTEND_URL}/login#oauth_code=${code}&oauth_link=1`
        : `${FRONTEND_URL}/home#oauth_code=${code}`);
    } catch { return res.redirect(`${FRONTEND_URL}/login#oauth_error=denied`); }
  })(req, res, next);
});

authRoutes.post("/google/exchange", authLimiter, async (req, res, next) => {
  try {
    if (!googleEnabled()) return res.status(503).json({ message: "Google sign-in not configured" });
    const { code, verifier, password } = req.body || {};
    const exchange = await consumeCode(code, verifier);
    if (!exchange) return res.status(401).json({ message: "Invalid or expired OAuth exchange" });
    const user = exchange.linkGoogleId
      ? await completeGoogleLink(exchange, password)
      : await User.findById(exchange.user).select("-password");
    if (!user) return res.status(401).json({ message: "Unable to complete Google sign-in. Start again and confirm your Campora password if requested." });
    res.set("Cache-Control", "no-store");
    const token = generateToken(user._id, res);
    const { googleId, __v, ...profile } = user.toObject();
    res.json({ ...profile, token });
  } catch (err) { next(err); }
});
authRoutes.post("/sendOtp", otpLimiter, sendOtp);
authRoutes.post("/signup", authLimiter, signup);
authRoutes.post("/login", authLimiter, login);
authRoutes.post("/logout", logout);
authRoutes.post("/forgot-password", otpLimiter, forgotPassword);
authRoutes.post("/reset-password", authLimiter, resetPassword);
authRoutes.get("/check", protectRoute, checkAuth);
authRoutes.get("/browse-users", protectRoute, getBrowseUsers);

module.exports = { authRoutes };
