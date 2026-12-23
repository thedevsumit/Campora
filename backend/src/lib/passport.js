const GoogleStrategy = require("passport-google-oauth20").Strategy;
const User = require("../models/user.model");
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");

const isProd = process.env.NODE_ENV === "production";
const GOOGLE_CALLBACK_URL = isProd
  ? process.env.GOOGLE_CALLBACK_URL_PRODUCTION
  : process.env.GOOGLE_CALLBACK_URL_DEVELOPMENT;

const resolveGoogleAccount = async (accessToken, refreshToken, profile, done) => {
  try {
    const email = profile.emails?.[0]?.value?.toLowerCase();
    if (!email || typeof profile.id !== "string" || !profile.id || !(profile._json?.email_verified === true || profile.emails?.[0]?.verified === true)) return done(new Error("Verified Google email required"), null);

    let user = await User.findOne({ googleId: profile.id });
    if (user) {
      return done(null, user);
    }

    const existing = await User.findOne({ email }).select("_id email googleId");
    if (existing) {
      // Do not link or issue a session based on a matching email alone.
      // Carry only the verified provider identity into the single-use exchange.
      if (existing.googleId) return done(new Error("Google identity does not match"), null);
      return done(null, existing, { linkGoogleId: profile.id, linkEmail: email });
    }
    user = await User.create({
      fullName: profile.displayName || email.split("@")[0],
      email,
      googleId: profile.id,
      password: await bcrypt.hash(randomBytes(32).toString("hex"), 10),
      profilePic: (profile.photos && profile.photos[0]) ? profile.photos[0].value : "",
      dept: "",
      year: "",
    });
    return done(null, user);
  } catch (err) {
    return done(err, null);
  }
};

const initializePassport = (passport) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !GOOGLE_CALLBACK_URL) return false;
  passport.use(
    "google",
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: GOOGLE_CALLBACK_URL,
        tokenURL: "https://oauth2.googleapis.com/token",
        userProfileURL: "https://openidconnect.googleapis.com/v1/userinfo",
        scope: ["openid", "profile", "email"],
      },
      resolveGoogleAccount
    )
  );

  passport.serializeUser((user, done) => { done(null, user._id.toString()); });
  passport.deserializeUser(async (id, done) => {
    try {
      const user = await User.findById(id);
      done(null, user);
    } catch (err) { done(err, null); }
  });
  return true;
};

module.exports = { initializePassport, resolveGoogleAccount };
