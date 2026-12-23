const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { randomBytes } = require("node:crypto");
const User = require("../src/models/user.model");
const OAuthExchange = require("../src/models/oauthExchange.model");
const { resolveGoogleAccount } = require("../src/lib/passport");
const { issueCode, consumeCode, digest } = require("../src/lib/oauthExchange");
const { completeGoogleLink } = require("../src/lib/googleLink");

const profile = (id, email, verified = true) => ({
  id, emails: [{ value: email }], _json: { email_verified: verified }, displayName: "Synthetic Fixture",
});
const resolve = p => new Promise((accept, reject) => {
  resolveGoogleAccount(null, null, p, (error, user, info) => error ? reject(error) : accept({ user, info }));
});

test("link requires the existing password, matching email and an unlinked identity", async t => {
  const hashed = await bcrypt.hash("fixture-password", 4);
  const user = { _id: "fixture", email: "existing@example.invalid", password: hashed };
  const exchange = { user: user._id, linkGoogleId: "google-fixture", linkEmail: user.email };
  t.mock.method(User, "findById", () => ({ select: async () => user }));
  let writes = 0;
  t.mock.method(User, "findOneAndUpdate", (filter, update) => ({ select: async () => {
    writes++;
    assert.deepEqual(filter, { _id: user._id, email: user.email, password: hashed, googleId: { $in: [null, ""] } });
    assert.deepEqual(update, { $set: { googleId: exchange.linkGoogleId } });
    return { _id: user._id, googleId: exchange.linkGoogleId };
  }}));
  assert.equal(await completeGoogleLink(exchange, undefined), null);
  assert.equal(await completeGoogleLink(exchange, "wrong-password"), null);
  assert.equal(await completeGoogleLink({ ...exchange, linkEmail: "other@example.invalid" }, "fixture-password"), null);
  user.googleId = "other-google-id";
  assert.equal(await completeGoogleLink(exchange, "fixture-password"), null);
  assert.equal(writes, 0);
  delete user.googleId;
  assert.equal((await completeGoogleLink(exchange, "fixture-password")).googleId, exchange.linkGoogleId);
  assert.equal(writes, 1);
});

test("verified existing Google email alone cannot link an account", async t => {
  const user = { _id: "fixture", email: "existing@example.invalid" };
  t.mock.method(User, "findOne", filter => filter.googleId ? Promise.resolve(null) : ({ select: async () => user }));
  const create = t.mock.method(User, "create", async () => { throw Error("must not create"); });
  const result = await resolve(profile("google-fixture", user.email));
  assert.equal(result.user, user);
  assert.deepEqual(result.info, { linkGoogleId: "google-fixture", linkEmail: user.email });
  assert.equal(user.googleId, undefined);
  assert.equal(create.mock.callCount(), 0);
  await assert.rejects(resolve(profile("google-fixture", user.email, false)), /Verified Google email required/);
  user.googleId = "different-subject";
  await assert.rejects(resolve(profile("google-fixture", user.email)), /Google identity does not match/);
});

const uri = process.env.MONGO_TEST_URI;
test("MongoDB Google link is verifier-bound, single-use, unique and preserves original account", { skip: !uri, timeout: 30000 }, async () => {
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) throw Error("Test URI must use localhost");
  await mongoose.connect(uri, { dbName: "campora_link_" + Date.now() });
  try {
    await Promise.all([User.init(), OAuthExchange.init()]);
    const pw = "fixture-password";
    const student = await User.create({ fullName: "Fixture", email: "existing@example.invalid", password: await bcrypt.hash(pw, 4) });
    const result = await resolve(profile("google-123", student.email));
    assert.equal(String(result.user._id), String(student._id));
    assert.equal((await User.findById(student._id)).googleId, undefined);
    const verifier = randomBytes(32).toString("base64url");
    const link = { googleId: result.info.linkGoogleId, email: result.info.linkEmail };
    const badCode = await issueCode(student._id, digest(verifier), link);
    assert.equal(await consumeCode(badCode, randomBytes(32).toString("base64url")), null);
    const badExchange = await consumeCode(badCode, verifier);
    assert.equal(await completeGoogleLink(badExchange, "incorrect"), null);
    assert.equal(await consumeCode(badCode, verifier), null);
    const code = await issueCode(student._id, digest(verifier), link);
    const [first, second] = await Promise.all([consumeCode(code, verifier), consumeCode(code, verifier)]);
    assert.equal([first, second].filter(Boolean).length, 1);
    const linked = await completeGoogleLink(first || second, pw);
    assert.equal(String(linked._id), String(student._id));
    assert.equal(linked.googleId, "google-123");
    assert.equal(linked.password, undefined);
    assert.equal(await User.countDocuments(), 1);
    const login = await resolve(profile("google-123", student.email));
    assert.equal(String(login.user._id), String(student._id));
    assert.equal(login.info, undefined);
    const newAccount = await resolve(profile("google-456", "new@example.invalid"));
    assert.equal(newAccount.user.googleId, "google-456");
    assert.equal(await User.countDocuments(), 2);
    const another = await User.create({ fullName: "Other Fixture", email: "other@example.invalid", password: await bcrypt.hash(pw, 4) });
    assert.equal(await completeGoogleLink({ user: another._id, linkEmail: another.email, linkGoogleId: "google-123" }, pw), null);
    assert.equal((await User.findById(another._id)).googleId, undefined);
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("HTTP link exchange cannot mint a session without the Campora password", { skip: !uri, timeout: 30000 }, async () => {
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) throw Error("Test URI must use localhost");
  process.env.GOOGLE_CLIENT_ID = "fixture-client";
  process.env.GOOGLE_CLIENT_SECRET = "fixture-secret";
  process.env.GOOGLE_CALLBACK_URL_DEVELOPMENT = "http://localhost:5000/api/auth/google/callback";
  process.env.JWT_SECRET = "fixture-not-production";
  const express = require("express");
  const cookieParser = require("cookie-parser");
  const jwt = require("jsonwebtoken");
  const { authRoutes } = require("../src/routes/auth.route");
  const app = express();
  app.use(express.json(), cookieParser(), authRoutes);
  let server;
  await mongoose.connect(uri, { dbName: "campora_link_http_" + Date.now() });
  try {
    await Promise.all([User.init(), OAuthExchange.init()]);
    const password = "fixture-password";
    const user = await User.create({ email: "existing@example.invalid", fullName: "Fixture", password: await bcrypt.hash(password, 4) });
    const verifier = randomBytes(32).toString("base64url");
    const link = { email: user.email, googleId: "google-http-fixture" };
    server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    const url = "http://127.0.0.1:" + server.address().port + "/google/exchange";
    const exchange = body => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const deniedCode = await issueCode(user._id, digest(verifier), link);
    const denied = await exchange({ code: deniedCode, verifier });
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).token, undefined);
    assert.equal((await User.findById(user._id)).googleId, undefined);
    const code = await issueCode(user._id, digest(verifier), link);
    const accepted = await exchange({ code, verifier, password });
    assert.equal(accepted.status, 200);
    const body = await accepted.json();
    assert.equal(jwt.verify(body.token, process.env.JWT_SECRET).userId, String(user._id));
    assert.equal(body.password, undefined);
    assert.equal(body.googleId, undefined);
    assert.equal((await exchange({ code, verifier, password })).status, 401);
    const repeat = await issueCode(user._id, digest(verifier));
    const loggedIn = await exchange({ code: repeat, verifier });
    assert.equal(loggedIn.status, 200);
    assert.equal((await loggedIn.json())._id, String(user._id));
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
