// Must-pass tests for the proposal secret scan (security-expert).
// Sources: proposal-guardrails skill (content rules), docs/security-supabase-auth.md §6 D-b and S20.
// Every "secret" below is FAKE: built at runtime from pieces so the repo itself never contains a
// string that matches the scan (CI greps the repo for these prefixes).
import { describe, expect, it } from "vitest";
import { scanForSecrets } from "../../netlify/lib/secretScan.ts";

const join = (...parts: string[]) => parts.join("");
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (payload: Record<string, unknown>) =>
  `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}.${"x".repeat(43)}`;

const patterns = (text: string) => scanForSecrets(text).map((f) => f.pattern);

describe("scanForSecrets: known key formats are found", () => {
  const cases: Array<[string, string, string]> = [
    ["Anthropic key", join("sk-", "ant-", "api03-", "Ab3dEf6hIj9kLmNoPqRsTuVwXyZ0123456789"), "anthropic_key"],
    ["GitHub fine-grained PAT", join("github", "_pat_", "11ABCDEFG0123456789_abcdefghijKLMNOP"), "github_pat"],
    ["GitHub classic token", join("gh", "p_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2"), "github_token"],
    ["GitHub OAuth token", join("gh", "o_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2"), "github_token"],
    ["GitHub server token", join("gh", "s_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2"), "github_token"],
    ["Supabase secret key", join("sb_", "secret_", "AbCdEf0123456789xyzXYZ_abc"), "supabase_secret_key"],
    ["PEM RSA private key", join("-----BEGIN ", "RSA PRIVATE KEY-----\nMIIE...\n"), "private_key"],
    ["PEM PKCS#8 private key", join("-----BEGIN ", "PRIVATE KEY-----"), "private_key"],
    ["OpenSSH private key", join("-----BEGIN ", "OPENSSH PRIVATE KEY-----"), "private_key"],
    ["PGP private key block", join("-----BEGIN ", "PGP PRIVATE KEY BLOCK-----"), "private_key"],
    ["AWS access key id", join("AKIA", "IOSFODNN7EXAMPLE"), "aws_access_key_id"],
    ["Slack bot token", join("xox", "b-", "1234567890-abcdefghij"), "slack_token"],
    ["Stripe live key", join("sk_", "live_", "4eC39HqLyjWDarjtT1zdp7dc"), "stripe_live_key"],
    ["Google API key", join("AIza", "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"), "google_api_key"],
  ];
  for (const [label, secret, pattern] of cases) {
    it(`finds a ${label}`, () => {
      const text = `const config = {\n  value: "${secret}",\n};\n`;
      const found = scanForSecrets(text);
      expect(found.map((f) => f.pattern)).toContain(pattern);
      expect(found[0].index).toBe(text.indexOf(secret.slice(0, 5)));
    });
  }
});

describe("scanForSecrets: JWTs (D-b)", () => {
  it("names a legacy Supabase service_role key as supabase_service_role_jwt", () => {
    const token = fakeJwt({ iss: "supabase", ref: "abcdefghijklmnop", role: "service_role", iat: 1, exp: 2 });
    expect(patterns(`SERVICE = "${token}"`)).toEqual(["supabase_service_role_jwt"]);
  });
  it("flags any other JWT-shaped string (anon key, a pasted user access token)", () => {
    expect(patterns(fakeJwt({ role: "anon", ref: "abcdefghijklmnop" }))).toEqual(["jwt"]);
    expect(patterns(fakeJwt({ sub: "00000000-0000-4000-8000-000000000000", role: "authenticated" }))).toEqual(["jwt"]);
  });
  it("flags a JWT-shaped eyJ....eyJ... string even when the payload is not valid JSON", () => {
    expect(patterns(join("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJ", "garbage-not-json-at-all"))).toEqual(["jwt"]);
  });
});

describe("scanForSecrets: high-entropy values", () => {
  const random40 = join("q8ZpL2vX9rT4", "mN7bK1cF6hJ3", "sD0gW5yE8uA2iO4n"); // assembled: keeps the repo scan clean
  it("flags a high-entropy value assigned to a key/token/secret name", () => {
    expect(patterns(`apiKey = "${random40}"`)).toEqual(["high_entropy_assignment"]);
    expect(patterns(`"client_secret": "${random40}"`)).toEqual(["high_entropy_assignment"]);
    expect(patterns(`AUTH_TOKEN=${random40}`)).toEqual(["high_entropy_assignment"]);
  });
  it("flags a 64-char hex secret assigned to a secret name (e.g. an HMAC key)", () => {
    const hex = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    expect(patterns(`INTERNAL_SECRET=${hex}`)).toEqual(["high_entropy_assignment"]);
  });
  it("flags a long random token with no keyword nearby", () => {
    expect(patterns(`see ${random40}Zz9 for details`)).toEqual(["high_entropy_token"]);
  });
  it("still flags a random token inside a URL path (e.g. a webhook URL)", () => {
    expect(patterns(`https://hooks.example.com/services/T0000/B0000/${random40}`)).toEqual(["high_entropy_token"]);
  });
  it("reports a specific key once, not again as a generic high-entropy hit", () => {
    const key = join("sk-", "ant-", "api03-", "Ab3dEf6hIj9kLmNoPqRsTuVwXyZ0123456789");
    expect(patterns(`apiKey = "${key}"`)).toEqual(["anthropic_key"]);
  });
});

describe("scanForSecrets: never echoes the secret", () => {
  it("returns only pattern names and indexes", () => {
    const key = join("sb_", "secret_", "AbCdEf0123456789xyzXYZ_abc");
    const found = scanForSecrets(`k=${key}`);
    expect(Object.keys(found[0]).sort()).toEqual(["index", "pattern"]);
    expect(JSON.stringify(found)).not.toContain("AbCdEf0123456789");
  });
});

describe("scanForSecrets: no false positives on normal project content", () => {
  const clean: Array<[string, string]> = [
    ["empty", ""],
    ["the publishable key (public by design, D5)", `publishableKey: "${join("sb_", "publishable_", "AbCdEf0123456789xyzXYZ_abcdEF12")}"`],
    ["env var names, not values", "const apiKey = process.env.ANTHROPIC_API_KEY;\nconst key = process.env.SUPABASE_PUBLISHABLE_KEY;"],
    ["docs that mention key prefixes", "Never commit `sk-ant-`, `sb_secret_…`, `github_pat_` or `ghp_` values. JWTs start with `eyJ`."],
    ["a git commit SHA", "Fixed in commit 9fceb02d0ae598e95dc970b74767f19372d61af8 (sha)."],
    ["a UUID", 'const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";'],
    ["an SRI hash", '<link rel="stylesheet" integrity="sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC" href="/a.css">'],
    ["a base64 data URI image", `<img alt="" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==">`],
    ["a long camelCase identifier", "export function normaliseIngredientMeasurePairsFromTheMealDbResponse() {}"],
    ["a TheMealDB image URL", '"strMealThumb": "https://www.themealdb.com/images/media/meals/1529444830.jpg"'],
    ["restaurant JSON", '{"slug":"versailles-miami","name":"Versailles","dishes":[{"name":"Ropa vieja","idMeal":"52937"}]}'],
    ["a CSS custom property", ":root { --glass-background-blur-radius-large-2x: 24px; }"],
    ["a password field in HTML", '<input type="password" autocomplete="current-password" id="password">'],
    ["a token variable with a short value", 'const token = "abc123";'],
    // Regressions found by scanning the real repo (2026-12-14):
    ["a GitHub repo slug", "`GITHUB_REPO` = `ExampleOwner1225/End-of-Term-Project-ISM6427C`"],
    ["a link to a GitHub repo", '<a href="https://github.com/ExampleOwner1225/End-of-Term-Project-ISM6427C">Project</a>'],
    ["a forum URL slug", "https://www.reddit.com/r/PWA/comments/1jy8re9/pwabuilder_vs_capacitor_push_notification_support/"],
  ];
  for (const [label, text] of clean) {
    it(`does not flag ${label}`, () => {
      expect(scanForSecrets(text)).toEqual([]);
    });
  }
});

describe("scanForSecrets: robustness", () => {
  it("handles a 100 KB input quickly", () => {
    const big = "lorem ipsum dolor sit amet, ".repeat(3700);
    const t0 = performance.now();
    expect(scanForSecrets(big)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(500);
  });
  it("stays fast on hostile 100 KB inputs (no quadratic backtracking)", () => {
    const hostile = ["eyJ".repeat(34000), "eyJaaaaaaaaaaaa.".repeat(6000), "aB3".repeat(34000), "key=".repeat(25000), `${"github_pat_".repeat(9000)}`];
    for (const text of hostile) {
      const t0 = performance.now();
      scanForSecrets(text);
      expect(performance.now() - t0).toBeLessThan(500);
    }
  });
  it("still finds a JWT after a quote, space, = or Bearer", () => {
    const jwt = join("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0", ".sig");
    for (const text of [`"${jwt}"`, `Authorization: Bearer ${jwt}`, `token=${jwt}`, jwt]) expect(patterns(text)).toEqual(["jwt"]);
  });
  it("is stable across repeated calls (no shared regex state)", () => {
    const key = join("gh", "p_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2");
    expect(patterns(key)).toEqual(["github_token"]);
    expect(patterns(key)).toEqual(["github_token"]);
  });
  it("returns [] for non-string input instead of throwing", () => {
    expect(scanForSecrets(undefined as unknown as string)).toEqual([]);
  });
});
