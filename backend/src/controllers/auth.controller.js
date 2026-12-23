const bcrpyt = require("bcryptjs");
const generateToken = require("../lib/utils");
const User = require("../models/user.model");
const UserProfile = require("../models/userProfile.model");
const Otp = require("../models/otp.model");
const sendOtpMail = require("../lib/sendMail");
const { randomInt, createHmac } = require("node:crypto");
const normalizeEmail = value => typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim().toLowerCase() : null;
const validPassword = value => typeof value === "string" && value.length >= 8 && Buffer.byteLength(value) <= 72;
const otpHash = (email, otp, purpose) => createHmac("sha256", process.env.JWT_SECRET).update(JSON.stringify([email, otp, purpose])).digest("hex");

async function issueOtp(email, purpose) {
  const otp = String(randomInt(100000, 1000000));
  const digest = otpHash(email, otp, purpose);
  await Otp.deleteMany({ email, purpose });
  await Otp.create({ email, otp: digest, purpose, expiresAt: new Date(Date.now() + 300000) });
  try { await sendOtpMail(email, otp, purpose); }
  catch (err) { await Otp.deleteOne({ email, purpose, otp: digest }); throw err; }
}

const sendOtp = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!email) return res.status(400).json({ message: "Valid email required" });
  try {
    if (await User.exists({ email })) return res.status(409).json({ message: "User already exists" });
    await issueOtp(email, "verify");
    res.json({ message: "OTP sent successfully" });
  } catch { res.status(503).json({ message: "Unable to send verification code" }); }
};

const forgotPassword = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!email) return res.status(400).json({ message: "Valid email required" });
  try {
    if (await User.exists({ email })) await issueOtp(email, "reset");
    res.json({ message: "If an account exists, a reset code has been sent" });
  } catch { res.status(503).json({ message: "Unable to send reset code" }); }
};

const resetPassword = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const { otp, newPassword } = req.body;
  if (!email || typeof otp !== "string" || !/^\d{6}$/.test(otp) || !validPassword(newPassword)) return res.status(400).json({ message: "Valid email, six-digit OTP and password (8–72 bytes) required" });
  try {
    const token = await Otp.findOneAndDelete({ email, purpose: "reset", otp: otpHash(email, otp, "reset"), expiresAt: { $gt: new Date() } });
    if (!token) return res.status(400).json({ message: "Invalid or expired OTP" });
    const password = await bcrpyt.hash(newPassword, 10);
    await User.updateOne({ email }, { password });
    return res.json({ message: "Password reset successfully" });
  } catch { res.status(500).json({ message: "Failed to reset password" }); }
};
const signup = async (req, res) => {
  const { fullName, password, dept, year } = req.body;
  const email = normalizeEmail(req.body.email);

  try {
    if (![fullName, dept, year].every(v => typeof v === "string" && v.trim()) || !email) {
      return res.status(400).json({
        msg: "All fields are not filled",
      });
    }

    if (!validPassword(password)) {
      return res.status(400).json({
        msg: "Password must be 8–72 bytes",
      });
    }

    const user = await User.findOne({ email });
    if (user) {
      return res.status(400).json({
        msg: "User already exists with this email",
      });
    }

    const salt = await bcrpyt.genSalt(10);
    const hashPass = await bcrpyt.hash(password, salt);

    const newUser = new User({
      fullName,
      email,
      password: hashPass,
      dept,
      year,
    });

    await newUser.save();
    const token = generateToken(newUser._id, res);

    return res.status(201).json({
      _id: newUser._id,
      fullName: newUser.fullName,
      email: newUser.email,
      profilePic: newUser.profilePic,
      dept: newUser.dept,
      year: newUser.year,
      role: newUser.role,
      userRole: newUser.userRole,
      token,
    });
  } catch (error) {
    console.log("error in signing up : ", error);
    return res.status(500).json({
      msg: "Internal server Error",
    });
  }
};
const login = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const { password } = req.body;
  try {
    if (!email || typeof password !== "string" || Buffer.byteLength(password) > 72) {
      return res.status(400).json({
        msg: "Fill all the fields first",
      });
    }
    const user = await User.findOne({ email }).select("+password");
    if (!user) {
      return res.status(401).json({
        msg: "Invalid email or password",
      });
    }
    const isPassCorrect = await bcrpyt.compare(password, user.password);
    if (!isPassCorrect) {
      return res.status(401).json({
        msg: "Invalid email or password",
      });
    }
    const token = generateToken(user._id, res);
    res.status(200).json({
      fullName: user.fullName,
      email: user.email,
      profilePic: user.profilePic,
      _id: user._id,
      year: user.year,
      dept: user.dept,
      role: user.role,
      userRole: user.userRole,
      token,
    });
  } catch (error) {
    console.log("Error :", error);
    res.status(500).json({
      msg: "Interal server error",
    });
  }
};

const logout = (req, res) => {
  try {
    res.clearCookie("token", generateToken.cookieOptions());
    res.status(200).json({
      msg: "Successfully logged out",
    });
  } catch (error) {
    res.status(500).json({
      msg: "Internal server error",
    });
  }
};


const checkAuth = (req, res) => {
  try {
    const user = req.user;
    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({
      msg: "Interal server error",
    });
  }
};

const getUserProfile = async (req, res) => {
  try {
    const { userId } = req.params;

    const user = await User.findById(userId)
      .select("fullName email dept about profilePic joinedClubs followedClubs")
      .populate("joinedClubs", "clubName clubIcon description")
      .populate("followedClubs", "clubName clubIcon description");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const settings = await UserProfile.findOne({ user: userId }).lean();
    const self = req.user._id.toString() === userId;
    if (settings?.profileVisibility === "internal" && !self && req.user.role !== "superAdmin" && req.user.userRole !== "admin") return res.status(403).json({ message: "Profile is private" });
    const visible = user.toObject();
    if (!self && settings?.showEmail === false) delete visible.email;
    if (!self && settings?.showDepartment === false) delete visible.dept;
    return res.status(200).json({ user: visible });
  } catch (err) {
    console.error("getUserProfile error:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

const getBrowseUsers = async (req, res) => {
  try {
    const { search } = req.query;
    const currentUserId = req.user._id;

    const filter = { _id: { $ne: currentUserId } };

    if (typeof search === "string" && search.trim()) {
      const escaped = search.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { fullName: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
      ];
    }

    const users = await User.find(filter)
      .select("fullName email profilePic dept year")
      .limit(20);

    return res.status(200).json({ users });
  } catch (err) {
    console.error("getBrowseUsers error:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

module.exports = { signup, login, logout, sendOtp, checkAuth, getUserProfile, getBrowseUsers, forgotPassword, resetPassword };
