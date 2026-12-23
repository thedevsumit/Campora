const { randomBytes, createHash } = require("node:crypto");
const OAuthExchange = require("../models/oauthExchange.model");
const digest = value => createHash("sha256").update(value).digest("base64url");
const isChallenge = value => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const isVerifier = value => typeof value === "string" && /^[A-Za-z0-9._~-]{43,128}$/.test(value);

async function issueCode(userId, challenge) {
  if (!isChallenge(challenge)) throw new Error("Invalid OAuth challenge");
  const code = randomBytes(32).toString("base64url");
  await OAuthExchange.create({ digest: digest(code), user: userId, challenge, expiresAt: new Date(Date.now() + 120000) });
  return code;
}

async function consumeCode(code, verifier) {
  if (!isChallenge(code) || !isVerifier(verifier)) return null;
  // One atomic operation enforces expiry, verifier binding and single use.
  return OAuthExchange.findOneAndDelete({ digest: digest(code), challenge: digest(verifier), expiresAt: { $gt: new Date() } });
}

module.exports = { issueCode, consumeCode, isChallenge, isVerifier, digest };
