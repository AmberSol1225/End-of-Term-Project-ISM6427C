"""Example 2: check a netlify.toml against the documented rules and our project rules.
Run: python3 -I 02-netlify-toml-check.py netlify.toml.example
Docs: knowledge/netlify-engineer/docs/02-environment-variables.md, 04-headers-and-rate-limits.md
"""
import sys, tomllib

SECRET_NAMES = {"ANTHROPIC_API_KEY", "GITHUB_TOKEN", "CONSOLE_PASSWORD_HASH", "SESSION_SECRET", "INTERNAL_SECRET", "MEALDB_API_KEY"}

def check(cfg: dict) -> list[str]:
    p = []
    build = cfg.get("build", {})
    publish, functions = build.get("publish", ""), build.get("functions", "netlify/functions")
    if not publish:
        p.append("build.publish is missing")
    elif functions.rstrip("/").startswith(publish.rstrip("/") + "/"):
        p.append("functions dir is inside publish dir: source would be deployed (functions configuration docs)")
    # Secrets: toml env vars never reach functions and override UI values for builds.
    envs = [build.get("environment", {})] + [c.get("environment", {}) for c in cfg.get("context", {}).values()]
    for env in envs:
        for k in env:
            if k in SECRET_NAMES:
                p.append(f"secret name {k} set in netlify.toml: set it in the Netlify UI instead")
    # Rate limits for functions cannot live in netlify.toml.
    for name, fcfg in cfg.get("functions", {}).items():
        if isinstance(fcfg, dict) and ("rate_limit" in fcfg or "rateLimit" in fcfg):
            p.append(f"functions.{name} has a rate limit: function limits go in config.rateLimit, not netlify.toml")
    headers = {h.get("for"): {k.lower(): v for k, v in h.get("values", {}).items()} for h in cfg.get("headers", [])}
    root = headers.get("/*", {})
    csp = root.get("content-security-policy", "")
    if not csp:
        p.append("no Content-Security-Policy for /*")
    else:
        if "unsafe-inline" in csp or "unsafe-eval" in csp: p.append("CSP allows unsafe-inline/unsafe-eval")
        if "frame-ancestors 'none'" not in csp: p.append("CSP lacks frame-ancestors 'none'")
        if "connect-src 'self'" not in csp: p.append("CSP connect-src must be 'self' (browser talks only to /api/*)")
    if root.get("x-content-type-options") != "nosniff": p.append("X-Content-Type-Options nosniff missing")
    if headers.get("/sw.js", {}).get("cache-control") != "no-cache": p.append("/sw.js must be Cache-Control: no-cache so updates are found")
    return p

if __name__ == "__main__":
    with open(sys.argv[1], "rb") as f:
        good = tomllib.load(f)
    assert check(good) == [], check(good)
    print("example netlify.toml: no problems")
    bad = tomllib.loads('''
[build]
  publish = "public"
  functions = "public/fn"
  [build.environment]
    GITHUB_TOKEN = "placeholder"
[functions.chat]
  rate_limit = 5
[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self' 'unsafe-inline'"
''')
    got = check(bad)
    for want in ["inside publish", "GITHUB_TOKEN", "functions.chat", "unsafe-inline", "frame-ancestors", "connect-src", "nosniff", "/sw.js"]:
        assert any(want in g for g in got), (want, got)
    print(f"bad netlify.toml: {len(got)} problems found as expected")
    print("OK 02-netlify-toml-check")
