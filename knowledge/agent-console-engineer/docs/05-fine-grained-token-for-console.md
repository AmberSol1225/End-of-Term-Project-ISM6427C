# The Console's fine-grained personal access token (decision D4)

Source (read 2026-12-14): https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens. Permissions per endpoint from the REST pages in `04-github-contents-and-git-data-api.md`.

- Fine-grained tokens are "limited to access resources owned by a single user or organization", can be limited "to only access specific repositories", and get "specific, fine-grained permissions".
- Create: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token. Pick an **Expiration**; Resource owner = the repo owner; **Only select repositories** = this repo; Permissions: **Contents: Read and write** (GitHub also adds Metadata: read; not stated on this page, so unverified). Nothing else.
- "Tokens always include read-only access to all public repositories on GitHub."
- "Treat your access tokens like passwords." Store only in Netlify env var `GITHUB_TOKEN`; never log it.
- Limit of 50 fine-grained tokens per user; GitHub suggests a GitHub App for long-lived integrations. We accept a PAT for this class project (D4) and rotate it before expiry.
- Endpoint permissions we rely on: get content/commit/tree/ref = Contents read; create tree/commit, update ref, PUT contents = Contents write.
