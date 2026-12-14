# Storing the Console password hash

Source (read 2026-12-14): OWASP Password Storage Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

- "Passwords should never be stored in plain text." Use a slow, salted algorithm; "Fast hashing algorithms such as SHA‑256 are not suitable."
- Preference: Argon2id (19 MiB, t=2, p=1 minimum) → **scrypt if Argon2id is not available**: "minimum CPU/memory cost parameter of (2^17), a minimum block size of 8 (1024 bytes), and a parallelization parameter of 1" → bcrypt only for legacy → PBKDF2-HMAC-SHA256 600,000 iterations if FIPS is needed.
- Equivalent scrypt settings: N=2^17 r=8 p=1 (128 MiB), N=2^16 r=8 p=2, N=2^15 r=8 p=3, N=2^14 r=8 p=5, N=2^13 r=8 p=10.
- "As a general rule, calculating a hash should take less than one second."
- Store algorithm and parameters with the hash (the cheat sheet points to the PHC string format) so they can be upgraded.
- A pepper is optional defence in depth and must be stored apart from the hash.

## Our choice
Node's built-in `crypto.scrypt` (no Argon2id without a dependency) with **N=2^17, r=8, p=1**, a 16-byte random salt, 32-byte key, stored in `CONSOLE_PASSWORD_HASH` as `scrypt$17$8$1$<salt b64>$<hash b64>`. 128 MiB fits easily in a 1024 MB Netlify Function. Compare with `crypto.timingSafeEqual`. Login is also rate limited and locked out after repeated failures. See `../examples/01-password-hash.mjs`.
