// public/js/auth.js — the ONLY browser module that touches supabase-js (ADR 0010, docs/03 §3.7).
//
// - Loads the same-origin UMD bundle /vendor/supabase.js lazily (CSP script-src 'self'; global `supabase`).
// - Reads {supabaseUrl, publishableKey} from GET /api/config. Publishable key only, never a secret key.
// - Client: flowType "pkce", storage sessionStorage, storageKey "sb-console" (security R8, R14).
// - Never logs, displays or puts a token in a URL. The only reader of the access token is authFetch().
// - The browser never reads Supabase tables; role and email come from GET /api/me.
//
// Supabase Auth endpoints this module causes supabase-js 2.120.0 to call (all under ${supabaseUrl}/auth/v1):
//   POST /signup                        signUp (with PKCE code_challenge)
//   POST /token?grant_type=password     signInWithPassword
//   GET  /authorize?provider=google…    signInWithOAuth (full-page navigation, not fetch)
//   POST /token?grant_type=pkce         exchangeCode() on callback.html / reset.html
//   POST /token?grant_type=refresh_token  auto refresh and authFetch's one retry
//   POST /verify                        verifyOtp({token_hash, type}) from email links
//   POST /recover                       resetPasswordForEmail
//   GET  /user                          listFactors (via getUser)
//   PUT  /user                          updateUser({password})
//   POST /factors                       mfa.enroll (TOTP)
//   DELETE /factors/{id}                mfa.unenroll (only stale, unverified TOTP factors)
//   POST /factors/{id}/challenge        mfa.challengeAndVerify
//   POST /factors/{id}/verify           mfa.challengeAndVerify
//   POST /logout?scope=local|global|others   signOut

const VENDOR_SRC = "/vendor/supabase.js";
const STORAGE_KEY = "sb-console";
const FLASH_KEY = "soflo-flash"; // sessionStorage; values "signed_in" | "signed_out" for the home page toast
const AFTER_MFA_KEY = "soflo-after-mfa"; // sessionStorage; only value "reset" (no URLs are ever stored)

export const ROUTES = Object.freeze({
  home: "/",
  console: "/console",
  login: "/auth/login.html",
  register: "/auth/register.html",
  forgot: "/auth/forgot.html",
  reset: "/auth/reset.html",
  callback: "/auth/callback.html",
  mfa: "/auth/mfa.html",
});

// UI routing hint ONLY: which /api/me role is sent to the console after sign-in. The server decides access on
// every request (netlify/lib/roles.ts CONSOLE_ROLES, project lead 2026-12-14: super_admin only). Changing
// this constant grants nothing; keep it in step with roles.ts.
const CONSOLE_UI_ROLE = "super_admin";

/** Error with a fixed, safe `code`. Never carries Supabase messages to the screen. */
export class AuthError extends Error {
  constructor(code, cause) {
    super(code);
    this.name = "AuthError";
    this.code = code;
    if (cause) this.cause = cause;
  }
}

// ---------------------------------------------------------------------------------------------
// Client
let clientPromise = null;
const listeners = new Set();

function loadVendor() {
  if (window.supabase && typeof window.supabase.createClient === "function") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = VENDOR_SRC;
    s.async = true;
    s.dataset.supabaseVendor = "";
    s.addEventListener("load", () =>
      window.supabase && typeof window.supabase.createClient === "function" ? resolve() : reject(new AuthError("unavailable")),
    );
    s.addEventListener("error", () => reject(new AuthError("unavailable")));
    document.head.append(s);
  });
}

const HOSTED_OK = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const LOOPBACK_OK = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;
// A loopback Supabase (local dev, e2e) is only trusted when this page itself is served from loopback
// (security-expert, Wave C item 1a). A deployed page never sends passwords to http://localhost.
const pageIsLoopback = () => window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
const urlOk = (u) => HOSTED_OK.test(u) || (LOOPBACK_OK.test(u) && pageIsLoopback());

async function fetchConfig() {
  let res;
  try {
    res = await fetch("/api/config", { cache: "no-store", headers: { accept: "application/json" }, credentials: "same-origin" });
  } catch (e) {
    throw new AuthError(navigator.onLine === false ? "offline" : "unavailable", e);
  }
  if (res.status === 503) throw new AuthError("config_missing");
  if (!res.ok) throw new AuthError("unavailable");
  const cfg = await res.json().catch(() => null);
  if (!cfg || typeof cfg.supabaseUrl !== "string" || typeof cfg.publishableKey !== "string") throw new AuthError("config_missing");
  if (!urlOk(cfg.supabaseUrl) || !cfg.publishableKey.startsWith("sb_publishable_")) throw new AuthError("config_missing");
  return cfg;
}

/** The one supabase-js client (created once per page). Rejects with AuthError on config or load failure. */
export function getClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      await loadVendor();
      const { supabaseUrl, publishableKey } = await fetchConfig();
      const client = window.supabase.createClient(supabaseUrl, publishableKey, {
        auth: {
          flowType: "pkce", // supabase-js defaults to implicit (tokens in the URL fragment)
          storage: window.sessionStorage, // R14: the session does not outlive the tab
          storageKey: STORAGE_KEY,
          persistSession: true,
          autoRefreshToken: true,
          // false on purpose: only callback.html and reset.html exchange a ?code=, explicitly, with
          // exchangeCode() below. A stray ?code= on any other page does nothing.
          detectSessionInUrl: false,
        },
      });
      // Registered right after createClient. Listeners must be synchronous and must not call supabase-js.
      client.auth.onAuthStateChange((event, session) => {
        for (const fn of listeners) {
          try {
            fn(event, session);
          } catch {
            /* a listener must not break auth */
          }
        }
      });
      await client.auth.initialize();
      return client;
    })().catch((e) => {
      clientPromise = null;
      throw e instanceof AuthError ? e : new AuthError("unavailable", e);
    });
  }
  return clientPromise;
}

/**
 * Exchange a PKCE ?code= (Google sign-in, or a same-tab email link) for a session. Needs the code verifier
 * this tab stored when the flow started. Returns {error: null|"link_failed", recovery: boolean}.
 */
export async function exchangeCode(code) {
  if (typeof code !== "string" || !/^[A-Za-z0-9_-]{8,512}$/.test(code)) return { error: "link_failed", recovery: false };
  const client = await getClient();
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data?.session) return { error: "link_failed", recovery: false };
  return { error: null, recovery: data.redirectType === "recovery" };
}

/** Subscribe to supabase-js auth events (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, PASSWORD_RECOVERY…). Sync only. */
export function onAuthChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Remove one-time codes and errors from the address bar (code, token_hash, type, error…). */
export function cleanAuthParamsFromUrl() {
  const url = new URL(window.location.href);
  for (const k of ["code", "token_hash", "type", "error", "error_code", "error_description", "sb"]) url.searchParams.delete(k);
  const clean = url.pathname + (url.searchParams.toString() ? `?${url.searchParams}` : "");
  window.history.replaceState(null, "", clean); // also drops any #fragment
}

/** Auth parameters in the address (query or fragment). Values are only compared, never rendered. */
export function readAuthParams() {
  const q = new URLSearchParams(window.location.search);
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const get = (k) => q.get(k) ?? h.get(k);
  return {
    code: get("code"),
    tokenHash: get("token_hash"),
    type: get("type"),
    error: get("error"),
    errorCode: get("error_code"),
    hasError: Boolean(get("error") || get("error_code") || get("error_description")),
  };
}

export async function getSession() {
  const client = await getClient();
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return data.session ?? null;
}

// ---------------------------------------------------------------------------------------------
// Errors from supabase-js → fixed codes the pages map to Wren's copy. Codes checked against
// auth-js 2.120.0 lib/error-codes.d.ts (2026-12-14).
export function classify(err) {
  if (!err) return null;
  if (err instanceof AuthError) return err.code;
  if (navigator.onLine === false) return "offline";
  const code = typeof err.code === "string" ? err.code : "";
  const status = typeof err.status === "number" ? err.status : 0;
  if (code === "over_request_rate_limit" || (status === 429 && code !== "over_email_send_rate_limit")) return "rate_limited";
  if (code === "over_email_send_rate_limit") return "email_rate_limited";
  if (code === "invalid_credentials" || code === "email_not_confirmed") return "bad_credentials";
  if (code === "signup_disabled" || code === "email_provider_disabled") return "signup_disabled";
  if (code === "weak_password") return "weak_password";
  if (code === "same_password") return "same_password";
  if (code === "mfa_verification_failed" || code === "mfa_challenge_expired") return "bad_code";
  if (code === "insufficient_aal") return "insufficient_aal";
  if (code === "user_already_exists") return "neutral"; // never reveal that an address has an account
  if (err.name === "AuthRetryableFetchError" || status === 0 || status >= 500) return "unavailable";
  if (status === 400 && !code) return "bad_credentials";
  return "failed";
}

// ---------------------------------------------------------------------------------------------
// Flows
const origin = () => window.location.origin;

export async function signUp(email, password) {
  const client = await getClient();
  const { error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: origin() + ROUTES.callback } });
  return classify(error);
}

export async function signInWithPassword(email, password) {
  const client = await getClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  return classify(error);
}

/** Full-page redirect to Google via Supabase. No extra scopes, no offline access, provider token never stored. */
export async function signInWithGoogle() {
  const client = await getClient();
  const { error } = await client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: origin() + ROUTES.callback } });
  return classify(error);
}

export async function resetPasswordForEmail(email) {
  const client = await getClient();
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: origin() + ROUTES.reset });
  return classify(error);
}

/**
 * Email-link sign-in that works in any tab (token_hash email templates; the PKCE verifier lives in one tab's
 * sessionStorage, so ?code= email links opened from a mail app would fail). `type` must be in `allowed`.
 */
export async function verifyEmailLink(tokenHash, type, allowed) {
  if (!allowed.includes(type) || typeof tokenHash !== "string" || !/^[A-Za-z0-9_-]{8,512}$/.test(tokenHash)) return "link_failed";
  const client = await getClient();
  const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data?.session) return "link_failed";
  return null;
}

export async function updatePassword(password) {
  const client = await getClient();
  const { error } = await client.auth.updateUser({ password });
  return classify(error);
}

/**
 * scope "local": this device only ("Sign out"). scope "global": every device ("Sign out everywhere").
 * scope "others": every other session (used after a password change). Names from auth-js SIGN_OUT_SCOPES.
 * Neither revokes an access token before it expires; roles are re-checked on every request.
 */
export async function signOut(scope = "local") {
  if (!["local", "global", "others"].includes(scope)) scope = "local";
  try {
    const client = await getClient();
    await client.auth.signOut({ scope });
  } catch {
    /* local storage is cleared by supabase-js even when the network call fails */
  }
}

/** Sign out, leave a flash for the home page, go home. */
export async function signOutAndGoHome(scope = "local") {
  await signOut(scope);
  setFlash("signed_out");
  window.location.assign(ROUTES.home);
}

export function setFlash(value) {
  try {
    window.sessionStorage.setItem(FLASH_KEY, value);
  } catch {
    /* storage blocked */
  }
}

export function setAfterMfa(value) {
  try {
    if (value === "reset") window.sessionStorage.setItem(AFTER_MFA_KEY, "reset");
    else window.sessionStorage.removeItem(AFTER_MFA_KEY);
  } catch {
    /* storage blocked */
  }
}

export function takeAfterMfa() {
  try {
    const v = window.sessionStorage.getItem(AFTER_MFA_KEY);
    window.sessionStorage.removeItem(AFTER_MFA_KEY);
    return v === "reset" ? "reset" : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// MFA (TOTP). Method names checked against auth-js 2.120.0 GoTrueMFAApi.
export async function mfaStatus() {
  const client = await getClient();
  const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.error) throw new AuthError(classify(aal.error));
  const factors = await client.auth.mfa.listFactors();
  if (factors.error) throw new AuthError(classify(factors.error));
  const verified = factors.data.totp ?? [];
  const unverified = (factors.data.all ?? []).filter((f) => f.factor_type === "totp" && f.status !== "verified");
  return { currentLevel: aal.data.currentLevel, verifiedFactorId: verified[0]?.id ?? null, unverifiedIds: unverified.map((f) => f.id) };
}

/** Start TOTP enrolment. Returns {factorId, qrDataUrl, secret}. Never log the secret or the QR code. */
export async function mfaEnroll(staleIds = []) {
  const client = await getClient();
  for (const id of staleIds) await client.auth.mfa.unenroll({ factorId: id }).catch(() => {});
  const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "SoFlo Plates", issuer: "SoFlo Plates" });
  if (error || !data?.totp) throw new AuthError(classify(error) ?? "failed");
  const qr = data.totp.qr_code; // supabase-js 2.120.0 already prefixes data:image/svg+xml;utf-8,
  return { factorId: data.id, qrDataUrl: typeof qr === "string" && qr.startsWith("data:image/svg+xml") ? qr : null, secret: data.totp.secret };
}

/** Verify a six-digit code for a factor (enrolment or sign-in challenge). Returns null or an error code. */
export async function mfaVerify(factorId, code) {
  const client = await getClient();
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  return classify(error);
}

// ---------------------------------------------------------------------------------------------
// Calling our own API with the token

/**
 * fetch() for our own /api/* routes with `Authorization: Bearer <access token>`.
 * On 401 it refreshes the session once and retries. If that fails, it signs out this tab and goes to the
 * sign-in page (no return URL; docs/03 §3.7). Other statuses (403 mfa_required, 503…) go back to the caller,
 * which shows GATE_COPY. Options: { redirectOnFail: false } to get the 401 back instead of navigating.
 */
export async function authFetch(path, init = {}, { redirectOnFail = true } = {}) {
  if (typeof path !== "string" || !path.startsWith("/api/") || path.startsWith("//")) throw new AuthError("bad_path");
  const client = await getClient();
  const send = (token) => {
    const headers = new Headers(init.headers || {});
    headers.set("authorization", `Bearer ${token}`);
    if (init.body !== undefined && typeof init.body === "string" && !headers.has("content-type")) headers.set("content-type", "application/json");
    return fetch(path, { ...init, headers, credentials: "same-origin", cache: "no-store" });
  };
  const fail = async (res) => {
    if (!redirectOnFail) return res;
    await signOut("local");
    window.location.assign(ROUTES.login);
    throw new AuthError("signed_out");
  };

  const { data } = await client.auth.getSession(); // refreshes an expired access token itself
  if (!data.session) return fail(new Response(null, { status: 401 }));
  let res = await send(data.session.access_token);
  if (res.status !== 401) return res;

  const refreshed = await client.auth.refreshSession();
  if (refreshed.error || !refreshed.data.session) return fail(res);
  res = await send(refreshed.data.session.access_token);
  return res.status === 401 ? fail(res) : res;
}

/** GET /api/me → {ok:true, me:{id,email,role,aal}} or {ok:false, code}. Never navigates. */
export async function getMe() {
  let res;
  try {
    res = await authFetch("/api/me", { method: "GET", headers: { accept: "application/json" } }, { redirectOnFail: false });
  } catch (e) {
    return { ok: false, code: e instanceof AuthError ? e.code : navigator.onLine === false ? "offline" : "unavailable" };
  }
  const body = await res.json().catch(() => null);
  if (res.ok && body && typeof body.id === "string") return { ok: true, me: body };
  if (res.status === 429) return { ok: false, code: "rate_limited" };
  return { ok: false, code: body && typeof body.code === "string" ? body.code : "unavailable" };
}

/** Where to go after any sign-in (Wren §0.2.4, §10.2): console, the authenticator step, or home. */
export function destinationFor(me) {
  if (me.role === CONSOLE_UI_ROLE) return me.aal === "aal2" ? ROUTES.console : ROUTES.mfa;
  return ROUTES.home;
}

/** True if this signed-in user is the console role (UI hint only; the server re-checks every request). */
export function isConsoleUser(me) {
  return Boolean(me && me.role === CONSOLE_UI_ROLE);
}

// ---------------------------------------------------------------------------------------------
// Exact copy for every gate code (Wren, docs/ux/flows-and-copy.md §10.9). Console views (Dax, Ines)
// map the response `code` to a row; they never show the role.
export const GATE_COPY = Object.freeze({
  auth_required: { title: "Please sign in", message: "Please sign in.", actions: ["sign_in"] },
  auth_invalid: { title: "Your session has ended", message: "Your session has ended. Please sign in again.", actions: ["sign_in"] },
  no_profile: { title: "Your account isn't set up yet", message: "Your account isn't set up yet. Ask the project lead.", actions: ["sign_out"] },
  profile_mismatch: { title: "You don't have access", message: "You don't have access to the Agent Console.", actions: ["home", "sign_out"] },
  forbidden_role: { title: "You don't have access", message: "You don't have access to the Agent Console.", actions: ["home", "sign_out"] },
  mfa_required: { title: "One more step", message: "Confirm your sign-in with your authenticator app.", actions: ["enter_code"] },
  auth_unavailable: { title: "Sign-in isn't available", message: "Sign-in service is unavailable. Try again in a minute.", actions: ["retry"] },
  config_missing: { title: "Sign-in isn't set up", message: "Sign-in isn't set up yet. Try again later.", actions: ["retry"] },
  rate_limited: { title: "Too many requests", message: "Too many requests. Wait a minute and try again.", actions: ["retry"] },
  bad_origin: { title: "That request was blocked", message: "Reload the page and try again.", actions: ["reload"] },
  offline: { title: "You're offline or the connection dropped", message: "The Agent Console needs a connection.", actions: ["retry"] },
});
