// Read the caller's role the way ADR 0010 says: plain fetch to PostgREST with the PUBLISHABLE key
// in `apikey` and the USER's access token in `Authorization`, so Row Level Security decides what
// comes back. No supabase-js on the server. Returns the row, null for "no row", and throws on
// anything else (the gate turns a throw into 503 auth_unavailable: fail closed).
export function createProfileFetcher({ supabaseUrl, publishableKey, fetchImpl = fetch, timeoutMs = 5000 }) {
  if (!/^sb_publishable_/.test(publishableKey)) throw new Error("expected a publishable key (sb_publishable_...)");
  return async function fetchProfile(token, sub) {
    const url = `${supabaseUrl}/rest/v1/profiles?select=id,role&id=eq.${encodeURIComponent(sub)}`;
    const res = await fetchImpl(url, {
      headers: { apikey: publishableKey, authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`profiles lookup failed: HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error("unexpected profiles response");
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error("more than one profile row");   // cannot happen with a primary key; refuse anyway
    return rows[0];
  };
}
