import type { Finding, Report } from './types.js';

export interface PrettyOptions {
  color?: boolean;
}

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  cyan: '\x1b[36m'
};

export function formatPretty(report: Report, options: PrettyOptions = {}): string {
  const color = options.color ?? false;
  const c = (code: keyof typeof ANSI, text: string): string =>
    color ? `${ANSI[code]}${text}${ANSI.reset}` : text;

  const lines: string[] = [];

  if (report.findings.length === 0) {
    lines.push(c('green', 'bidi-guard: no issues found.'));
  } else {
    const byFile = new Map<string, Finding[]>();
    for (const f of report.findings) {
      const list = byFile.get(f.file) ?? [];
      list.push(f);
      byFile.set(f.file, list);
    }

    for (const [file, items] of byFile) {
      lines.push(c('bold', file));
      for (const f of items) {
        const loc = `${f.line}:${f.column}`.padEnd(7);
        const sev =
          f.severity === 'error'
            ? c('red', 'error')
            : c('yellow', 'warn ');
        lines.push(`  ${c('dim', loc)} ${sev}  ${c('cyan', `[${f.ruleId}]`)} ${f.message}`);
        if (f.fix) {
          lines.push(`           ${c('dim', `fix: ${f.fix}`)}`);
        }
      }
      lines.push('');
    }
  }

  if (report.locales.some((l) => l.total > 0)) {
    const covParts = report.locales
      .filter((l) => l.total > 0)
      .map((l) => `${l.locale} ${l.translated}/${l.total} (${l.coverage}%)`);
    lines.push(`Coverage: ${covParts.join(', ')}`);
  }

  const s = report.summary;
  lines.push(
    `bidi-guard summary: ${s.errors} error(s), ${s.warnings} warning(s) across ${s.localeFiles} locale file(s), ${s.localePairs} pair(s), ${s.sourceFiles} source file(s) (${s.durationMs}ms).`
  );

  return lines.join('\n') + '\n';
}

export function formatJson(report: Report): string {
  return JSON.stringify(report, null, 2) + '\n';
}

function escapeGithub(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

export function formatGithub(report: Report): string {
  if (report.findings.length === 0) return '';
  return (
    report.findings
      .map((f) => {
        const level = f.severity === 'error' ? 'error' : 'warning';
        const msg = f.fix ? `${f.message} Fix: ${f.fix}` : f.message;
        return `::${level} file=${f.file},line=${f.line},col=${f.column},title=${f.ruleId}::${escapeGithub(msg)}`;
      })
      .join('\n') + '\n'
  );
}

export function formatSarif(report: Report, version = '0.1.0'): string {
  const ruleIds = [...new Set(report.findings.map((f) => f.ruleId))];
  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'bidi-guard',
            version,
            informationUri: 'https://github.com/mohmad-dev/bidi-guard',
            rules: ruleIds.map((id) => ({ id }))
          }
        },
        results: report.findings.map((f) => ({
          ruleId: f.ruleId,
          level: f.severity === 'error' ? 'error' : 'warning',
          message: { text: f.fix ? `${f.message} Fix: ${f.fix}` : f.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
                region: { startLine: f.line, startColumn: f.column }
              }
            }
          ]
        }))
      }
    ]
  };
  return JSON.stringify(sarif, null, 2) + '\n';
}
