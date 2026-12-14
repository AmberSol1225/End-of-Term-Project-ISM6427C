# Accessibility testing with axe

Source (read 2026-12-14): Playwright, Accessibility testing, https://playwright.dev/docs/accessibility-testing

- **Setup:** use `@axe-core/playwright`. `const results = await new AxeBuilder({ page }).analyze(); expect(results.violations).toEqual([]);`
- **Limits:** "Automated accessibility tests can detect some common accessibility problems ... But many accessibility problems can only be discovered through manual testing." Keep the real-device checklist; target size, focus order and live-region wording need their own tests.
- **Scan the right state:** "`AxeBuilder.analyze()` will scan the page *in its current state*". Wait for the loaded state before scanning. For a sheet or dialog, open it first and use `.include('#sheet')`.
- **Rule tags:** `.withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa'])` limits the scan to WCAG A/AA rules. We also add `wcag22aa`.
- **Known issues:**
  - `exclude(selector)` "will exclude the specified elements *and all of their descendants*" and turns off *all* rules there.
  - `disableRules([...])` turns off one rule everywhere.
  - Prefer a snapshot of a violation **fingerprint** (rule ID plus targets), and "Do not use a snapshot of the entire ... violations array" because it is "fragile".
  - Any suppression needs an issue link and Wren's sign-off. Never suppress silently.
- **Debugging:** attach the full results to the report with `testInfo.attach('accessibility-scan-results', { body: JSON.stringify(results), contentType: 'application/json' })`.
