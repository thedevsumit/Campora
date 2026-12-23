import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createGoogleChallenge, startGoogleOAuth, consumeGoogleCallback } from "../src/lib/googleOAuth.js";

function fakeBrowser(href = "https://campora.example/login") {
  const entries = new Map();
  const initial = new URL(href);
  const browser = {
    crypto: webcrypto,
    location: {
      href,
      origin: initial.origin,
      assign(url) { browser.location.href = url; },
    },
    sessionStorage: {
      getItem(key) { return entries.get(key) ?? null; },
      setItem(key, value) { entries.set(key, value); },
      removeItem(key) { entries.delete(key); },
    },
    history: {
      state: {},
      replaceState(_state, _title, path) {
        browser.location.href = new URL(path, initial.origin).href;
      },
    },
  };
  return browser;
}

test("S256 challenge matches RFC 7636 reference example", async () => {
  assert.equal(
    await createGoogleChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", webcrypto),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("Google start persists a fresh verifier and redirects with just the challenge", async () => {
  const browser = fakeBrowser();
  await startGoogleOAuth("https://api.example/api/", browser);
  const redirect = new URL(browser.location.href);
  const verifier = browser.sessionStorage.getItem("campora_google_verifier");
  assert.match(verifier, /^[\w-]{43}$/);
  assert.equal(redirect.origin, "https://api.example");
  assert.equal(redirect.pathname, "/api/auth/google");
  assert.equal(redirect.searchParams.get("challenge"), await createGoogleChallenge(verifier, webcrypto));
  assert.equal(redirect.searchParams.has("verifier"), false);
  await startGoogleOAuth("/api", browser);
  assert.notEqual(browser.sessionStorage.getItem("campora_google_verifier"), verifier);
});

test("Google callback removes fragment and consumes verifier exactly once", () => {
  const browser = fakeBrowser("https://campora.example/home?source=login#oauth_code=abc123");
  browser.sessionStorage.setItem("campora_google_verifier", "verifier");
  assert.deepEqual(consumeGoogleCallback(browser), { code: "abc123", verifier: "verifier" });
  assert.equal(browser.location.href, "https://campora.example/home?source=login");
  assert.equal(browser.sessionStorage.getItem("campora_google_verifier"), null);
  assert.equal(consumeGoogleCallback(browser), null);
  browser.location.href += "#oauth_code=abc123";
  assert.deepEqual(consumeGoogleCallback(browser), { error: true });
});

test("denied, malformed, and legacy error callbacks leave no verifier or sensitive URL data", () => {
  for (const suffix of ["#oauth_error=denied", "#oauth_code=", "?error=oauth_failed"]) {
    const browser = fakeBrowser("https://campora.example/login" + suffix);
    browser.sessionStorage.setItem("campora_google_verifier", "verifier");
    assert.deepEqual(consumeGoogleCallback(browser), { error: true });
    assert.equal(browser.sessionStorage.getItem("campora_google_verifier"), null);
    assert.equal(browser.location.href, "https://campora.example/login");
  }
});

test("unrelated hashes remain intact", () => {
  const browser = fakeBrowser("https://campora.example/home#events");
  assert.equal(consumeGoogleCallback(browser), null);
  assert.equal(browser.location.href, "https://campora.example/home#events");
});

test("link callback retains in-memory intent while removing code and verifier from storage", () => {
  const browser = fakeBrowser("https://campora.example/login#oauth_code=abc&oauth_link=1");
  browser.sessionStorage.setItem("campora_google_verifier", "verifier");
  assert.deepEqual(consumeGoogleCallback(browser), { code: "abc", verifier: "verifier", link: true });
  assert.equal(browser.location.href, "https://campora.example/login");
  assert.equal(browser.sessionStorage.getItem("campora_google_verifier"), null);
  assert.equal(consumeGoogleCallback(browser), null);
});
