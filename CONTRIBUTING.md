# Contributing to bidi-guard

Thanks for helping make Arabic/RTL i18n safer in CI! Contributions of all sizes are welcome — bug reports, rule ideas, docs, and code.

## Getting started

```bash
git clone https://github.com/mohmad-dev/bidi-guard.git
cd bidi-guard
npm install
npm run typecheck
npm test
npm run build
npm run demo
```

Node >= 18 is required. The package has zero runtime dependencies — please keep it that way.

## Good first issues

Look for issues labeled `good first issue` and comment to claim one before starting, so two people don't build the same thing. Draft PRs are welcome early.

## Rules for changes

- Every rule change needs tests: a fixture that triggers the finding and one that must stay clean (false positives are the worst bug for a CI gate).
- Keep findings deterministic: same input, same output, stable ordering.
- Never paste real user data, private locale files, or secrets into issues, fixtures, or PRs — use small fabricated examples.
- Update the README rules table when you add or change a rule ID or its default severity.
- Run `npm run typecheck` and `npm test` before opening the PR.

## Reporting bugs

Include a minimal locale/source snippet that reproduces the finding (or the missed bug), the command you ran, and the bidi-guard version (`bidi-guard --version`).
