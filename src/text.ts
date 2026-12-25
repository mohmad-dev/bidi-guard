import type { DigitsMode, RuleId } from './types.js';

export interface TextIssue {
  ruleId: RuleId;
  message: string;
  fix?: string;
}

export const LRI = '\u2066';
export const RLI = '\u2067';
export const FSI = '\u2068';
export const PDI = '\u2069';
export const LRE = '\u202A';
export const RLE = '\u202B';
export const PDF = '\u202C';
export const LRO = '\u202D';
export const RLO = '\u202E';
export const LRM = '\u200E';

/** An Arabic-script *letter* (excludes the Arabic-Indic digits and punctuation). */
export const ARABIC_LETTER = /(?!\p{Nd})\p{Script=Arabic}/u;
const ARABIC_LETTER_G = /(?!\p{Nd})\p{Script=Arabic}+/gu;

/** Private-use stand-in for a placeholder: its runtime value may be Latin text. */
const PH = '\uE000';

const PLACEHOLDER_PATTERNS = [
  /\{\{[^{}]*\}\}/g, // {{name}} (i18next / Vue / Blade)
  /\{\s*[\w.-]+\s*(?:,\s*\w+\s*(?:,[^{}]*)?)?\}/g, // {name} {0} {n, number}
  /(?<=^|[\s(["'])(:[A-Za-z_]\w*)/g, // Laravel :attribute
  /%(?:\d+\$)?[sdif]/g, // printf
  /%\([^)]+\)[sd]/g, // python
  /<[^>]+>/g // inline markup
];

/** Replaces interpolation tokens and inline markup with `replacement`. */
export function maskPlaceholders(value: string, replacement = ''): string {
  let out = value;
  for (const re of PLACEHOLDER_PATTERNS) out = out.replace(re, replacement);
  return out;
}

export function hasArabicLetters(value: string): boolean {
  return ARABIC_LETTER.test(value);
}

export function firstArabicSnippet(value: string): string | undefined {
  ARABIC_LETTER_G.lastIndex = 0;
  const m = ARABIC_LETTER_G.exec(value);
  return m ? m[0] : undefined;
}

/* ------------------------------------------------------------------ bidi */

const ISOLATE_OPEN = new Set([LRI, RLI, FSI]);
const EMBED_OPEN = new Set([LRE, RLE, LRO, RLO]);

function printable(ch: string): string {
  return `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
}

/** Checks one translated string for bidi control-character and punctuation problems. */
export function checkBidi(value: string): TextIssue[] {
  const issues: TextIssue[] = [];

  let isolates = 0;
  let strayPdi = 0;
  let embeds = 0;
  let strayPdf = 0;
  for (const ch of value) {
    if (ISOLATE_OPEN.has(ch)) isolates++;
    else if (ch === PDI) {
      if (isolates > 0) isolates--;
      else strayPdi++;
    } else if (EMBED_OPEN.has(ch)) embeds++;
    else if (ch === PDF) {
      if (embeds > 0) embeds--;
      else strayPdf++;
    }
  }
  if (isolates > 0 || strayPdi > 0) {
    const detail =
      isolates > 0
        ? `${isolates} isolate opener(s) (LRI/RLI/FSI) without a closing PDI (U+2069)`
        : `${strayPdi} closing PDI (U+2069) without an opener`;
    issues.push({
      ruleId: 'bidi/unbalanced-isolate',
      message: `Unbalanced bidi isolates: ${detail}. Everything after it is reordered.`,
      fix: 'Pair every U+2066/U+2067/U+2068 with a U+2069, or remove the stray character.'
    });
  }
  if (embeds > 0 || strayPdf > 0) {
    const detail =
      embeds > 0
        ? `${embeds} embedding/override opener(s) (LRE/RLE/LRO/RLO) without PDF (U+202C)`
        : `${strayPdf} closing PDF (U+202C) without an opener`;
    issues.push({
      ruleId: 'bidi/unbalanced-embedding',
      message: `Unbalanced bidi embedding/override: ${detail}.`,
      fix: 'Prefer isolates (U+2066–U+2069) and always close embeddings with U+202C.'
    });
  }

  if (!hasArabicLetters(value)) return issues;
  const masked = maskPlaceholders(value, PH);

  // A Latin word / placeholder followed by ASCII punctuation, then Arabic: the punctuation
  // takes the (RTL) paragraph direction and jumps to the other side of the Latin run.
  const trailing = /[A-Za-z\uE000][A-Za-z0-9]*([.,:;!?]+)(?=[ \t]*(?!\p{Nd})\p{Script=Arabic})/gu;
  const seen = new Set<string>();
  for (const m of masked.matchAll(trailing)) {
    const punct = m[1] ?? '';
    if (seen.has(punct)) continue;
    seen.add(punct);
    issues.push({
      ruleId: 'bidi/trailing-punct-after-ltr',
      message: `"${punct}" follows a Latin word or placeholder and precedes Arabic text, so it renders on the wrong side of the Latin run.`,
      fix: `Wrap the Latin part in U+2068…U+2069 (or <bdi>), or add U+200E (LRM) right after "${punct}".`
    });
  }

  // "+20 100…" or "-5": the sign is neutral next to Arabic and detaches from the number.
  const signed = /(?<![A-Za-z0-9\u200E\u2066\u2068])([+\-\u2212])(?=\d)/u;
  const sm = signed.exec(masked);
  if (sm) {
    issues.push({
      ruleId: 'bidi/unisolated-signed-number',
      message: `Sign "${sm[1]}" directly before a number inside Arabic text renders on the far side of the number (e.g. "+20" shows as "20+").`,
      fix: 'Put U+200E (LRM) before the sign, or wrap the number in U+2066…U+2069 / <bdi dir="ltr">.'
    });
  }
  return issues;
}

/* ---------------------------------------------------------------- digits */

export interface DigitProfile {
  latin: number;
  /** Arabic-Indic digits U+0660–U+0669 (used by Arabic). */
  arabicIndic: number;
  /** Extended Arabic-Indic digits U+06F0–U+06F9 (used by Persian/Urdu). */
  extended: number;
}

/** Counts digits in prose, ignoring placeholders, URLs, e-mails and tokens such as "MP3" / "v2.0". */
export function digitProfile(value: string): DigitProfile {
  const prose = maskPlaceholders(value)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ')
    .replace(/\b[A-Za-z]+[\w.-]*\d[\w.-]*\b|\b\d[\w.-]*[A-Za-z][\w.-]*\b/g, ' ');
  return {
    latin: (prose.match(/[0-9]/g) ?? []).length,
    arabicIndic: (prose.match(/[\u0660-\u0669]/g) ?? []).length,
    extended: (prose.match(/[\u06F0-\u06F9]/g) ?? []).length
  };
}

/** Which script a language writes native digits in, if it has an RTL digit convention we check. */
export function nativeDigitKind(lang: string): 'arabicIndic' | 'extended' | undefined {
  if (lang === 'ar') return 'arabicIndic';
  if (lang === 'fa' || lang === 'ur' || lang === 'ps') return 'extended';
  return undefined;
}

export function checkDigitsInValue(value: string, lang: string): TextIssue[] {
  const p = digitProfile(value);
  const issues: TextIssue[] = [];
  const systems = [p.latin > 0, p.arabicIndic > 0, p.extended > 0].filter(Boolean).length;
  if (systems > 1) {
    const used = [
      p.latin > 0 ? 'Latin (0-9)' : '',
      p.arabicIndic > 0 ? 'Arabic-Indic (٠-٩)' : '',
      p.extended > 0 ? 'Persian/Urdu (۰-۹)' : ''
    ].filter(Boolean);
    issues.push({
      ruleId: 'digits/mixed-systems',
      message: `Mixes digit systems in one string: ${used.join(' + ')}.`,
      fix: 'Pick one digit system for the whole string (prefer passing numbers through Intl.NumberFormat).'
    });
  }
  const native = nativeDigitKind(lang);
  if (lang === 'ar' && p.extended > 0) {
    issues.push({
      ruleId: 'digits/wrong-script',
      message: 'Uses Persian/Urdu digits (۰-۹) in an Arabic locale; Arabic uses ٠-٩ (U+0660–U+0669).',
      fix: 'Replace U+06F0–U+06F9 with U+0660–U+0669 (typical keyboard-layout mix-up).'
    });
  } else if ((lang === 'fa' || lang === 'ur') && p.arabicIndic > 0) {
    issues.push({
      ruleId: 'digits/wrong-script',
      message: `Uses Arabic-Indic digits (٠-٩) in a "${lang}" locale; it uses ۰-۹ (U+06F0–U+06F9).`,
      fix: 'Replace U+0660–U+0669 with U+06F0–U+06F9.'
    });
  }
  void native;
  return issues;
}

export type DigitClass = 'latin' | 'native' | 'mixed' | 'none';

/** Classifies a value for the locale-wide consistency check. */
export function classifyDigits(value: string, lang: string): DigitClass {
  const kind = nativeDigitKind(lang);
  const p = digitProfile(value);
  const nat = kind === 'extended' ? p.extended : p.arabicIndic;
  if (p.latin > 0 && nat > 0) return 'mixed';
  if (p.latin > 0) return 'latin';
  if (nat > 0) return 'native';
  return 'none';
}

/**
 * Decides which digit class should be flagged as an outlier across a whole locale.
 * Returns the class to report (or undefined when the locale is consistent / undecidable).
 */
export function outlierClass(
  counts: { latin: number; native: number },
  mode: DigitsMode
): 'latin' | 'native' | undefined {
  if (mode === 'any') return undefined;
  if (mode === 'latin') return counts.native > 0 ? 'native' : undefined;
  if (mode === 'native') return counts.latin > 0 ? 'latin' : undefined;
  if (counts.latin === 0 || counts.native === 0 || counts.latin === counts.native) return undefined;
  return counts.latin > counts.native ? 'native' : 'latin';
}

export function describeDigitSystem(cls: 'latin' | 'native', lang: string): string {
  if (cls === 'latin') return 'Latin digits (0-9)';
  return nativeDigitKind(lang) === 'extended' ? 'Persian/Urdu digits (۰-۹)' : 'Arabic-Indic digits (٠-٩)';
}

export { printable as _printable };
