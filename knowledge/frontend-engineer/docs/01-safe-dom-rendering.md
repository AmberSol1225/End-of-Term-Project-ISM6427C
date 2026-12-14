# Safe DOM rendering: textContent, not innerHTML

Source (read 2026-12-14): MDN, Element: innerHTML property, https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML

- **Why `innerHTML` is dangerous:**
  - Setting `innerHTML` "parses this value as HTML and replaces all the element's descendants".
  - APIs like it "are known as injection sinks, and are potentially a vector for cross-site scripting (XSS) attacks, if the input originally came from an attacker."
  - "The `innerHTML` property is probably the most common vector for cross-site scripting (XSS) attacks."
- **What to use instead:** "`Node.textContent` should be used when you know that the user-provided content should be plain text."
- **If HTML is truly needed:** assign `TrustedHTML` built by a sanitising policy, such as DOMPurify inside `trustedTypes.createPolicy`, and enforce it with CSP `require-trusted-types-for 'script'`. MDN also notes that sanitisers can be bypassed ("mutation XSS").

## Our rules (frontend-implementation skill)
- **Untrusted text:** everything from TheMealDB (names, instructions, ingredients), from Claude (chat replies, proposal titles) and from `restaurants.json` is rendered with `textContent`, `createElement` and `append`. That covers chat replies as well as recipes.
- **Formatting:**
  - Recipe instructions: split on line breaks into `<li>`s.
  - Chat replies: a tiny allow-list renderer (paragraphs, `**bold**`, lists, inline code), built with DOM nodes, never `innerHTML`.
- **URLs from data** (`strYoutube`, `strSource`, `strMealThumb`): accept only `https:`, set them with `setAttribute`, and add `rel="noopener noreferrer"` to external links.
- **CSP** (netlify-engineer example 2) has no `unsafe-inline` for scripts. Later we can add `require-trusted-types-for 'script'` so any stray `innerHTML` string throws.
- **Test:** QA example `tests/01-mock-api.spec.mjs` ("a hostile meal name is rendered as text") was shown to fail when `textContent` was swapped for `innerHTML`.
