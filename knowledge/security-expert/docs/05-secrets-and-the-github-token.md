# Secrets handling and the fine-grained GitHub token

Sources (read 2026-12-14):
- OWASP Secrets Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- GitHub, Managing your personal access tokens: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- GitHub REST contents: https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28

## OWASP points we follow
- "Enforce the principle of least privilege ... scoped strictly to the specific secrets and operations required."
- Rotate: "Regularly rotate machine credentials and API keys ... to limit the validity window of compromised secrets."
- Audit secret creation, rotation and revocation; never log the value.
- Never hard-code secrets into build definitions (OWASP warns that secrets in container `ENV`/`ARG` "can easily leak"). The same applies to anything Netlify bundles into `public/`.
- Use secret detection (e.g. Yelp detect-secrets) on commits; our CI and the proposal guardrail scan for key patterns.

## GitHub token facts (decision D4)
- Fine-grained tokens: "limited to access resources owned by a single user or organization", "further limited to only access specific repositories", with "specific, fine-grained permissions".
- Choose "the minimal repository access" and "the minimal permissions necessary". Ours: only this repo, **Contents: read and write**, nothing else; an **expiration** date.
- "Treat your access tokens like passwords." "Tokens always include read-only access to all public repositories on GitHub."
- Without the Workflows permission, the token cannot change `.github/workflows` (the contents endpoint needs Workflows write for that). This is a second lock behind our hard-deny list.
- Classic tokens are broader ("will grant access to all repositories within the organizations that you have access to"); never use one here.

## Leak response
1. Revoke the token on GitHub / rotate the Anthropic key. 2. Update the Netlify env var and redeploy. 3. Check recent commits and the Anthropic usage page. 4. Write it up in `docs/`.
