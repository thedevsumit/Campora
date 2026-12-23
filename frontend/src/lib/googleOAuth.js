// Keep the verifier in this tab only; the callback returns a one-time code,
// never a long-lived session token. A second tab cannot complete the exchange.
const VERIFIER_KEY = "campora_google_verifier";

export function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function createGoogleChallenge(verifier, cryptoApi = crypto) {
  return base64url(new Uint8Array(await cryptoApi.subtle.digest(
    "SHA-256", new TextEncoder().encode(verifier),
  )));
}

export async function startGoogleOAuth(apiBase, browser = window) {
  if (!browser.crypto?.subtle) throw new Error("Google sign-in requires a secure connection.");
  const verifier = base64url(browser.crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await createGoogleChallenge(verifier, browser.crypto);
  const endpoint = new URL(`${apiBase.replace(/\/$/, "")}/auth/google`, browser.location.origin);
  endpoint.searchParams.set("challenge", challenge);
  browser.sessionStorage.setItem(VERIFIER_KEY, verifier);
  browser.location.assign(endpoint.href);
}

export function consumeGoogleCallback(browser = window) {
  const url = new URL(browser.location.href);
  const params = new URLSearchParams(url.hash.slice(1));
  const legacyError = url.searchParams.get("error") === "oauth_failed";
  if (!params.has("oauth_code") && !params.has("oauth_error") && !legacyError) return null;

  // Clear sensitive callback data before loading additional resources or
  // contacting the server, including malformed and replayed callbacks.
  url.hash = "";
  if (legacyError) url.searchParams.delete("error");
  browser.history.replaceState(browser.history.state, "", url.pathname + url.search);
  const verifier = browser.sessionStorage.getItem(VERIFIER_KEY);
  browser.sessionStorage.removeItem(VERIFIER_KEY);
  const code = params.get("oauth_code");
  if (legacyError || params.has("oauth_error") || !verifier || !code) return { error: true };
  return { code, verifier, ...(params.get("oauth_link") === "1" ? { link: true } : {}) };
}
