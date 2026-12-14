# The Agent Console approve flow (human in the loop)

Sources (read 2026-12-14):
- Apple HIG, Alerts: https://developer.apple.com/design/human-interface-guidelines/alerts
- Apple HIG, Sheets: https://developer.apple.com/design/human-interface-guidelines/sheets
- OWASP LLM Prompt Injection Prevention Cheat Sheet (human-in-the-loop): https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html

Approve commits straight to `main`, which is a production deploy (decision D2). So this is "an uncommon ... action" with real consequences, and an alert is appropriate here even though the HIG says to use alerts sparingly.

## Flow
1. **Proposal card in chat:** title, the agent's one-sentence reason, file count, and a +/− line count.
2. **Review Changes:** a full page, not a sheet, because the task is complex. It shows the files and a line diff, and the path list is checked against the allow-list. Denied paths show as blocked, and the Approve button never appears for them.
3. **Approve…**, with an ellipsis because another step follows. It opens a confirmation alert:
   - **Title:** "Publish 2 file changes to the live app?" It is specific; never "Confirm" or "Are you sure?".
   - **Message:** "This commits to main and the site redeploys in about a minute. 7 of 10 approvals left today." The message says what happens next and how much of the daily cap is left (D3).
   - **Buttons:** **Cancel** (leading, not the default) and **Publish** (trailing). The HIG says "Avoid using OK" and to describe "the result".
   - **No default button:** "If you want to encourage people to read an alert and not just automatically press Return to dismiss it, avoid making any button the default button." Focus therefore starts on the dialog's text, not on Publish, and Enter does nothing until a button is focused.
   - **Not the destructive style:** "Use the destructive style to identify a button that performs a destructive action people didn't deliberately choose." Publishing is deliberate.
   - **Esc cancels.** The HIG lists "Pressing Escape (Esc)" as an expected way to cancel.
4. **Result.** An inline status on the proposal card replaces the alert: "Published · commit abc1234 · deploy started", with a link to the commit. On a conflict: "Not published: main changed since this proposal. Refresh proposal." On the cap: "Daily limit reached (10). Try tomorrow." The Approve button is then disabled, and the reason is shown next to it.

## Accessibility requirements for this flow
- Use a native `<dialog>` opened with `showModal()`. That gives a focus trap, Esc to close, and inert content behind it.
- When the dialog closes, focus returns to the button that opened it.
- The result is announced in an `aria-live="polite"` status region.
- Publish and Cancel are each at least 44×44 px, with at least 8 px between them.
