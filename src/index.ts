export { analyze, resolveConfig, shouldFail, type AnalyzeOptions } from './analyzer.js';
export { CONFIG_FILE, ConfigError, DEFAULT_CONFIG, INIT_CONFIG, loadConfigFile, mergeConfig } from './config.js';
export { formatGithub, formatJson, formatPretty, formatSarif, type PrettyOptions } from './formatters.js';
export { JsonSyntaxError, parseJsonEntries, type JsonDuplicate, type JsonEntry, type JsonParseResult } from './json.js';
export {
  discoverLocaleFiles,
  matchConfiguredLocale,
  pairLocaleFiles,
  primaryLang,
  type DiscoveredLocaleFile,
  type LocalePair
} from './locales.js';
export {
  ALL_CATEGORIES,
  PLURAL_CATEGORIES,
  coveredCategories,
  extractIcuPlurals,
  hasExplicitLaravelSelectors,
  laravelPipeSegments,
  missingCategories,
  requiredCategories,
  splitPluralSuffix,
  type IcuPlural,
  type PluralCategory
} from './plural.js';
export { scanSource, sourceKind, stripComments, type ScanOptions, type SourceHit } from './source.js';
export {
  ARABIC_LETTER,
  FSI,
  LRE,
  LRI,
  LRM,
  LRO,
  PDF,
  PDI,
  RLE,
  RLI,
  RLO,
  checkBidi,
  checkDigitsInValue,
  classifyDigits,
  describeDigitSystem,
  digitProfile,
  firstArabicSnippet,
  hasArabicLetters,
  maskPlaceholders,
  nativeDigitKind,
  outlierClass,
  type DigitClass,
  type DigitProfile,
  type TextIssue
} from './text.js';
export {
  RULE_DEFAULTS,
  type Config,
  type DigitsMode,
  type FailOn,
  type Finding,
  type LocaleStat,
  type Report,
  type RuleId,
  type RuleSetting,
  type Severity
} from './types.js';
