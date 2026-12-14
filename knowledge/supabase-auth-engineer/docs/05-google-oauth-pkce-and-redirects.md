# Continue with Google: OAuth, PKCE and the redirect allow-list

Sources (read 2026-12-14; supabase.com is blocked, so read from the docs source on GitHub, repo `supabase/supabase`, branch `master`):
- https://supabase.com/docs/guides/auth/social-login/auth-google (the page lives at `/guides/auth/social-sign-in/auth-google`) , `apps/docs/content/guides/auth/social-sign-in/auth-google.mdx`
- https://supabase.com/docs/guides/auth/redirect-urls , `apps/docs/content/guides/auth/redirect-urls.mdx`
- https://supabase.com/docs/guides/auth/sessions/pkce-flow , `apps/docs/content/guides/auth/sessions/pkce-flow.mdx`
- https://supabase.com/docs/guides/auth/sessions/implicit-flow , `apps/docs/content/guides/auth/sessions/implicit-flow.mdx`
- the OAuth PKCE partial `apps/docs/content/_partials/oauth_pkce_flow.mdx`
- supabase-js source comments, `supabase/supabase-js` `master:packages/core/auth-js/src/GoTrueClient.ts` (`signInWithOAuth`, `exchangeCodeForSession`, default options)
- **Google's own pages** (https://developers.google.com/identity/protocols/oauth2 and the Google Auth Platform console help) were **not fetched** (blocked). Everything about Google's console below comes from the Supabase page, and is **unverified against Google**.

## Google Cloud side (from the Supabase page)
1. A Google Cloud project; in the **Google Auth Platform** console set the **Audience**, **Data Access (Scopes)**, **Branding**/**Verification**.
2. Scopes needed by Supabase Auth: `openid` ("add manually"), `.../auth/userinfo.email` and `.../auth/userinfo.profile` (added by default). "If you add more scopes, especially those on the sensitive or restricted list your application might be subject to verification which may take a long time." We add no others.
3. **Clients** > create an OAuth client ID of type **Web application**:
   - **Authorized JavaScript origins**: the app URL, scheme and host only ("If your app is hosted on `https://example.com/app` add `https://example.com`"); `http://localhost:<port>` while developing, removed for production.
   - **Authorized redirect URIs**: "your Supabase project's callback URL", shown on the Google provider page of the Supabase Dashboard. The local example is `http://127.0.0.1:54321/auth/v1/callback`; the hosted pattern is `https://<project-ref>.supabase.co/auth/v1/callback` (the lead's wording; the page itself says to copy it from the Dashboard, so copy it from there). Not the app's URL.
4. Save the **Client ID and Client Secret** into the Google provider page in the **Supabase Dashboard**. The Google client secret is stored in Supabase, **not in Netlify, the repo or the browser**. (The Google client secret is a secret, but ours never leaves the Supabase Dashboard.)

## App side
```js
const supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { flowType: 'pkce' } })
await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } })
```
- `signInWithOAuth` "does not redirect the user immediately"; it returns a provider URL, and in the browser supabase-js navigates to it. The user returns to `redirectTo` (default: Site URL).
- Provider tokens (Google's own access token) are only needed to call Google APIs. We do not call Google APIs, so we request no extra scopes, do not pass `access_type: 'offline'`, and never store `provider_token`.
- The page also offers Google One Tap and `signInWithIdToken`; we do not use them (they need Google's script, which our CSP forbids; ADR 0009).

## PKCE vs implicit
- **Default flow of supabase-js is implicit.** Passwords page: "The implicit flow is the default in JavaScript and Dart"; auth-js source `DEFAULT_OPTIONS.flowType: 'implicit'`. Implicit returns tokens in the URL fragment (`#access_token=...&refresh_token=...`), which is detected and saved to localStorage.
- **PKCE**: set `auth: { flowType: 'pkce' }`. The user returns with `?code=...`; "the code has a validity of 5 minutes and can only be exchanged for an access token once"; the client exchanges it (`exchangeCodeForSession`, or automatically when `detectSessionInUrl: true`). The code verifier is "created and stored locally when the Auth flow is first initiated. That means the code exchange must be initiated on the same browser and device where the flow was started." Two overlapping flows in one browser overwrite each other's verifier (an experimental option exists).
- Why PKCE for us: tokens do not appear in the URL fragment, browser history or `Referer`, and an intercepted code is useless without the verifier. (Reasoning, not a Supabase quote.) Same-browser requirement also applies to password-reset links (doc 04).
- Clean up the URL after sign-in: `history.replaceState` so `?code=` does not stay in history (our practice).

## Redirect URL allow-list (Dashboard > Authentication > URL Configuration)
- "The URL in `redirectTo` should match the Redirect URLs list configuration. If `redirectTo` is missing or Supabase Auth doesn't allow it, Supabase Auth uses a fallback ... the root URL of the site that sent it, if that URL is allowed. Otherwise, it's your Site URL."
- **Site URL** is "the fallback redirect URL" and "critical for email confirmations and password resets". Change it from `http://localhost:3000` to the production URL.
- Wildcards: `*` matches non-separator characters (`.` and `/` are separators), `**` matches any sequence, `?` one character. "While the globstar (`**`) is useful for local development and preview URLs, we recommend setting the exact redirect URL path for your site URL in production."
- Netlify preview URLs (the page's example): set `SITE_URL` to the official URL and add `http://localhost:3000/**` and `https://**--my_org.netlify.app/**`. Netlify deploy previews look like `https://deploy-preview-<n>--<site>.netlify.app`, so the pattern is `https://deploy-preview-*--<site-name>.netlify.app/**` (our adaptation; **unverified** against a live preview). Keep production exact: `https://<site>.netlify.app/auth/callback` and `.../reset-password`.
- Redirect to an allow-listed path only. An open wildcard such as `https://**` would let a phishing link receive the tokens/code. (Reasoning.)
- Error handling: on failure the user "will still be redirected to the redirect URL provided" with `error_code` and `error_description` in the URL fragment (implicit) or query (PKCE); show a fixed message and do not echo `error_description` as HTML.
- Email templates: with `redirectTo` you may need `{{ .RedirectTo }}` instead of `{{ .SiteURL }}`.

## Unverified
- Google's console wording and field names (Google pages not fetched). Google may show "unverified app" warnings and limit test users until the consent screen is published; check in Google's console.
- Whether Google's "Testing" publishing status caps test users or expires refresh tokens (general knowledge only).
- The exact hosted callback URL (copy it from the Supabase Dashboard).
