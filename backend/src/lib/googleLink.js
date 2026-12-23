const bcrypt = require("bcryptjs");
const User = require("../models/user.model");

// The exchange is consumed atomically before this function runs. The Google
// subject and email come exclusively from the server-side OAuth callback.
// Compare and set also protects against a concurrent password/identity change.
async function completeGoogleLink(exchange, password) {
  if (!exchange?.linkGoogleId || !exchange?.linkEmail ||
      typeof password !== "string" || !password || Buffer.byteLength(password) > 72) return null;
  const user = await User.findById(exchange.user).select("+password email googleId");
  if (!user || user.googleId || user.email !== exchange.linkEmail || !user.password) return null;
  if (!await bcrypt.compare(password, user.password)) return null;
  try {
    return await User.findOneAndUpdate({
      _id: user._id,
      email: exchange.linkEmail,
      password: user.password,
      googleId: { $in: [null, ""] },
    }, {
      $set: { googleId: exchange.linkGoogleId },
    }, { new: true }).select("-password");
  } catch (err) {
    if (err?.code === 11000) return null; // Google subject already belongs to another account.
    throw err;
  }
}

module.exports = { completeGoogleLink };
