# 0012. Relative imports in netlify/ use explicit .ts extensions

## Status
proposed (software-architect, 2026-12-14). Recommendation only; no code was changed. The builders apply it in a reviewed Claude Code session (`netlify/**` is hard-denied to the Agent Console).

## Context
Files in `netlify/functions/` and `netlify/lib/` mix two import styles for our own modules. On 2026-12-14, `meal`, `search`, `restaurants`, `today` and the libs `claude`, `limits`, `mealdb`, `pathPolicy` and `picks` import `"./x.ts"`, while the console functions and `auth.ts` import `"../lib/x"` with no extension. The same module is therefore imported both ways (for example `auth.ts` is imported as `"./auth.ts"` from `limits.ts` and as `"../lib/auth"` from `me.mts`). The tools that read these files treat the two styles differently:
- Netlify bundles functions with esbuild (`netlify.toml`, `node_bundler = "esbuild"`), and our e2e host bundles them the same way (`tests/e2e/host.mjs`). Both styles build today.
- Vitest resolves both styles.
- Plain Node runs TypeScript by stripping types. We checked this on 2026-12-14 with Node 22.23.5: `import { x } from "./lib.ts"` runs, and `import { x } from "./lib"` fails with `ERR_MODULE_NOT_FOUND`. Node's ES module resolver does not add extensions. We did not re-read the Node documentation this session, so the version in which type stripping became the default is unverified.
- `tsc` accepts `.ts` specifiers only with `allowImportingTsExtensions` and `noEmit` (TypeScript 5.x; checked against the installed 5.9.3 package, docs not re-read).

## Decision
We will write every relative import of our own TypeScript in `netlify/**` and `tests/**` with its real extension (`"../lib/auth.ts"`, `"./blobs.ts"`). Package imports stay bare (`"jose"`, `"@netlify/blobs"`). We choose `.ts` over extensionless because it is the only style that works in all four places: Netlify's bundler, Vitest, plain Node (knowledge examples and one-off scripts can import a lib file without a build) and the editor. We emit no JavaScript from `tsc` (Netlify bundles the sources), so the `noEmit` requirement costs nothing. If a type check is added (ADR 0013), its `tsconfig.json` sets `"allowImportingTsExtensions": true, "noEmit": true, "module": "nodenext"`.

## Consequences
One style is easy to review and to grep, and a lib file can be run or imported directly by Node during debugging. About forty import lines in the console functions and `auth.ts` change; the change is mechanical and has no runtime effect, because esbuild already resolves both. It should land when no one else is editing those files (in Wave C, Vera is working on auth and the console), in one commit, with the unit and e2e suites green before and after. A future switch to emitting `.js` with `tsc` would need TypeScript's `rewriteRelativeImportExtensions` option (unverified for our setup) or a rewrite back. Browser code in `public/js/**` is unaffected: it is plain JavaScript and already imports `"./x.js"`.
