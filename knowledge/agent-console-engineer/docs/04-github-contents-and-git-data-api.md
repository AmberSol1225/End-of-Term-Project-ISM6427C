# GitHub REST: file contents, trees, commits, refs

Sources (read 2026-12-14):
- Repository contents: https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28
- Git trees: https://docs.github.com/en/rest/git/trees?apiVersion=2022-11-28
- Git commits: https://docs.github.com/en/rest/git/commits?apiVersion=2022-11-28
- Git references: https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28

Headers: `Accept: application/vnd.github+json`, `Authorization: Bearer $GITHUB_TOKEN`, `X-GitHub-Api-Version`. The pages are versioned `2022-11-28`, while their curl samples now send `2026-03-10`; pin one value in code and test it (which one we use: unverified until the first real call).

## Contents API (read one file, or simple single-file writes)
- `GET /repos/{owner}/{repo}/contents/{path}?ref=main` → `content` (base64), `sha`. Files ≤1 MB fully supported; 1–100 MB only with `raw`/`object` media types; >100 MB unsupported. Needs Contents **read**.
- `PUT /repos/{owner}/{repo}/contents/{path}` body `message`, `content` (base64), `sha` (**required when updating**), `branch`. Status 200/201/404/409/422. Needs Contents **write**; files under `.github/workflows` also need Workflows permission (our token has none, on purpose).
- "If you use this endpoint and the "Delete a file" endpoint in parallel, the concurrent requests will conflict ... You must use these endpoints serially instead."

## Git Data API (one atomic commit for several files) — what Approve uses
1. `GET /git/ref/heads/main` → current commit SHA (the ref must be written `heads/<branch>`).
2. `GET /git/commits/{sha}` → its `tree.sha`.
3. `POST /git/trees` with `base_tree` = that tree and entries `{path, mode: "100644", type: "blob", content}` (or `sha: null` to delete). Without `base_tree`, every file not listed "will be listed as deleted by the new commit". Use either `sha` or `content`, never both.
4. `POST /git/commits` with `message`, `tree`, `parents: [currentSha]` → 201 with new `sha`.
5. `PATCH /git/refs/heads/main` with `sha` and `force: false`: "Leaving this out or setting it to `false` will make sure you're not overwriting work." A non-fast-forward update is rejected (the page lists 409 and 422 for this endpoint) → mark the proposal **stale**.
All of these need only Contents read/write on a fine-grained token.
