# Custom headers and rate limiting

Sources (read 2026-12-14):
- Custom headers: https://docs.netlify.com/manage/routing/headers/
- Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/

## Headers
- There are two ways to set them: a `_headers` file in the publish directory, or `[[headers]]` tables in `netlify.toml` (`for = "/path"` plus a `[headers.values]` map).
- **They do not apply to function responses:** "If you are proxying content ... or dealing with a URL handled by a function ... custom headers won't be applied to that content. In those cases, ... the function should return any required headers instead." Every `/api/*` function must therefore set its own `Cache-Control`, `Content-Type` and security headers.
- Headers are global for all deploy contexts unless you swap the `_headers` file in at build time.
- Some header names are ignored, including `Content-Length`, `Location` (use redirects), `Server`, and `Set-Cookie` for static files ("may be overridden").
- A path can use `*` wildcards and `:placeholders`, but not both in the same segment.
- For a multi-value header in `netlify.toml`, use a multiline `'''` string. Netlify collapses it into one comma-joined header.

```toml
[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; img-src 'self' https://www.themealdb.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "camera=(), microphone=(), geolocation=()"
[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
```

## Rate limiting (all plans: rules in code)
- "Customers in all plans can programmatically apply limits to specific functions, edge functions, or redirects, by adding rules in code."
- The function must also define `path` in `config`.
- **Rate limits for functions "cannot be defined in the `netlify.toml` configuration file"**; they go in `config.rateLimit`.
- Fields:
  - `windowLimit`: number of requests allowed.
  - `windowSize`: window length in seconds, at most 180.
  - `aggregateBy`: `["ip", "domain"]` counts per visitor. `["domain"]` shares one limit across all visitors, but the comparison table lists "Per domain" aggregation for Enterprise with High-Performance Edge only. **Unverified** whether a code rule with `["domain"]` is enforced on the Free plan, so use `["ip", "domain"]`.
  - `action`: the default blocks with `429`; `"rewrite"` with `to: "/page.html"` sends the request to a page instead.
- On non-Enterprise plans, "per domain and IP address" aggregation is the documented option. It "does not enforce an absolute limit across _all_ visitors", so the 10-approvals-a-day cap still needs the Blobs counter.
- Typo risk: "In some error cases (for example, due to a syntax error ...) Netlify may not detect at all that you've attempted to define a rule", so test the rule.

```js
export const config = {
  path: "/api/login", method: ["POST"],
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
```
