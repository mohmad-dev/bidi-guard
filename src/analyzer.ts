import { existsSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { ConfigError, DEFAULT_CONFIG, loadConfigFile, mergeConfig } from './config.js';
import { compileIgnore, compileKeyGlobs, toPosix, walkFiles } from './fsutil.js';
import { JsonSyntaxError, parseJsonEntries, type JsonEntry } from './json.js';
import { discoverLocaleFiles, pairLocaleFiles, primaryLang, type DiscoveredLocaleFile } from './locales.js';
import {
  coveredCategories,
  extractIcuPlurals,
  hasExplicitLaravelSelectors,
  laravelPipeSegments,
  missingCategories,
  requiredCategories,
  splitPluralSuffix,
  type PluralCategory
} from './plural.js';
import { scanSource, sourceKind } from './source.js';
import {
  checkBidi,
  checkDigitsInValue,
  classifyDigits,
  describeDigitSystem,
  hasArabicLetters,
  maskPlaceholders,
  outlierClass
} from './text.js';
import {
  RULE_DEFAULTS,
  type Config,
  type FailOn,
  type Finding,
  type LocaleStat,
  type Report,
  type RuleId,
  type Severity
} from './types.js';

export interface AnalyzeOptions extends Partial<Config> {
  /** Explicit path to a config JSON file (relative to `rootDir` or absolute). */
  configPath?: string;
  /** Skip auto-loading `bidi-guard.config.json` / `package.json#bidiGuard`. */
  noConfigFile?: boolean;
}

const RTL_SCRIPT_LANGS = new Set(['ar', 'fa', 'ur', 'he', 'ps', 'ku']);

interface ParsedLocale {
  file: DiscoveredLocaleFile;
  entries: Map<string, JsonEntry>;
  valid: boolean;
}

function isUntranslatableToken(value: string): boolean {
  const t = value.trim();
  if (t.length === 0) return true;
  if (/^https?:\/\/\S+$/i.test(t)) return true;
  if (/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(t)) return true;
  // Strip placeholders; if fewer than 2 Latin letters remain, skip untranslated check.
  const stripped = maskPlaceholders(t).trim();
  if (!/[A-Za-z]{2,}/.test(stripped)) return true;
  // Single ALL-CAPS acronym (e.g. "API", "OTP", "PDF", "FAQ", "SMS", "SKU", "ID")
  if (/^[A-Z0-9_-]{2,8}$/.test(stripped)) return true;
  return false;
}

function formatKey(namespace: string, key: string): string {
  return namespace ? `${namespace}:${key}` : key;
}

/** Resolves the effective configuration for `rootDir` from defaults, config file, and overrides. */
export function resolveConfig(rootDir: string, options: AnalyzeOptions = {}): Config {
  const root = resolve(rootDir);
  let config: Config = { ...DEFAULT_CONFIG, rules: { ...DEFAULT_CONFIG.rules } };
  if (!options.noConfigFile) {
    const fileCfg = loadConfigFile(root, options.configPath);
    if (fileCfg) config = mergeConfig(config, fileCfg);
  }

  const overrides: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(options)) {
    if (k === 'configPath' || k === 'noConfigFile' || v === undefined) continue;
    overrides[k] = v;
  }
  if (Object.keys(overrides).length > 0) {
    config = mergeConfig(config, overrides);
  }
  return config;
}

/**
 * Runs all configured Arabic i18n, bidi, digit, plural, and hardcoded-string
 * checks against `rootDir` and returns a structured {@link Report}.
 */
export function analyze(rootDir: string, options: AnalyzeOptions = {}): Report {
  const started = performance.now();
  const root = resolve(rootDir);
  if (!existsSync(root)) {
    throw new ConfigError(`Target path does not exist: ${rootDir}`);
  }
  if (!statSync(root).isDirectory()) {
    throw new ConfigError(`Target path must be a directory: ${rootDir}`);
  }

  const config = resolveConfig(root, options);

  const isIgnored = compileIgnore(config.ignore);
  const isIgnoredKey = compileKeyGlobs(config.ignoreKeys);
  const allowedText = new Set(config.allowText.map((s) => s.trim()));

  const findings: Finding[] = [];
  const ruleSeverity = (ruleId: RuleId): Severity | undefined => {
    const setting = config.rules[ruleId] ?? RULE_DEFAULTS[ruleId];
    return setting === 'off' ? undefined : setting;
  };
  const emit = (
    ruleId: RuleId,
    data: Omit<Finding, 'ruleId' | 'severity'>
  ): void => {
    const severity = ruleSeverity(ruleId);
    if (!severity) return;
    findings.push({ ruleId, severity, ...data });
  };

  // 1. Discover and parse locale files
  const configuredLocales = [config.base, ...config.targets.filter((t) => t !== config.base)];
  const localeStarts =
    config.locales.length > 0 ? config.locales.map((d) => resolve(root, d)) : [root];
  const localeWalk = walkFiles(root, localeStarts, isIgnored);
  const discoveredLocales = discoverLocaleFiles(root, localeWalk, configuredLocales);
  const pairs = pairLocaleFiles(discoveredLocales, config.base);

  const parseLocale = (file: DiscoveredLocaleFile): ParsedLocale => {
    const raw = readFileSync(file.absPath, 'utf8');
    try {
      const parsed = parseJsonEntries(raw);
      for (const dup of parsed.duplicates) {
        const displayKey = formatKey(file.namespace, dup.key);
        if (isIgnoredKey(displayKey) || isIgnoredKey(dup.key)) continue;
        emit('locale/duplicate-key', {
          file: file.relPath,
          line: dup.line,
          column: dup.column,
          key: displayKey,
          locale: file.locale,
          message: `Duplicate JSON key "${displayKey}" — earlier value is silently overwritten.`,
          fix: `Remove one of the duplicate "${dup.key}" entries.`
        });
      }
      const entries = new Map<string, JsonEntry>();
      for (const e of parsed.entries) entries.set(e.key, e);
      return { file, entries, valid: true };
    } catch (err) {
      if (err instanceof JsonSyntaxError) {
        emit('locale/invalid-json', {
          file: file.relPath,
          line: err.line,
          column: err.column,
          locale: file.locale,
          message: `Invalid JSON: ${err.message}`,
          fix: 'Fix the JSON syntax error so this locale file can be loaded.'
        });
        return { file, entries: new Map(), valid: false };
      }
      throw err;
    }
  };

  const parsedCache = new Map<string, ParsedLocale>();
  const getParsed = (f: DiscoveredLocaleFile): ParsedLocale => {
    let p = parsedCache.get(f.absPath);
    if (!p) {
      p = parseLocale(f);
      parsedCache.set(f.absPath, p);
    }
    return p;
  };

  // Coverage counters & locale-wide digit tallies per target locale
  const coverageMap = new Map<string, { translated: number; total: number }>();
  const digitBuckets = new Map<
    string,
    {
      lang: string;
      counts: { latin: number; native: number };
      items: Array<{ cls: 'latin' | 'native'; file: string; line: number; column: number; key: string }>;
    }
  >();

  for (const target of config.targets) {
    coverageMap.set(target, { translated: 0, total: 0 });
    digitBuckets.set(target, { lang: primaryLang(target), counts: { latin: 0, native: 0 }, items: [] });
  }

  let localePairsCount = 0;

  for (const pair of pairs) {
    const baseParsed = pair.baseFile ? getParsed(pair.baseFile) : undefined;

    // Identify plural stems in base so target-only plural suffixes (e.g. _zero, _two, _few, _many)
    // are not falsely flagged as extra keys.
    const basePluralStems = new Set<string>();
    if (baseParsed?.valid) {
      for (const k of baseParsed.entries.keys()) {
        const sp = splitPluralSuffix(k);
        if (sp) basePluralStems.add(sp.stem);
      }
    }

    for (const targetLocale of config.targets) {
      const targetFile = pair.targetFiles.get(targetLocale);
      const targetLang = primaryLang(targetLocale);
      const cov = coverageMap.get(targetLocale)!;
      const bucket = digitBuckets.get(targetLocale)!;

      if (baseParsed?.valid && targetFile) {
        localePairsCount++;
      }

      // Case A: base exists, target file is missing completely
      if (baseParsed?.valid && !targetFile) {
        const expectedTargetPath = pair.namespace
          ? toPosix([pair.groupDir, targetLocale, `${pair.namespace}.json`].filter(Boolean).join('/'))
          : toPosix([pair.groupDir, `${targetLocale}.json`].filter(Boolean).join('/'));
        for (const [k, baseEntry] of baseParsed.entries) {
          const displayKey = formatKey(pair.namespace, k);
          if (isIgnoredKey(displayKey) || isIgnoredKey(k)) continue;
          cov.total++;
          emit('locale/missing-key', {
            file: expectedTargetPath,
            line: 1,
            column: 1,
            key: displayKey,
            locale: targetLocale,
            message: `Missing translation key "${displayKey}" in "${targetLocale}" (file ${expectedTargetPath} does not exist; defined in ${baseParsed.file.relPath}:${baseEntry.line}).`,
            fix: `Create ${expectedTargetPath} and translate "${k}" into "${targetLocale}".`
          });
        }
        continue;
      }

      if (!targetFile) continue;
      const targetParsed = getParsed(targetFile);
      if (!targetParsed.valid) continue;

      // Key parity checks when base exists & is valid
      if (baseParsed?.valid) {
        // Missing keys + empty/untranslated checks
        for (const [k, baseEntry] of baseParsed.entries) {
          const displayKey = formatKey(pair.namespace, k);
          if (isIgnoredKey(displayKey) || isIgnoredKey(k)) continue;
          cov.total++;

          const targetEntry = targetParsed.entries.get(k);
          if (!targetEntry) {
            emit('locale/missing-key', {
              file: targetFile.relPath,
              line: 1,
              column: 1,
              key: displayKey,
              locale: targetLocale,
              message: `Missing translation key "${displayKey}" for locale "${targetLocale}" (defined in ${baseParsed.file.relPath}:${baseEntry.line}).`,
              fix: `Add "${k}" translated into "${targetLocale}" in ${targetFile.relPath}.`
            });
            continue;
          }

          if (typeof targetEntry.value === 'string') {
            if (targetEntry.value.trim() === '' && typeof baseEntry.value === 'string' && baseEntry.value.trim() !== '') {
              emit('locale/empty-value', {
                file: targetFile.relPath,
                line: targetEntry.line,
                column: targetEntry.column,
                key: displayKey,
                locale: targetLocale,
                message: `Empty translation value for "${displayKey}" in "${targetLocale}".`,
                fix: `Provide a "${targetLocale}" translation for "${k}".`
              });
            } else {
              cov.translated++;
              if (
                typeof baseEntry.value === 'string' &&
                RTL_SCRIPT_LANGS.has(targetLang) &&
                targetEntry.value.trim() === baseEntry.value.trim() &&
                !hasArabicLetters(targetEntry.value) &&
                !isUntranslatableToken(baseEntry.value) &&
                !allowedText.has(baseEntry.value.trim())
              ) {
                emit('locale/untranslated-value', {
                  file: targetFile.relPath,
                  line: targetEntry.line,
                  column: targetEntry.column,
                  key: displayKey,
                  locale: targetLocale,
                  message: `Key "${displayKey}" in "${targetLocale}" is identical to "${config.base}" ("${targetEntry.value.slice(0, 40)}").`,
                  fix: `Translate "${k}" into "${targetLocale}", or add it to "allowText" / "ignoreKeys" if intentionally untranslated.`
                });
              }
            }
          } else {
            cov.translated++;
          }
        }

        // Extra keys in target
        for (const [k, targetEntry] of targetParsed.entries) {
          const displayKey = formatKey(pair.namespace, k);
          if (isIgnoredKey(displayKey) || isIgnoredKey(k)) continue;
          if (baseParsed.entries.has(k)) continue;
          const sp = splitPluralSuffix(k);
          if (sp && basePluralStems.has(sp.stem)) continue;
          emit('locale/extra-key', {
            file: targetFile.relPath,
            line: targetEntry.line,
            column: targetEntry.column,
            key: displayKey,
            locale: targetLocale,
            message: `Extra key "${displayKey}" exists in "${targetLocale}" but not in "${config.base}" (${baseParsed.file.relPath}).`,
            fix: `Remove stale key "${k}" from ${targetFile.relPath} or add it to ${baseParsed.file.relPath}.`
          });
        }
      }

      // Suffix-based plural grouping (i18next style)
      const suffixGroups = new Map<
        string,
        { categories: Set<PluralCategory>; first: JsonEntry }
      >();

      // Content checks on every string entry in target locale
      for (const [k, entry] of targetParsed.entries) {
        const displayKey = formatKey(pair.namespace, k);
        if (isIgnoredKey(displayKey) || isIgnoredKey(k)) continue;

        const sp = splitPluralSuffix(k);
        if (sp) {
          let g = suffixGroups.get(sp.stem);
          if (!g) {
            g = { categories: new Set(), first: entry };
            suffixGroups.set(sp.stem, g);
          }
          g.categories.add(sp.category);
        }

        if (typeof entry.value !== 'string') continue;
        const val = entry.value;

        // Bidi checks
        for (const issue of checkBidi(val)) {
          emit(issue.ruleId, {
            file: targetFile.relPath,
            line: entry.line,
            column: entry.column,
            key: displayKey,
            locale: targetLocale,
            message: `[${displayKey}] ${issue.message}`,
            fix: issue.fix
          });
        }

        // Per-value digit checks
        for (const issue of checkDigitsInValue(val, targetLang)) {
          emit(issue.ruleId, {
            file: targetFile.relPath,
            line: entry.line,
            column: entry.column,
            key: displayKey,
            locale: targetLocale,
            message: `[${displayKey}] ${issue.message}`,
            fix: issue.fix
          });
        }

        // Locale-wide digit tally
        const cls = classifyDigits(val, targetLang);
        if (cls === 'latin' || cls === 'native') {
          bucket.counts[cls]++;
          bucket.items.push({
            cls,
            file: targetFile.relPath,
            line: entry.line,
            column: entry.column,
            key: displayKey
          });
        }

        // ICU plural checks
        const reqCats = requiredCategories(targetLang);
        if (reqCats) {
          for (const icu of extractIcuPlurals(val)) {
            if (icu.kind !== 'plural') continue;
            const missing = missingCategories(coveredCategories(icu.selectors), targetLang);
            if (missing.length > 0) {
              emit('plural/missing-forms', {
                file: targetFile.relPath,
                line: entry.line,
                column: entry.column,
                key: displayKey,
                locale: targetLocale,
                message: `ICU plural for "${displayKey}" (${icu.variable}) in "${targetLocale}" is missing CLDR forms: ${missing.join(', ')}.`,
                fix: `Add ${missing.join(', ')} branches (${targetLang} requires ${reqCats.join(', ')}).`
              });
            }
          }

          // Laravel trans_choice pipe-syntax plural checks
          const baseVal = baseParsed?.valid ? baseParsed.entries.get(k)?.value : undefined;
          const targetSegs = laravelPipeSegments(val);
          const baseSegs = typeof baseVal === 'string' ? laravelPipeSegments(baseVal) : undefined;
          if (
            targetSegs &&
            !hasExplicitLaravelSelectors(targetSegs) &&
            (baseSegs !== undefined || targetSegs.length === 2) &&
            targetSegs.length < reqCats.length
          ) {
            emit('plural/missing-forms', {
              file: targetFile.relPath,
              line: entry.line,
              column: entry.column,
              key: displayKey,
              locale: targetLocale,
              message: `Pipe-delimited plural "${displayKey}" in "${targetLocale}" has ${targetSegs.length} form(s), but "${targetLang}" requires ${reqCats.length} CLDR plural forms (${reqCats.join(', ')}).`,
              fix: `Provide all ${reqCats.length} pipe-separated forms or explicit Laravel range selectors like "{0} …|{1} …|{2} …|[3,10] …|[11,*] …".`
            });
          }
        }
      }

      // Emit suffix-based plural findings (only when at least 2 suffixes exist or base also uses plural suffixes)
      if (requiredCategories(targetLang)) {
        for (const [stem, g] of suffixGroups) {
          const displayStem = formatKey(pair.namespace, stem);
          if (isIgnoredKey(displayStem) || isIgnoredKey(stem)) continue;
          if (g.categories.size < 2 && !basePluralStems.has(stem)) continue;
          const missing = missingCategories(g.categories, targetLang);
          if (missing.length > 0) {
            emit('plural/missing-forms', {
              file: targetFile.relPath,
              line: g.first.line,
              column: g.first.column,
              key: displayStem,
              locale: targetLocale,
              message: `Plural key group "${displayStem}_*" in "${targetLocale}" is missing CLDR forms: ${missing.join(', ')}.`,
              fix: `Add ${missing.map((c) => `"${stem}_${c}"`).join(', ')} to ${targetFile.relPath}.`
            });
          }
        }
      }
    }
  }

  // Emit locale-wide digit consistency findings
  for (const [targetLocale, bucket] of digitBuckets) {
    const outlier = outlierClass(bucket.counts, config.digits);
    if (!outlier) continue;
    const expected = outlier === 'latin' ? 'native' : 'latin';
    const expectedDesc = describeDigitSystem(expected, bucket.lang);
    const outlierDesc = describeDigitSystem(outlier, bucket.lang);
    const reason =
      config.digits === 'auto'
        ? `majority of "${targetLocale}" uses ${expectedDesc} (${bucket.counts[expected]} vs ${bucket.counts[outlier]})`
        : `config requires ${expectedDesc} (digits="${config.digits}")`;

    for (const item of bucket.items) {
      if (item.cls !== outlier) continue;
      emit('digits/inconsistent-locale', {
        file: item.file,
        line: item.line,
        column: item.column,
        key: item.key,
        locale: targetLocale,
        message: `[${item.key}] Uses ${outlierDesc}, but ${reason}.`,
        fix: `Normalize digits in "${item.key}" to ${expectedDesc} for consistency across "${targetLocale}".`
      });
    }
  }

  // 2. Scan source files for hardcoded strings
  let sourceFilesCount = 0;
  if (config.src !== false) {
    const srcStarts = config.src.length > 0 ? config.src.map((d) => resolve(root, d)) : [root];
    const srcWalk = walkFiles(root, srcStarts, isIgnored);
    for (const absPath of srcWalk) {
      const relPath = toPosix(relative(root, absPath));
      if (!sourceKind(relPath)) continue;
      sourceFilesCount++;
      const text = readFileSync(absPath, 'utf8');
      for (const hit of scanSource(text, relPath, { allowText: config.allowText })) {
        emit(hit.ruleId, {
          file: relPath,
          line: hit.line,
          column: hit.column,
          message: hit.message,
          fix: hit.fix
        });
      }
    }
  }

  // Deterministic ordering
  findings.sort((a, b) => {
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    if (a.line !== b.line) return a.line - b.line;
    if (a.column !== b.column) return a.column - b.column;
    return a.ruleId.localeCompare(b.ruleId);
  });

  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warn').length;
  const filesWithFindings = new Set(findings.map((f) => f.file)).size;

  const locales: LocaleStat[] = config.targets.map((locale) => {
    const cov = coverageMap.get(locale) ?? { translated: 0, total: 0 };
    const coverage = cov.total === 0 ? 100 : Math.round((cov.translated / cov.total) * 1000) / 10;
    return { locale, translated: cov.translated, total: cov.total, coverage };
  });

  return {
    root,
    findings,
    locales,
    summary: {
      errors,
      warnings,
      filesWithFindings,
      localeFiles: discoveredLocales.length,
      localePairs: localePairsCount,
      sourceFiles: sourceFilesCount,
      durationMs: Math.max(1, Math.round(performance.now() - started))
    }
  };
}

/** Returns true when the report should fail a CI job under the chosen `failOn` policy. */
export function shouldFail(report: Report, failOn: FailOn = 'error'): boolean {
  if (failOn === 'never') return false;
  if (failOn === 'warn') return report.summary.errors > 0 || report.summary.warnings > 0;
  return report.summary.errors > 0;
}
