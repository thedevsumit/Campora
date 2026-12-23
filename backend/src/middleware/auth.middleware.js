const jwt = require("jsonwebtoken");
const User = require("../models/user.model");
const mongoose = require("mongoose");

function validSubject(req) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : req.cookies?.token;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    return mongoose.isObjectIdOrHexString(decoded.userId) ? decoded.userId : null;
  } catch { return null; }
}

async function protectRoute(req, res, next) {
  const subject = validSubject(req);
  if (!subject) return res.status(401).json({ msg: "Unauthorized" });
  try {
    const user = await User.findById(subject).select("-password");
    if (!user) return res.status(401).json({ msg: "Unauthorized" });
    req.user = user;
    next();
  } catch (error) { next(error); }
};

// For endpoints that authorize only by the current user's ID, avoid fetching
// nonessential profile data; still verify the JWT and confirm the account exists.
async function protectIdentity(req, res, next) {
  const subject = validSubject(req);
  if (!subject) return res.status(401).json({ msg: "Unauthorized" });
  try {
    const record = await User.exists({ _id: subject });
    if (!record) return res.status(401).json({ msg: "Unauthorized" });
    req.user = { _id: record._id };
    next();
  } catch (error) { next(error); }
}

module.exports = protectRoute;
module.exports.protectIdentity = protectIdentity;
