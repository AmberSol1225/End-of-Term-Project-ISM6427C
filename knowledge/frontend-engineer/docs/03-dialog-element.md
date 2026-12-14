# The `<dialog>` element (sheets and the Approve alert)

Source (read 2026-12-14): MDN, `<dialog>`, https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog

- **Open it with a method:** "It is recommended to use the `.show()` or `.showModal()` method to render dialogs, rather than the `open` attribute. If a `<dialog>` is opened using the `open` attribute, it is non-modal."
- **Modal behaviour:**
  - "Modal dialog boxes block interaction with other UI elements, making the rest of the page inert."
  - "Modal dialogs can also be closed by pressing the `Esc` key."
  - A dialog opened with `showModal()` implicitly has `aria-modal="true"`.
- **Closing with a form:** `<form method="dialog">` closes the dialog when submitted. The clicked button's `value` becomes `dialog.returnValue`.
- **`closedby`:**
  - Values are `any`, `closerequest` and `none`.
  - Without it, a `showModal()` dialog "behaves as if the value was `\"closerequest\"`": Esc, or a dismiss gesture on mobile, closes it.
  - `closedby="any"` adds light dismiss (a click outside). We do **not** use that on the Approve alert.
- **Focus:**
  - "focus is set on the first nested focusable element" by default.
  - "Explicitly indicating the initial focus placement" with `autofocus` is recommended.
  - "Do not add the `tabindex` property to the `<dialog>` element." `tabindex="-1"` on a heading *inside* the dialog is fine. Wren's approve prototype uses that, so no button is the default (HIG Alerts).
- **Backdrop:** style the backdrop with `::backdrop`.

## Our usage
| Use | Open with | Initial focus | Light dismiss |
|---|---|---|---|
| Install help sheet (iOS) | `showModal()` | the sheet's heading | yes (`closedby="any"`) |
| Approve alert | `showModal()` | the dialog title (`tabindex="-1"`), so Enter can't publish | no |
| Unit converter | `showModal()` | the first input (`autofocus`) | yes |

Return focus to the opener in the `close` event. Wren's `examples/02-approve-dialog-check.mjs` tests exactly this.
