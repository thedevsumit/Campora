const mongoose = require("mongoose");

const oauthExchangeSchema = new mongoose.Schema({
  digest: { type: String, required: true, unique: true },
  challenge: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  linkGoogleId: { type: String },
  linkEmail: { type: String },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
oauthExchangeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("OAuthExchange", oauthExchangeSchema);
