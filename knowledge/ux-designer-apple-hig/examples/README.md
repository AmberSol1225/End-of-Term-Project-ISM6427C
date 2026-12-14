# Wren (UX designer): worked examples

| # | Files | What good looks like | Source |
|---|---|---|---|
| 1 | `screen-states.json`, `01-copy-and-states-lint.mjs` | Every screen defines its loading, empty, error and offline states, or says why one does not apply. Alert titles are specific; buttons are 1–2 words; no OK/Yes/No; a button titled exactly "Cancel"; no default button on Publish; error copy shows no codes, URLs or keys. A deliberately bad spec shows that the lint catches all 10 problems. | [HIG Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts), [HIG Loading](https://developer.apple.com/design/human-interface-guidelines/loading), [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) |
| 2 | `approve-dialog.html`, `02-approve-dialog-check.mjs` | The console's Approve → confirm → Publish flow, built with a native `<dialog>`. Focus starts on the title, so Enter cannot publish by reflex. Cancel and Publish are each at least 44 px with a 12 px gap. Esc cancels and returns focus to the opener. Publishing works with the keyboard alone, and the result is announced in `role=status`. | [HIG Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts), [HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) |

## Commands and verified output (2026-12-14)
```
node 01-copy-and-states-lint.mjs
screen-states.json: 4 screens x 4 states and 2 alerts pass
bad spec: 10 problems caught
OK 01-copy-and-states-lint

node 02-approve-dialog-check.mjs
open: focus on title, Enter ignored
buttons: 90x44, 93x44, gap 12px, order Cancel|Publish
Esc: closed, focus back on Approve…, nothing published
keyboard publish: announced in role=status, focus back on Approve…
OK 02-approve-dialog-check
```

## Not verified here
- How VoiceOver on iOS and TalkBack on Android announce the dialog. Check it on a real device using the checklist in `docs/05-testing-and-accessibility.md`.
- The lint's word lists (vague titles, leak patterns) are our own heuristics, not Apple's.

## A race the final re-run caught
On the final re-run, `02-approve-dialog-check.mjs` failed 5 times out of 5. It read `role=status` straight after the dialog hid. The `<dialog>` `close` event, where the page writes the announcement and returns focus, fires in a later task. The check now waits for the announcement and for focus to return. It then passed 13 runs in a row. The page was not wrong; the test was reading too early. Lesson for any dialog test: wait for the outcome, not just for the dialog to hide.
