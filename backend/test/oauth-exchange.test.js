const {test} = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {randomBytes} = require("node:crypto");
const OAuthExchange = require("../src/models/oauthExchange.model");
const {issueCode, consumeCode, digest, isChallenge} = require("../src/lib/oauthExchange");

test("OAuth exchange never stores the raw code and requires the original verifier", async t => {
  const user = new mongoose.Types.ObjectId();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = digest(verifier);
  let stored;
  t.mock.method(OAuthExchange, "create", async data => { stored = data; return data; });
  t.mock.method(OAuthExchange, "findOneAndDelete", async filter => {
    if (!stored || stored.digest !== filter.digest || stored.challenge !== filter.challenge || stored.expiresAt <= filter.expiresAt.$gt) return null;
    const one = stored; stored = null; return one;
  });
  const code = await issueCode(user, challenge);
  assert.ok(isChallenge(code));
  assert.notEqual(code, stored.digest);
  assert.equal(stored.digest, digest(code));
  assert.equal(await consumeCode(code, randomBytes(32).toString("base64url")), null);
  assert.equal(await consumeCode("invalid", verifier), null);
  assert.equal((await consumeCode(code, verifier)).user, user);
  assert.equal(await consumeCode(code, verifier), null);
  await assert.rejects(issueCode(user,"invalid"));
  const expired = await issueCode(user, challenge);
  stored.expiresAt = new Date(Date.now()-1);
  assert.equal(await consumeCode(expired, verifier), null);
});

const uri=process.env.MONGO_TEST_URI;
test("MongoDB atomically consumes a verifier-bound OAuth code once", { skip: !uri, timeout: 30000 }, async () => {
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) throw Error("Test URI must use localhost");
  await mongoose.connect(uri, {dbName:"campora_oauth_"+Date.now()});
  try {
    await OAuthExchange.init();
    const verifier=randomBytes(32).toString("base64url");
    const code=await issueCode(new mongoose.Types.ObjectId(), digest(verifier));
    const results=await Promise.all(Array.from({length:10},()=>consumeCode(code,verifier)));
    assert.equal(results.filter(Boolean).length,1);
  } finally { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
});
