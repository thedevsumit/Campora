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
const oauthCookie = { httpOnly: true, secure: isProd, sameSite: "lax", path: "/api/auth/google/callback", maxAge: 600000 };
const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && (isProd ? process.env.GOOGLE_CALLBACK_URL_PRODUCTION : process.env.GOOGLE_CALLBACK_URL_DEVELOPMENT));
authRoutes.get("/google", (req, res, next) => {
  if (!googleEnabled()) return res.status(503).json({ message: "Google sign-in not configured" });
  const state = randomBytes(32).toString("hex");
  res.cookie("oauth_state", state, oauthCookie);
  passport.authenticate("google", { session: false, state })(req, res, next);
});
authRoutes.get("/google/callback", (req, res, next) => {
  if (!googleEnabled()) return res.status(503).json({ message: "Google sign-in not configured" });
  const state = req.query.state;
  const saved = req.cookies.oauth_state;
  res.clearCookie("oauth_state", { ...oauthCookie, maxAge: undefined });
  if (typeof state !== "string" || typeof saved !== "string" || state.length !== 64 || saved.length !== 64 || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(saved) || !timingSafeEqual(Buffer.from(state), Buffer.from(saved))) {
    return res.status(400).json({ message: "Invalid OAuth state" });
  }
  passport.authenticate("google", { session: false }, (err, user) => {
    if (err || !user) return res.redirect(`${FRONTEND_URL}/login?error=oauth_failed`);
    generateToken(user._id, res);
    res.redirect(`${FRONTEND_URL}/home`);
  })(req, res, next);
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
