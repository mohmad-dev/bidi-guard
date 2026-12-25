#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, resolveConfig, shouldFail, type AnalyzeOptions } from './analyzer.js';
import { CONFIG_FILE, ConfigError, INIT_CONFIG } from './config.js';
import { formatGithub, formatJson, formatPretty, formatSarif } from './formatters.js';
import type { DigitsMode, FailOn } from './types.js';

type OutputFormat = 'pretty' | 'json' | 'github' | 'sarif';

function readPackageVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkgPath = resolve(here, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const HELP = `bidi-guard — Zero-dependency Arabic i18n & bidi QA for CI

Usage:
  bidi-guard [path] [options]

Options:
  -c, --config <file>           Path to config file (default: bidi-guard.config.json)
  --base <locale>               Reference locale (default: en)
  --targets <list>              Comma-separated target locales (default: ar)
  --locales <dirs>              Comma-separated directories to search for locale files
  --src <dirs>                  Comma-separated directories to scan for hardcoded strings
  --no-src                      Disable source-file hardcoded string scanning
  --digits <mode>               Digit consistency mode: auto | latin | native | any
  -f, --format <fmt>            Output format: pretty | json | github | sarif
  --fail-on <level>             Exit 1 threshold: error | warn | never (default: error)
  --no-color                    Disable ANSI colors in pretty output
  --init                        Create a starter bidi-guard.config.json in [path]
  -v, --version                 Print version
  -h, --help                    Show this help message

Exit codes:
  0  Passed (no findings at or above --fail-on)
  1  Failed (findings at or above --fail-on)
  2  Configuration, path, or CLI argument error
`;

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export function runCli(argv: string[], isTty = Boolean(process.stdout.isTTY)): CliResult {
  let targetPath = '.';
  let format: OutputFormat = 'pretty';
  let color = isTty && !process.env.NO_COLOR;
  let init = false;
  let failOnOverride: FailOn | undefined;
  const opts: AnalyzeOptions = {};

  const nextVal = (flag: string, i: number): string => {
    const val = argv[i + 1];
    if (!val || val.startsWith('-')) {
      throw new ConfigError(`Missing value for ${flag}`);
    }
    return val;
  };

  try {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i]!;
      if (arg === '-h' || arg === '--help') {
        return { exitCode: 0, stdout: HELP, stderr: '' };
      }
      if (arg === '-v' || arg === '--version') {
        return { exitCode: 0, stdout: `${readPackageVersion()}\n`, stderr: '' };
      }
      if (arg === '--init') {
        init = true;
      } else if (arg === '--no-color') {
        color = false;
      } else if (arg === '--no-src') {
        opts.src = false;
      } else if (arg === '-c' || arg === '--config') {
        opts.configPath = nextVal(arg, i++);
      } else if (arg === '--base') {
        opts.base = nextVal(arg, i++);
      } else if (arg === '--targets') {
        opts.targets = nextVal(arg, i++)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (arg === '--locales') {
        opts.locales = nextVal(arg, i++)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (arg === '--src') {
        opts.src = nextVal(arg, i++)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (arg === '--digits') {
        opts.digits = nextVal(arg, i++) as DigitsMode;
      } else if (arg === '--fail-on') {
        failOnOverride = nextVal(arg, i++) as FailOn;
        opts.failOn = failOnOverride;
      } else if (arg === '-f' || arg === '--format') {
        const val = nextVal(arg, i++) as OutputFormat;
        if (!['pretty', 'json', 'github', 'sarif'].includes(val)) {
          throw new ConfigError(`Unknown format "${val}". Expected pretty, json, github, or sarif.`);
        }
        format = val;
      } else if (arg.startsWith('-')) {
        throw new ConfigError(`Unknown option "${arg}". Run "bidi-guard --help" for usage.`);
      } else {
        targetPath = arg;
      }
    }

    if (init) {
      const dest = join(resolve(targetPath), CONFIG_FILE);
      if (existsSync(dest)) {
        return { exitCode: 2, stdout: '', stderr: `Error: ${CONFIG_FILE} already exists at ${dest}\n` };
      }
      writeFileSync(dest, INIT_CONFIG, 'utf8');
      return { exitCode: 0, stdout: `Created ${CONFIG_FILE}\n`, stderr: '' };
    }

    const config = resolveConfig(targetPath, opts);
    const report = analyze(targetPath, opts);
    const effectiveFailOn: FailOn = failOnOverride ?? config.failOn;
    const version = readPackageVersion();

    let stdout: string;
    if (format === 'json') stdout = formatJson(report);
    else if (format === 'github') stdout = formatGithub(report);
    else if (format === 'sarif') stdout = formatSarif(report, version);
    else stdout = formatPretty(report, { color });

    return {
      exitCode: shouldFail(report, effectiveFailOn) ? 1 : 0,
      stdout,
      stderr: ''
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { exitCode: 2, stdout: '', stderr: `bidi-guard error: ${message}\n` };
  }
}

const isDirect =
  process.argv[1] !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isDirect) {
  const res = runCli(process.argv.slice(2));
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  process.exit(res.exitCode);
}
