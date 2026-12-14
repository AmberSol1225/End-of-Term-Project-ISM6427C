---
name: github-commit-pipeline
description: How an approved Agent Console proposal becomes one commit on main via the GitHub REST API with a fine-grained personal access token, including conflict checks and failure handling. Use when building, reviewing or testing the approve function or anything that reads from or writes to GitHub.
---

# GitHub commit pipeline

Decisions: **D2 commit straight to `main`**, **D4 fine-grained personal access token** (`docs/README.md`). Background: `docs/04-agent-console-and-security.md` §4.6–4.7. Docs read 2026-12-14: https://docs.github.com/en/rest/repos/contents

## Token (D4)
- Fine-grained PAT; Repository access: **only `AmberSol1225/End-of-Term-Project-ISM6427C`**; permissions: **Contents: Read and write** (Metadata: read is automatic). **No Workflows permission.** Set an expiry (90 days recommended; orgs cap at 366).
- Env var `GITHUB_TOKEN`, used only in `netlify/functions/*` with `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`. Never log headers.

## Reads (tools for agents)
- `GET /repos/{o}/{r}/git/trees/main?recursive=1`: file list (filter to the allow-list).
- `GET /repos/{o}/{r}/contents/{path}?ref=main`: content (Base64) + blob `sha`. Files over 1 MB need the raw media type; reject them for proposals anyway.

## Approve → commit (in this order)
1. Proposal `pending` → `approving` via Blobs `onlyIfMatch` (double-click safe). Check `counters/approvals:{day}` < `MAX_APPROVALS_PER_DAY` (Free plan, D3).
2. Re-run `proposal-guardrails` on every file (never trust the stored check).
3. Conflict check: the current blob `sha` of each path on `main` == the proposal's `baseSha` (or the file is still absent for new files). Otherwise mark it `stale`.
4. **Single atomic commit (Git Data API):**
   1. `GET /repos/{o}/{r}/git/ref/heads/main` → `headSha`
   2. `GET /repos/{o}/{r}/git/commits/{headSha}` → `baseTree`
   3. `POST /repos/{o}/{r}/git/blobs` `{content, encoding:"utf-8"}` per file
   4. `POST /repos/{o}/{r}/git/trees` `{base_tree: baseTree, tree:[{path, mode:"100644", type:"blob", sha}]}`
   5. `POST /repos/{o}/{r}/git/commits` `{message, tree, parents:[headSha]}`
   6. `PATCH /repos/{o}/{r}/git/refs/heads/main` `{sha: newCommit, force: false}`: fails if `main` moved, so reload and redo the conflict check.
   Commit message: `agent(<name>): <summary>` + blank line + `Approved-in: Agent Console, proposal <id>`.
5. Save `commitSha`, set `committed`, increment approvals, return the commit URL. Netlify builds `main` automatically.
6. On any failure: back to `pending` with the error. The branch ref only moves in step 4.6, so nothing is half-committed.

## Contents API alternative (single-file only)
`PUT /repos/{o}/{r}/contents/{path}` `{message, content: base64, sha (required when updating), branch:"main"}` → 200/201; 409 conflict; 422 validation. Calls must be **serial**: GitHub warns that parallel create/delete calls conflict.

(The Git Data endpoints in step 4 were not re-fetched in the research pass. Confirm field names at https://docs.github.com/en/rest/git when implementing.)
