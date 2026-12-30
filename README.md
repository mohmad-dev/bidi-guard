# bidi-guard (`@mohmad-dev/bidi-guard`)

[![npm version](https://img.shields.io/npm/v/%40mohmad-dev%2Fbidi-guard)](https://www.npmjs.com/package/@mohmad-dev/bidi-guard) [![npm downloads](https://img.shields.io/npm/dm/%40mohmad-dev%2Fbidi-guard)](https://www.npmjs.com/package/@mohmad-dev/bidi-guard) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[![CI](https://github.com/mohmad-dev/bidi-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/mohmad-dev/bidi-guard/actions/workflows/ci.yml)
[![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![ESM only](https://img.shields.io/badge/module-ESM%20only-yellow.svg)](#module-format-esm-only)

Zero-dependency **Arabic i18n & bidirectional (bidi) QA** CLI and TypeScript library for CI.

Catches translation drift (`ar` vs `en`), broken Arabic CLDR 6-form plurals, unbalanced Unicode bidi control characters, punctuation/signed-number reordering bugs, Arabic-Indic vs Latin digit mix-ups, and hardcoded UI strings before they reach production.

---

## Why `bidi-guard`?

Bilingual Arabic/English web apps frequently ship subtle localization bugs that unit tests and type checkers never catch:

- **Missing 6-form Arabic plurals**: English has 2 plural forms (`one`, `other`), but Arabic has **6 CLDR categories** (`zero`, `one`, `two`, `few`, `many`, `other`). Shipping only `one`/`other` produces grammatically broken Arabic counts.
- **Bidi control-character & punctuation reordering**: Unclosed `FSI`/`LRI` (`U+2068`/`U+2066`) isolates scramble everything after them; unisolated `+20 100…` or `-25%` flips the sign to the wrong side (`20+`); punctuation after a Latin word or `{placeholder}` before Arabic jumps across the Latin run.
- **Digit-system inconsistency**: Mixing Latin (`0-9`), Arabic-Indic (`٠-٩`), and Persian/Urdu (`۰-۹`) digits within a string or across a locale makes numbers look broken and inconsistent.
- **Locale drift & hardcoded strings**: Missing/extra/empty/untranslated keys in `ar.json` vs `en.json`, duplicate JSON keys silently overwritten by `JSON.parse`, and hardcoded Arabic or English strings left in JSX/TSX/Vue/Svelte/Blade/ERB/EJS/Handlebars/Nunjucks/Liquid/Jinja2/HTML.

### How it fits with `rtlguard` and `envpilot`

- [`rtlguard`](https://github.com/mohmad-dev/rtlguard) audits **layout & DOM RTL** (physical CSS/Tailwind classes like `ml-4`/`margin-left`, `<html dir>`, `<input type="tel" dir="ltr">`).
- [`envpilot`](https://github.com/mohmad-dev/envpilot) audits **environment config & secrets** (`.env` drift, `NEXT_PUBLIC_` exposure, framework config).
- **`bidi-guard`** audits **Arabic i18n content & bidi text quality** (locale key parity, 6-form CLDR plurals, bidi isolates/punctuation/signed numbers, digit consistency, and hardcoded UI copy).

---

## Real Demo Output

The repository includes an intentionally broken sample project in [`examples/demo`](examples/demo). Below is the unedited output of `node dist/cli.js examples/demo --no-color` (exit code `1`):

```text
messages/ar.json
  1:1     error  [locale/missing-key] Missing translation key "cart.refundPolicy" for locale "ar" (defined in messages/en.json:9).
           fix: Add "cart.refundPolicy" translated into "ar" in messages/ar.json.
  2:3     warn   [bidi/trailing-punct-after-ltr] [welcome] "!" follows a Latin word or placeholder and precedes Arabic text, so it renders on the wrong side of the Latin run.
           fix: Wrap the Latin part in U+2068…U+2069 (or <bdi>), or add U+200E (LRM) right after "!".
  3:3     warn   [bidi/unisolated-signed-number] [supportPhone] Sign "+" directly before a number inside Arabic text renders on the far side of the number (e.g. "+20" shows as "20+").
           fix: Put U+200E (LRM) before the sign, or wrap the number in U+2066…U+2069 / <bdi dir="ltr">.
  4:3     warn   [digits/mixed-systems] [shippingProgress] Mixes digit systems in one string: Latin (0-9) + Arabic-Indic (٠-٩).
           fix: Pick one digit system for the whole string (prefer passing numbers through Intl.NumberFormat).
  5:3     error  [bidi/unbalanced-isolate] [planNotice] Unbalanced bidi isolates: 1 isolate opener(s) (LRI/RLI/FSI) without a closing PDI (U+2069). Everything after it is reordered.
           fix: Pair every U+2066/U+2067/U+2068 with a U+2069, or remove the stray character.
  7:5     error  [plural/missing-forms] ICU plural for "cart.items" (count) in "ar" is missing CLDR forms: zero, two, few, many.
           fix: Add zero, two, few, many branches (ar requires zero, one, two, few, many, other).
  8:5     warn   [locale/untranslated-value] Key "cart.applyCoupon" in "ar" is identical to "en" ("Apply coupon").
           fix: Translate "cart.applyCoupon" into "ar", or add it to "allowText" / "ignoreKeys" if intentionally untranslated.
  10:3    warn   [locale/extra-key] Extra key "legacyBanner" exists in "ar" but not in "en" (messages/en.json).
           fix: Remove stale key "legacyBanner" from messages/ar.json or add it to messages/en.json.

src/CheckoutBanner.tsx
  4:11    warn   [source/hardcoded-arabic] Hardcoded Arabic text "شحن" in source instead of a translation key.
           fix: Move the string into the locale files and reference it by key (e.g. t("namespace.key")).
  5:29    warn   [source/hardcoded-text] Hardcoded UI text "Complete order" is not translatable.
           fix: Replace it with a translation lookup or add it to allowText if it is a brand/technical term.

Coverage: ar 6/7 (85.7%)
bidi-guard summary: 3 error(s), 7 warning(s) across 2 locale file(s), 1 pair(s), 1 source file(s) (25ms).
```

Reproduce it locally:

```bash
git clone https://github.com/mohmad-dev/bidi-guard.git
cd bidi-guard
npm install
npm run demo
```

---

## Quick Start

Install from npm:

```bash
npm install -D @mohmad-dev/bidi-guard
```

Create a starter config (optional — works zero-config out of the box):

```bash
npx @mohmad-dev/bidi-guard --init
```

Run against your repository:

```bash
npx bidi-guard
```

Run in GitHub Actions with inline PR annotations:

```yaml
- name: Run bidi-guard
  run: npx --yes @mohmad-dev/bidi-guard --format github
```

### Module format: ESM only

`@mohmad-dev/bidi-guard` is **ESM only**. The library entry point is an ES
module and there is no CommonJS build, so `require('@mohmad-dev/bidi-guard')`
fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. Use `import` instead:

```ts
import { analyze } from '@mohmad-dev/bidi-guard';
```

In a CommonJS project, load it with a dynamic import:

```js
const { analyze } = await import('@mohmad-dev/bidi-guard');
```

The CLI (`npx bidi-guard`) is unaffected and works from any project.
Requires Node.js >= 18.

---

## Rules Reference

| Rule ID | Default | What it catches |
|---|---|---|
| `locale/invalid-json` | `error` | Malformed JSON locale files with line/column diagnostics |
| `locale/duplicate-key` | `warn` | Duplicate JSON keys at the same object level (silently dropped by `JSON.parse`) |
| `locale/missing-key` | `error` | Keys present in `base` (`en`) but missing in a target locale (`ar`), including missing namespace files |
| `locale/extra-key` | `warn` | Stale keys in target locale not present in `base` (automatically allows valid target plural suffixes like `_zero`, `_two`, `_few`, `_many`) |
| `locale/empty-value` | `warn` | Empty or whitespace-only target translations where `base` is non-empty |
| `locale/untranslated-value` | `warn` | Target RTL string identical to `base` English string (ignores URLs, emails, short ALL-CAPS acronyms, and `allowText`) |
| `bidi/unbalanced-isolate` | `error` | Unpaired `LRI`/`RLI`/`FSI` (`U+2066`–`U+2068`) or stray `PDI` (`U+2069`) |
| `bidi/unbalanced-embedding` | `error` | Unpaired `LRE`/`RLE`/`LRO`/`RLO` (`U+202A`–`U+202E`) or stray `PDF` (`U+202C`) |
| `bidi/trailing-punct-after-ltr` | `warn` | ASCII punctuation immediately after a Latin word or placeholder before Arabic text |
| `bidi/unisolated-signed-number` | `warn` | Unisolated `+`/`-`/`−` before digits in Arabic text (e.g. `+20 100…`, `-25%`) |
| `digits/mixed-systems` | `warn` | Mixing Latin (`0-9`), Arabic-Indic (`٠-٩`), and/or Persian/Urdu (`۰-۹`) digits in the same string |
| `digits/wrong-script` | `warn` | Persian/Urdu digits (`۰-۹`) inside `ar`, or Arabic-Indic digits (`٠-٩`) inside `fa`/`ur` |
| `digits/inconsistent-locale` | `warn` | Outlier digit system across a locale (auto-detected by majority, or enforced via `digits: "latin" \| "native"`) |
| `plural/missing-forms` | `error` | Missing CLDR plural forms in ICU `{count, plural, ...}`, i18next `_one`/`_other` suffix groups, or Laravel pipe strings (`ar` requires `zero, one, two, few, many, other`; `he` requires `one, two, other`) |
| `source/hardcoded-arabic` | `warn` | Hardcoded Arabic text in `.js`, `.jsx`, `.ts`, `.tsx`, `.vue`, `.svelte`, `.astro`, `.blade.php`, `.erb`, `.ejs`, `.hbs`, `.njk`, `.liquid`, `.mustache`, `.jinja`, `.jinja2`, `.j2`, `.html` |
| `source/hardcoded-text` | `warn` | Hardcoded English UI text nodes and user-facing attributes (`placeholder`, `title`, `alt`, `aria-label`, `label`) in markup files |

---

## Supported Locale Layouts

`bidi-guard` automatically discovers both common JSON locale structures:

1. **Flat files**: `messages/en.json` + `messages/ar.json` (or `lang/en-US.json` + `lang/ar-EG.json`)
2. **Directory-per-locale (namespaces)**: `locales/en/common.json` + `locales/ar/common.json` (including nested paths like `locales/ar/dashboard/orders.json`)

Regional locale tags (such as `ar-EG`, `ar-SA`, `en-US`) automatically match their primary configured language (`ar`, `en`).

---

## CLI Reference

```text
bidi-guard [path] [options]
```

| Flag | Description |
|---|---|
| `-c, --config <file>` | Path to config file (default: `bidi-guard.config.json` or `package.json#bidiGuard`) |
| `--base <locale>` | Reference locale (default: `en`) |
| `--targets <list>` | Comma-separated target locales (default: `ar`) |
| `--locales <dirs>` | Comma-separated directories to search for locale files |
| `--src <dirs>` | Comma-separated directories to scan for hardcoded strings |
| `--no-src` | Disable source-file hardcoded string scanning |
| `--digits <mode>` | Digit consistency policy: `auto` \| `latin` \| `native` \| `any` |
| `-f, --format <fmt>` | Output format: `pretty` \| `json` \| `github` \| `sarif` |
| `--fail-on <level>` | Exit `1` threshold: `error` \| `warn` \| `never` (default: `error`) |
| `--no-color` | Disable ANSI colors in pretty output |
| `--init` | Create a starter `bidi-guard.config.json` in `[path]` |
| `-v, --version` | Print version |
| `-h, --help` | Show help message |

### Exit Codes

- `0` — Passed (no findings at or above `failOn`)
- `1` — Failed (one or more findings at or above `failOn`)
- `2` — Invalid CLI flags, invalid configuration, or missing target path

---

## Configuration

Place a `bidi-guard.config.json` in your project root (or a `"bidiGuard"` object inside `package.json`):

```json
{
  "base": "en",
  "targets": ["ar"],
  "locales": ["messages"],
  "src": ["src", "app"],
  "ignore": ["**/generated/**"],
  "ignoreKeys": ["debug.*"],
  "allowText": ["Next.js", "Acme"],
  "digits": "auto",
  "rules": {
    "source/hardcoded-text": "off",
    "locale/extra-key": "error"
  },
  "failOn": "error"
}
```

### Inline Source Suppressions

You can suppress specific lines in source files:

```tsx
{/* bidi-guard-ignore-next-line */}
<span>نص خاص</span>

<p>Brand Name</p> // bidi-guard-ignore
```

---

## Programmatic API

```ts
import {
  analyze,
  shouldFail,
  formatPretty,
  formatSarif,
  checkBidi,
  checkDigitsInValue,
  extractIcuPlurals
} from '@mohmad-dev/bidi-guard';

const report = analyze('./my-app', {
  base: 'en',
  targets: ['ar'],
  digits: 'latin'
});

console.log(formatPretty(report, { color: false }));

if (shouldFail(report, 'error')) {
  process.exitCode = 1;
}
```

Low-level helpers (`parseJsonEntries`, `checkBidi`, `checkDigitsInValue`, `digitProfile`, `extractIcuPlurals`, `missingCategories`, `scanSource`, `formatJson`, `formatGithub`, `formatSarif`) are also exported for custom tooling.

---

## Limitations

- **JSON locale files only**: Currently parses `.json` locale files (Next.js / `next-intl` / `i18next` / Laravel JSON translations). PHP array files (`lang/ar/messages.php`), YAML, and `.po` catalogs are not yet parsed.
- **Heuristic source scanner**: `source/hardcoded-arabic` and `source/hardcoded-text` use lightweight comment-stripped line scanning rather than a full JS/TS/HTML AST parser. `<script>` and `<style>` blocks in `.vue`, `.svelte`, `.astro`, `.erb`, `.ejs`, `.hbs`, `.njk`, `.liquid`, `.mustache`, `.jinja`, `.jinja2`, `.j2`, and `.html` files are skipped. Jinja2 files use the default delimiters; custom delimiters, raw-block semantics, and full Jinja grammar are not evaluated. Unusual multi-line JSX expressions may occasionally produce false positives or misses; use `allowText`, `ignore`, or `bidi-guard-ignore` comments where needed.
- **Plural detection scope**: Covers ICU `plural` syntax, i18next `_zero`/`_one`/`_two`/`_few`/`_many`/`_other` key suffixes, and Laravel pipe strings without explicit `{n}`/`[a,b]` selectors. Complex custom pluralization functions are outside static analysis.
- **No auto-fix writer**: Findings include concrete `fix` recommendations, but `bidi-guard` never mutates your locale or source files automatically.

---

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Related packages

- [`@mohmad-dev/rtlguard`](https://www.npmjs.com/package/@mohmad-dev/rtlguard) — RTL / CSS logical-properties / bidi checker for CI (Next.js, React, Laravel)
- [`@mohmad-dev/arabic-helpers-js`](https://www.npmjs.com/package/@mohmad-dev/arabic-helpers-js) — Arabic text & Egyptian/Saudi data helpers: phones, dates, slugs, EGP money, plurals
- [`@mohmad-dev/egypt-id-js`](https://www.npmjs.com/package/@mohmad-dev/egypt-id-js) — parse & validate 14-digit Egyptian National IDs (الرقم القومي)
- [`@mohmad-dev/shipproof`](https://www.npmjs.com/package/@mohmad-dev/shipproof) — pre-ship release gate: secret/manifest/CI audit with a verifiable proof receipt
- [`@mohmad-dev/webhook-verify`](https://www.npmjs.com/package/@mohmad-dev/webhook-verify) — webhook signature verification for Stripe, GitHub, Shopify, Slack & more (Edge-ready)

## License

[MIT](LICENSE) © 2026 mohmad-dev
