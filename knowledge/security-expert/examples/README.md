# Worked examples: Console security controls

Node 22, no dependencies, all offline.

```bash
node knowledge/security-expert/examples/01-password-hash.mjs
node knowledge/security-expert/examples/02-session-and-csrf.mjs
node knowledge/security-expert/examples/03-path-policy-and-secret-scan.mjs
```

| File | Shows what good looks like | Source |
|---|---|---|
| `01-password-hash.mjs` | scrypt N=2^17, r=8, p=1 with a random salt, parameters stored with the hash, `timingSafeEqual`, under one second. `--make` reads the password from stdin to print the `CONSOLE_PASSWORD_HASH` value without leaving it in shell history. | OWASP Password Storage |
| `02-session-and-csrf.mjs` | 256-bit random token, only its SHA-256 stored, `__Host-` cookie with `Secure; HttpOnly; SameSite=Strict; Path=/` and no `Domain`, idle + absolute timeouts, `Sec-Fetch-Site` check with the mandatory `Origin` fallback, JSON-only bodies. Seven pass/fail cases. | OWASP Session Management, OWASP CSRF |
| `03-path-policy-and-secret-scan.mjs` | Path normalisation (URL-decoding, `..`, absolute and drive paths, control/bidi/zero-width and Unicode tag characters), hard-deny before allow-list, file count and size caps, key-pattern scan. 17 attack paths blocked. | OWASP LLM Prompt Injection (server-side enforcement, tool parameter validation) |

Verified output (2026-12-14):
```
stored format: scrypt$17$8$1$<salt>$<hash> (~280 ms)
right password: true, wrong password: false, salts differ: true
OK 01-password-hash
pass  valid same-origin -> 200 ... pass  text/plain body -> 403 (json required)
OK 02-session-and-csrf
blocked "../netlify.toml" -> invalid path ... blocked "src/app.js" -> not on allow-list
OK 03-path-policy-and-secret-scan
```
Note: `knowledge/` is on the hard-deny list in example 3. These folders steer the agents, so like `.claude/` they must not be editable from the Console.
