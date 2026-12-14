// Verify a Supabase user access token in a function using only the project URL (no key at
// all is needed: the JWKS endpoint is public). Production code would live in
// netlify/lib/auth.ts; this is the same logic as a plain module so it can be run and tested.
import { createRemoteJWKSet, jwtVerify } from "jose";
import { validateClaims } from "./claims.mjs";

// Asymmetric algorithms only. HS256 (shared secret) is "not recommended for production" in
// the Supabase signing-keys guide, and allowing it here would invite algorithm confusion.
const ALGORITHMS = ["ES256", "RS256"];
// Failures of the key lookup itself (timeout, non-200 from the JWKS URL, network error, unusable key set)
// say nothing about the token. They are "verification unavailable" (503 auth_unavailable), not "bad token" (401).
// A token that merely names an unknown kid is ERR_JWKS_NO_MATCHING_KEY and stays a 401.
const INFRA_CODES = new Set(["ERR_JWKS_TIMEOUT", "ERR_JOSE_GENERIC", "ERR_JWKS_INVALID"]);
const MAX_TOKEN_LENGTH = 4096;                                         // same cap as the Bearer header regex

export function createVerifier({ supabaseUrl, keyResolver, jwksOptions = {}, clockSkewSeconds = 5 }) {
  const issuer = `${supabaseUrl}/auth/v1`;
  const keys = keyResolver ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
    cacheMaxAge: 10 * 60_000,       // jose default; Supabase says do not cache longer, or revocation is slow
    timeoutDuration: 3_000,
    ...jwksOptions,
  });
  return async function verify(token) {
    if (typeof token !== "string" || token.length < 20 || token.length > MAX_TOKEN_LENGTH || token.split(".").length !== 3)
      return { ok: false, code: "malformed" };
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ALGORITHMS,
        issuer,
        audience: "authenticated",
        clockTolerance: clockSkewSeconds,
        requiredClaims: ["exp", "sub"],
      });
      const bad = validateClaims(payload, { supabaseUrl, skewSeconds: clockSkewSeconds });
      if (bad) return { ok: false, code: bad };
      return { ok: true, claims: payload };
    } catch (e) {
      // e.code is a jose error code such as ERR_JWT_EXPIRED or ERR_JWS_SIGNATURE_VERIFICATION_FAILED.
      // It is safe to log. The token and the error message are not (the message can echo claims).
      if (!e?.code || INFRA_CODES.has(e.code)) return { ok: false, infra: true, code: e?.code ?? "jwks_unreachable" };
      return { ok: false, code: e.code };
    }
  };
}
