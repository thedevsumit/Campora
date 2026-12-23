const jwt = require("jsonwebtoken");
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: process.env.NODE_ENV === "production" ? "none" : "lax", path: "/" });
const generateToken = (userId, res) => {
  const token = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "7d", algorithm: "HS256" });
  res.cookie("token", token, { ...cookieOptions(), maxAge: 7 * 86400000 });
  return token;
};
module.exports = generateToken;
module.exports.cookieOptions = cookieOptions;
