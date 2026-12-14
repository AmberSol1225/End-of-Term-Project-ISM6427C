# CSRF defence for Console POST endpoints

Source (read 2026-12-14): OWASP CSRF Prevention Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

- "If your software targets only modern browsers, you may rely on Fetch Metadata headers together with the fallback options described below to block cross-site state-changing requests."
- `Sec-Fetch-Site` is "the primary signal": values `same-origin`, `same-site`, `cross-site`, `none`.
- Supported "in all modern browsers ... (Chrome, Edge, Firefox, Safari 16.4+, and even in webviews on both iOS and Android)". But "a fallback to standard origin verification headers **is a mandatory requirement**" for browsers that do not send it.
- Custom request headers: "requests with custom headers are automatically subject to the same-origin policy".
- SameSite cookies help but are defence in depth.

## Our rule for every state-changing Console request (POST/PUT/DELETE)
1. If `Sec-Fetch-Site` is present, it must be `same-origin`.
2. Otherwise `Origin` must equal our site origin (`process.env.URL` on Netlify).
3. Require `content-type: application/json` (forces a CORS preflight for cross-site fetches).
4. Plus the `SameSite=Strict` `__Host-` cookie.
Reject with 403 and log the reason (never the cookie). See `../examples/02-session-and-csrf.mjs`.
