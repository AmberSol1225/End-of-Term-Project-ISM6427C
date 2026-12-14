# 0004. GitHub access through a fine-grained personal access token

## Status
accepted (project lead, 2026-12-14; decision D4 in `docs/README.md`)

## Context
The approve function must read files and write one commit to `main` in this repository (ADR 0002). The options were a classic token, a fine-grained personal access token or a GitHub App. A classic token can reach every repository the owner can. A GitHub App gives the narrowest, short-lived credentials but adds an app registration, a private key and token exchange code. Fine-grained tokens can be limited to one repository, specific permissions and an expiry date (`docs/04-agent-console-and-security.md` §4.7).

## Decision
We will use a fine-grained personal access token with repository access limited to this repository, the permission *Contents: Read and write* only (Metadata: read is added automatically), no Workflows permission, and an expiry date (90 days recommended). It will be stored only in the Netlify environment variable `GITHUB_TOKEN`, read only inside functions, and never logged.

## Consequences
Setup is quick and the token cannot touch other repositories. Leaving out Workflows means GitHub itself refuses changes to `.github/workflows`, a second lock behind our hard-deny list. The token is tied to a person's account, so commits are attributed to that person and the token stops working if their access changes. It expires, so someone must rotate it and redeploy before the expiry date, or approvals fail closed. Within this repository it can still write any path, so the path allow-list in code remains the main control. A GitHub App would be the upgrade path and needs the project lead.
