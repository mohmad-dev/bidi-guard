import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RULE_DEFAULTS, type Config, type DigitsMode, type FailOn, type RuleSetting } from './types.js';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export const CONFIG_FILE = 'bidi-guard.config.json';

export const DEFAULT_CONFIG: Config = {
  base: 'en',
  targets: ['ar'],
  locales: [],
  src: [],
  ignore: [],
  ignoreKeys: [],
  allowText: [],
  digits: 'auto',
  rules: {},
  failOn: 'error'
};

const DIGITS: DigitsMode[] = ['auto', 'latin', 'native', 'any'];
const FAIL_ON: FailOn[] = ['error', 'warn', 'never'];
const SETTINGS: RuleSetting[] = ['error', 'warn', 'off'];

function strArray(v: unknown, name: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
    throw new ConfigError(`"${name}" must be an array of strings`);
  }
  return v as string[];
}

/** Validates a user supplied partial config and merges it over `base`. */
export function mergeConfig(base: Config, input: unknown): Config {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ConfigError('Config must be a JSON object');
  }
  const o = input as Record<string, unknown>;
  const known = new Set(['base', 'targets', 'locales', 'src', 'ignore', 'ignoreKeys', 'allowText', 'digits', 'rules', 'failOn', '$schema']);
  for (const k of Object.keys(o)) if (!known.has(k)) throw new ConfigError(`Unknown config option "${k}"`);

  const out: Config = { ...base, rules: { ...base.rules } };
  if (o.base !== undefined) {
    if (typeof o.base !== 'string' || !o.base) throw new ConfigError('"base" must be a non-empty string');
    out.base = o.base;
  }
  if (o.targets !== undefined) {
    out.targets = strArray(o.targets, 'targets');
    if (out.targets.length === 0) throw new ConfigError('"targets" must not be empty');
  }
  if (o.locales !== undefined) out.locales = strArray(o.locales, 'locales');
  if (o.src !== undefined) out.src = o.src === false ? false : strArray(o.src, 'src');
  if (o.ignore !== undefined) out.ignore = strArray(o.ignore, 'ignore');
  if (o.ignoreKeys !== undefined) out.ignoreKeys = strArray(o.ignoreKeys, 'ignoreKeys');
  if (o.allowText !== undefined) out.allowText = strArray(o.allowText, 'allowText');
  if (o.digits !== undefined) {
    if (!DIGITS.includes(o.digits as DigitsMode)) throw new ConfigError(`"digits" must be one of: ${DIGITS.join(', ')}`);
    out.digits = o.digits as DigitsMode;
  }
  if (o.failOn !== undefined) {
    if (!FAIL_ON.includes(o.failOn as FailOn)) throw new ConfigError(`"failOn" must be one of: ${FAIL_ON.join(', ')}`);
    out.failOn = o.failOn as FailOn;
  }
  if (o.rules !== undefined) {
    if (o.rules === null || typeof o.rules !== 'object' || Array.isArray(o.rules)) {
      throw new ConfigError('"rules" must be an object');
    }
    for (const [id, setting] of Object.entries(o.rules as Record<string, unknown>)) {
      if (!(id in RULE_DEFAULTS)) throw new ConfigError(`Unknown rule "${id}"`);
      if (!SETTINGS.includes(setting as RuleSetting)) {
        throw new ConfigError(`Rule "${id}" must be "error", "warn" or "off"`);
      }
      (out.rules as Record<string, RuleSetting>)[id] = setting as RuleSetting;
    }
  }
  return out;
}

/** Loads `bidi-guard.config.json` or the `bidiGuard` key of package.json (first match wins). */
export function loadConfigFile(root: string, explicit?: string): Partial<Record<string, unknown>> | undefined {
  const parse = (path: string): unknown => {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
      throw new ConfigError(`Cannot read ${path}: ${(e as Error).message}`);
    }
  };
  if (explicit) {
    const p = resolve(root, explicit);
    if (!existsSync(p)) throw new ConfigError(`Config file not found: ${explicit}`);
    return parse(p) as Record<string, unknown>;
  }
  const file = join(root, CONFIG_FILE);
  if (existsSync(file)) return parse(file) as Record<string, unknown>;
  const pkg = join(root, 'package.json');
  if (existsSync(pkg)) {
    const data = parse(pkg) as Record<string, unknown>;
    if (data.bidiGuard !== undefined) return data.bidiGuard as Record<string, unknown>;
  }
  return undefined;
}

export const INIT_CONFIG = `{
  "base": "en",
  "targets": ["ar"],
  "digits": "auto",
  "ignoreKeys": [],
  "allowText": [],
  "rules": {},
  "failOn": "error"
}
`;
