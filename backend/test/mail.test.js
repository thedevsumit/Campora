const { test } = require("node:test");
const assert = require("node:assert/strict");
const sendOtpMail = require("../src/lib/sendMail");

test("HTTPS mail provider sends only the intended reset code and verifies accepted status", async () => {
  const env = { MAIL_PROVIDER: "resend", RESEND_API_KEY: "synthetic", MAIL_FROM: "Campora <test@example.invalid>" };
  const result = await sendOtpMail("recipient@example.invalid", "123456", "reset", { env, fetch: async (url, opts) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(opts.method, "POST");
    assert.equal(opts.headers.Authorization, "Bearer synthetic");
    const body = JSON.parse(opts.body);
    assert.deepEqual(body.to, ["recipient@example.invalid"]);
    assert.match(body.subject, /password reset/);
    assert.match(body.text, /123456/);
    assert.ok(opts.signal instanceof AbortSignal);
    return { ok: true };
  }});
  assert.deepEqual(result, { provider: "resend", accepted: true });
});

test("HTTPS mail fails closed without configuration or provider acceptance", async () => {
  await assert.rejects(sendOtpMail("recipient@example.invalid", "123456", "reset", {env:{MAIL_PROVIDER:"resend"}, fetch:()=>{throw Error("unexpected fetch");}}), /not configured/);
  await assert.rejects(sendOtpMail("recipient@example.invalid", "123456", "reset", {env:{MAIL_PROVIDER:"resend", RESEND_API_KEY:"synthetic", MAIL_FROM:"test@example.invalid"}, fetch: async()=>({ok:false})}), /delivery failed/);
});

test("SMTP transport remains supported on permitted hosts and is closed", async () => {
  let closed = false;
  const result = await sendOtpMail("recipient@example.invalid", "123456", "reset", {
    env: { MAIL_USER: "sender@example.invalid", MAIL_PASS: "synthetic", SMTP_PORT: "587" },
    createTransport: opts => {
      assert.equal(opts.port, 587);
      assert.equal(opts.secure, false);
      return {
        sendMail: async message => {assert.equal(message.to,"recipient@example.invalid");return {accepted:[message.to]};},
        close: () => { closed = true; },
      };
    },
  });
  assert.deepEqual(result.accepted, ["recipient@example.invalid"]);
  assert.equal(closed, true);
});
