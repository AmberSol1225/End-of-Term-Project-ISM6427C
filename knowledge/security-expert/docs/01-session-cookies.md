# Session management for the Console login

Source (read 2026-12-14): OWASP Session Management Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html

- **Entropy:** "Session identifiers must have at least `64 bits` of entropy." When the token itself is the secret, "Generate the token ... using a CSPRNG with at least 128 bits of entropy; prefer 160 bits or more." We use 256 bits (`crypto.randomBytes(32)`).
- **Stored tokens:** "anyone who can read [the session store] can reuse unexpired tokens ... If read-only disclosure of the store is in your threat model, store a one-way" hash of the token. We key the Blob by `sha256(token)`, never the raw token.
- **Secure:** the `Secure` attribute "must be used to ensure the session ID is only exchanged through an encrypted channel".
- **HttpOnly:** "mandatory to prevent session ID stealing through XSS attacks."
- **SameSite:** `Strict` "excludes cross-site requests". Treat it "as defense in depth against CSRF", not the only defence.
- **`__Host-` prefix:** "must be set with `Secure`, must not have a `Domain` attribute, and must use `Path=/` ... **Recommended for session IDs.**"
- **Lifetimes:** idle + absolute timeouts; renew the ID after login. Ours: 8 h absolute, 1 h idle, new token on every login, logout deletes the Blob.

Our cookie:
```
Set-Cookie: __Host-console=<base64url 32 random bytes>; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800
```
