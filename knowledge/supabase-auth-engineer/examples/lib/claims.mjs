// Checks that must run on the claims of a Supabase access token AFTER its signature has
// been verified, whichever verifier did that (jose, or supabase.auth.getClaims()).
// getClaims() verifies the signature and `exp`, but its source (auth-js GoTrueClient.ts)
// does not compare `iss`, `aud`, `role` or `is_anonymous`, so we do.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateClaims(claims, { supabaseUrl, nowSeconds = Math.floor(Date.now() / 1000), skewSeconds = 5 }) {
  if (!claims || typeof claims !== "object") return "no claims";
  if (claims.iss !== `${supabaseUrl}/auth/v1`) return "wrong issuer";
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes("authenticated")) return "wrong audience";           // anon/service tokens use other values
  if (typeof claims.exp !== "number" || claims.exp + skewSeconds < nowSeconds) return "expired or no exp";
  if (typeof claims.sub !== "string" || !UUID.test(claims.sub)) return "bad subject";
  if (claims.role !== "authenticated") return "not an authenticated-role token";
  if (claims.is_anonymous === true) return "anonymous user";
  return null;
}
