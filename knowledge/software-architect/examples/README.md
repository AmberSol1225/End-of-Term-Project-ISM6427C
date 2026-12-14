# software-architect examples

Node 22, no dependencies, offline.

```bash
cd knowledge/software-architect/examples
node 01-contract-drift-check.mjs      # scans knowledge/ by default; pass dirs to scan others (e.g. public netlify)
node 02-adr-lint.mjs                  # lints ./adr; pass docs/adr once that folder exists
```

| File | Shows |
|---|---|
| `api-contract.json` | The `/api/*` contract from the architecture skill as data: path, method, auth, status (`accepted` or `proposed` with its ADR number) and response shape. |
| `adr/0005-ingredient-recipes-endpoint.md` | A good ADR in Nygard's format (Context, Decision "We will…", Status, Consequences with costs as well as benefits). Status **proposed**: it is an example and is not yet in `docs/adr/`. |
| `01-contract-drift-check.mjs` | Finds every `/api/...` string in code and matches it against the contract. It ignores TheMealDB's own `/api/json/...`. Unknown paths fail the run. |
| `02-adr-lint.mjs` | Checks the file name, the numbered title, the four sections, the status vocabulary, that a "superseded by" target exists, the "We will" voice, that Consequences lists more than one effect, the length, and that there are no secrets. |

## Verified output (2026-12-14)
```
self-test: old drift (/api/recipe/:id, /api/chat) flagged; fixed forms pass
ok  /api/agents/:slug/chat: 5 use(s)
ok  /api/meal/:id: 5 use(s)
ok  /api/proposals/:id/approve: 1 use(s)
ok  /api/recipes (proposed, ADR 0005): 8 use(s)
OK 01-contract-drift-check

caught: missing "## Consequences"
caught: status "maybe later" must start with proposed, accepted, deprecated or "superseded by NNNN"
caught: superseded by 0042, but no ADR 0042 exists
caught: Decision should be stated in active voice: "We will …"
caught: heading number 0005 does not match file number 0007
caught: file name must be NNNN-kebab-title.md
caught: 1263 words; keep an ADR to one or two pages (≤ 900)
ok   0005-ingredient-recipes-endpoint.md
OK 02-adr-lint
```

## What the drift check found in our own knowledge examples
The first run found three examples that had drifted from the contract. All were fixed, and the run above is after the fixes:
- netlify-engineer used `/api/recipe/:id`. The contract says `/api/meal/:id`, so it was renamed.
- frontend-engineer used `/api/chat`. The contract says `/api/agents/:slug/chat`. `streamChat` now takes `agent` and checks the slug before any fetch.
- qa-engineer used `/api/recipes?i=`, which was in no contract. ADR 0005 proposes it with the summary shape `{meals:[{id,name,image}]}`, and the QA page and tests now use that shape (still 14/14 passing).

## Unverified / open
- ADR 0005 is **proposed** only. Accepting it means copying it to `docs/adr/` and updating the architecture skill's table. The lead or the architect decides.
- RFC 9457 problem details were considered and not adopted (see `docs/03`).
