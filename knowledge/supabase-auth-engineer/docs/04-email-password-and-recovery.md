# Email and password: sign up, log in, forgot password, limits, SMTP

Sources (read 2026-12-14; supabase.com is blocked, so read from the docs source on GitHub):
- https://supabase.com/docs/guides/auth/passwords , `supabase/supabase` `master:apps/docs/content/guides/auth/passwords.mdx`
- https://supabase.com/docs/guides/auth/password-security , `master:apps/docs/content/guides/auth/password-security.mdx`
- https://supabase.com/docs/guides/auth/rate-limits , `master:apps/docs/content/guides/auth/rate-limits.mdx`, its table partial `master:apps/docs/content/_partials/auth_rate_limits.mdx`, and the numbers in `master:packages/shared-data/config.ts`
- https://supabase.com/docs/guides/auth/auth-smtp , `master:apps/docs/content/guides/auth/auth-smtp.mdx`
- supabase-js reference text in the source comments of `supabase/supabase-js` `master:packages/core/auth-js/src/GoTrueClient.ts` (`signUp`, `signInWithPassword`, `resetPasswordForEmail`, `updateUser`, `signOut`)

## Sign up and log in
- `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`. "By default, the user needs to verify their email address before logging in." With **Confirm email** enabled "a `user` is returned but `session` is null"; disabled, both are returned. Hosted projects "require verification by default" (passwords page). Keep it on: our roles are assigned by user id, and an unconfirmed address must never become a session.
- `signUp` for an existing confirmed user: "an obfuscated/fake user object is returned" (when Confirm email and phone confirm are both on) or the error `User already registered` otherwise. The UI must not reveal whether an address is registered.
- Email and OAuth accounts with the same address are linked: "Supabase Auth automatically links identities with the same email address to a single user" (`auth-identity-linking.mdx`, skimmed). So the role belongs to the user id after linking; assign it only after checking `email_confirmed_at`.
- `signInWithPassword({ email, password })`. Wrong credentials and unconfirmed email return different error codes (error-codes page not fully read); show one generic message.
- `signOut()` default scope is **global** (every device). "Pass `{ scope: 'local' }` to only sign out the current session. This is usually what apps want on a 'Sign out' button" (supabase-js source comment).

## Forgot password
1. Page A (public): `supabase.auth.resetPasswordForEmail(email, { redirectTo: 'https://<site>/reset-password' })`. "To prevent user enumeration, `resetPasswordForEmail()` doesn't reveal whether an account exists" and sends no email when there is no such user, yet returns without error. Always show the same neutral message (our copy, for example: If that address has an account, we sent a link).
2. The link returns to `redirectTo`. The client emits **`PASSWORD_RECOVERY`** on `onAuthStateChange` (supabase-js: "A `PASSWORD_RECOVERY` event will be emitted when the password recovery link is clicked").
3. Page B (the `redirectTo` page): on `PASSWORD_RECOVERY`, show a new-password form and call `supabase.auth.updateUser({ password })`. The passwords page: the change-password page "should be accessible only to authenticated users".
- `redirectTo` must be in the redirect allow-list, or Supabase falls back to the Site URL (doc 05).
- PKCE flow: the reset link must be opened in the browser that asked for it (code verifier lives in that browser's storage; PKCE guide). The page's PKCE variant uses an email template with `token_hash` (`.../auth/confirm?token_hash={{ .TokenHash }}&type=recovery`); we use supabase-js client-side PKCE instead, so the default template with `redirectTo` is enough (unverified end to end).
- Secure password change: with that setting on, `updateUser({ password })` can "require a nonce if the user hasn't recently signed in" (sent to email); `current_password` can also be required. Both are Dashboard settings from the password-security page.
- Password rules (Dashboard): minimum length (the page says "Anything less than 8 characters is not recommended"), required character classes, and leaked-password protection, which "is available on the Pro Plan and above". On the Free plan expect no leaked-password check.

## Limits that will hit a small team
From `shared-data/config.ts` and the rate-limit table (numbers current on `master` on 2026-12-14):
| Limit | Value | Counted by |
|---|---|---|
| Emails sent by the **built-in** provider | **2 per hour**, every plan | project |
| Sign-ups, sign-ins, recover, resend, magiclink, otp | 30 requests per 5 minutes, burst 30 | IP address |
| Password-reset request for the same user | one per 60 s | user |
| Signup confirmation request for the same user | one per 60 s | user |
| Token endpoint (password, refresh, PKCE grants) | 150 per 5 minutes, burst 30 | IP address |
| Verification (`/auth/v1/verify`) | 30 per 5 minutes, burst 30 | IP address |
Errors: HTTP 429, `over_request_rate_limit`, `over_email_send_rate_limit`.

## SMTP: a production blocker
- The built-in server "will refuse to deliver messages to addresses that are not part of the project's team" ("Email address not authorized"), is "not meant for production use", has "No SLA", and "Currently this value is set to" 2 messages per hour, "the same on every plan, so upgrading your plan doesn't raise it".
- So sign-up confirmation and password reset do not work for real users until **custom SMTP** is set (Resend, AWS SES, Postmark, SendGrid, ZeptoMail, Brevo are listed). "Both work on the Free Plan." Custom SMTP needs a sending domain with SPF/DKIM set up at the provider (general knowledge, not from the page).
- Test flows without the email limits: https://supabase.com/docs/guides/auth/testing-auth-flows (not read).

## Unverified
- Exact error codes for wrong password versus unconfirmed email (error-codes page not fully read).
- The default email template contents and whether `{{ .RedirectTo }}` vs `{{ .SiteURL }}` is needed for our `redirectTo` (redirect-urls page says "you may need to replace the `{{ .SiteURL }}` with `{{ .RedirectTo }}` in your email templates").
- CAPTCHA (`captchaToken` option exists in supabase-js) is available but not required; not evaluated.
