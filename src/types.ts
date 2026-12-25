export type Severity = 'error' | 'warn';
export type RuleSetting = Severity | 'off';
export type DigitsMode = 'auto' | 'latin' | 'native' | 'any';
export type FailOn = 'error' | 'warn' | 'never';

/** Default severity of every rule. Override with `rules` in the config. */
export const RULE_DEFAULTS = {
  'locale/invalid-json': 'error',
  'locale/duplicate-key': 'warn',
  'locale/missing-key': 'error',
  'locale/extra-key': 'warn',
  'locale/empty-value': 'warn',
  'locale/untranslated-value': 'warn',
  'bidi/unbalanced-isolate': 'error',
  'bidi/unbalanced-embedding': 'error',
  'bidi/trailing-punct-after-ltr': 'warn',
  'bidi/unisolated-signed-number': 'warn',
  'digits/mixed-systems': 'warn',
  'digits/wrong-script': 'warn',
  'digits/inconsistent-locale': 'warn',
  'plural/missing-forms': 'error',
  'source/hardcoded-arabic': 'warn',
  'source/hardcoded-text': 'warn'
} as const satisfies Record<string, Severity>;

export type RuleId = keyof typeof RULE_DEFAULTS;

export interface Finding {
  ruleId: RuleId;
  severity: Severity;
  message: string;
  /** Path relative to the analysed root, always with forward slashes. */
  file: string;
  line: number;
  column: number;
  /** Translation key (namespace:key for folder-per-locale layouts), when applicable. */
  key?: string;
  locale?: string;
  fix?: string;
}

export interface Config {
  /** Source locale that is treated as the reference. Default `en`. */
  base: string;
  /** Locales that are checked against `base`. Default `['ar']`. */
  targets: string[];
  /** Restrict locale discovery to these directories (relative to root). Default: whole root. */
  locales: string[];
  /** Directories scanned for hardcoded strings, or `false` to disable. Default: whole root. */
  src: string[] | false;
  /** Glob-lite ignore patterns (`*`, `**`) applied to relative paths. */
  ignore: string[];
  /** Translation key globs (`*` matches anything) excluded from every key-based check. */
  ignoreKeys: string[];
  /** Exact text snippets allowed to appear hardcoded or untranslated (brand names etc.). */
  allowText: string[];
  digits: DigitsMode;
  rules: Partial<Record<RuleId, RuleSetting>>;
  failOn: FailOn;
}

export interface LocaleStat {
  locale: string;
  /** Base keys that have a non-empty translation in this locale. */
  translated: number;
  /** Total base keys expected for this locale. */
  total: number;
  coverage: number;
}

export interface Report {
  root: string;
  findings: Finding[];
  locales: LocaleStat[];
  summary: {
    errors: number;
    warnings: number;
    filesWithFindings: number;
    localeFiles: number;
    localePairs: number;
    sourceFiles: number;
    durationMs: number;
  };
}
