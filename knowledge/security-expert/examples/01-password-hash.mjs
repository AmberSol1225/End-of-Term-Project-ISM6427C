// scrypt with OWASP's parameters (N=2^17, r=8, p=1), stored with its parameters,
// compared in constant time. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
import assert from "node:assert/strict";
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const scryptAsync = promisify(scrypt);

const LOG_N = 17, R = 8, P = 1, KEYLEN = 32;
const maxmem = 256 * 1024 * 1024; // 128 * N * r = 128 MiB needed; Node's default cap is 32 MiB

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize("NFKC"), salt, KEYLEN, { N: 2 ** LOG_N, r: R, p: P, maxmem });
  return `scrypt$${LOG_N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password, stored) {
  const [alg, logN, r, p, saltB64, keyB64] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scryptAsync(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length,
    { N: 2 ** Number(logN), r: Number(r), p: Number(p), maxmem });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// One-off: print a value for Netlify's CONSOLE_PASSWORD_HASH without putting the
// password in shell history:  printf '%s' 'the password' | node 01-password-hash.mjs --make
if (process.argv[2] === "--make") {
  let pw = ""; for await (const c of process.stdin) pw += c;
  console.log(await hashPassword(pw.replace(/\r?\n$/, "")));
  process.exit(0);
}

const t0 = performance.now();
const stored = await hashPassword("correct horse battery staple");
const ms = Math.round(performance.now() - t0);
console.log("stored format:", stored.replace(/\$[^$]+\$[^$]+$/, "$<salt>$<hash>"), `(${ms} ms)`);
assert.ok(ms < 1000, "OWASP: a hash should take less than one second");
assert.equal(await verifyPassword("correct horse battery staple", stored), true);
assert.equal(await verifyPassword("Correct horse battery staple", stored), false);
assert.notEqual(stored, await hashPassword("correct horse battery staple"));   // unique salt each time
console.log("right password: true, wrong password: false, salts differ: true");
console.log("OK 01-password-hash");
