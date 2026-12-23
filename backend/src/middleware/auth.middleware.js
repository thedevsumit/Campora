const jwt = require("jsonwebtoken");
const User = require("../models/user.model");
const mongoose = require("mongoose");

module.exports = async function protectRoute(req, res, next) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : req.cookies?.token;
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (!mongoose.isObjectIdOrHexString(decoded.userId)) throw new Error("Invalid subject");
  } catch {
    return res.status(401).json({ msg: "Unauthorized" });
  }
  try {
    const user = await User.findById(decoded.userId).select("-password");
    if (!user) return res.status(401).json({ msg: "Unauthorized" });
    req.user = user;
    next();
  } catch (error) { next(error); }
};
