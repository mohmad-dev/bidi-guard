import { ARABIC_LETTER, firstArabicSnippet } from './text.js';

export interface SourceHit {
  ruleId: 'source/hardcoded-arabic' | 'source/hardcoded-text';
  line: number;
  column: number;
  message: string;
  fix: string;
}

const JS_EXT = new Set(['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'svelte']);
const MARKUP_EXT = new Set(['jsx', 'tsx', 'vue', 'svelte', 'astro', 'html', 'htm']);

export function sourceKind(relPath: string): { script: boolean; markup: boolean; ext: string } | undefined {
  const lower = relPath.toLowerCase();
  if (/\.d\.ts$/.test(lower)) return undefined;
  if (/(^|\/)(__tests__|__mocks__|tests?|specs?|stories|fixtures)\//.test(lower)) return undefined;
  if (/\.(test|spec|stories)\.[a-z]+$/.test(lower)) return undefined;
  if (lower.endsWith('.blade.php')) return { script: false, markup: true, ext: 'blade' };
  if (lower.endsWith('.twig')) return { script: false, markup: true, ext: 'twig' };
  if (lower.endsWith('.erb')) return { script: false, markup: true, ext: 'erb' };
  const ext = lower.slice(lower.lastIndexOf('.') + 1);
  if (JS_EXT.has(ext)) return { script: true, markup: MARKUP_EXT.has(ext), ext };
  if (ext === 'html' || ext === 'htm' || ext === 'astro') return { script: false, markup: true, ext };
  return undefined;
}

function blank(s: string): string {
  return s.replace(/[^\n]/g, ' ');
}

/** Replaces comments with spaces (newlines preserved) so line/column numbers stay valid. */
export function stripComments(text: string, ext: string): string {
  let out = text.replace(/<!--[\s\S]*?-->/g, blank).replace(/\{\{--[\s\S]*?--\}\}/g, blank);
  if (ext === 'twig') {
    // Twig comments, expressions and block tags are template logic, not UI copy. Blank them
    // (keeping newlines) so text around a block tag is still scanned and lines stay valid.
    out = out
      .replace(/\{#[\s\S]*?#\}/g, blank)
      .replace(/\{\{[\s\S]*?\}\}/g, blank)
      .replace(/\{%[\s\S]*?%\}/g, blank);
  }
  if (ext === 'erb') {
    // ERB comments, expressions and block tags are template logic, not UI copy. Blank them
    // (keeping newlines) so text around a tag is still scanned and lines stay valid.
    out = out.replace(/<%#[\s\S]*?%>/g, blank).replace(/<%[\s\S]*?%>/g, blank);
  }
  if (ext === 'vue' || ext === 'svelte' || ext === 'astro' || ext === 'html' || ext === 'htm' || ext === 'twig' || ext === 'erb') {
    // Astro frontmatter is code: a "<script>" mentioned there must not reach into the markup below it.
    const markupStart = ext === 'astro' ? (/^\s*---[^\n]*\n[\s\S]*?\n---[^\S\n]*(?=\n|$)/.exec(out)?.[0].length ?? 0) : 0;
    out = out.slice(0, markupStart) + out.slice(markupStart).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, blank);
  }
  if (ext !== 'html' && ext !== 'htm' && ext !== 'blade' && ext !== 'twig' && ext !== 'erb') {
    out = out.replace(/\/\*[\s\S]*?\*\//g, blank);
    out = out
      .split('\n')
      .map((l) => l.replace(/(^|[^:"'`\\])\/\/.*$/, (_m, pre: string) => pre + blank(_m.slice(pre.length))))
      .join('\n');
  }
  return out;
}

const ATTR_RE = /\b(?:placeholder|title|alt|aria-label|aria-description|label)\s*=\s*(?:"([^"{}]*)"|'([^'{}]*)')/g;
const TEXT_NODE_RE = /(<\/?[A-Za-z][\w.:-]*(?:\s[^<>]*?)?\/?>)([^<>{}\n]+)(?=<)/g;

function hasWords(s: string): boolean {
  return /[A-Za-z]{2,}/.test(s.replace(/&[#\w]+;/g, ' '));
}

export interface ScanOptions {
  allowText: string[];
}

export function scanSource(text: string, relPath: string, opts: ScanOptions): SourceHit[] {
  const kind = sourceKind(relPath);
  if (!kind) return [];
  const original = text.split('\n');
  const lines = stripComments(text, kind.ext).split('\n');
  const hits: SourceHit[] = [];
  const allowed = (s: string): boolean => {
    const t = s.trim();
    return opts.allowText.some((a) => t === a || t.replace(/\s+/g, ' ') === a);
  };

  let inScript = false;
  let frontmatterState: 'none' | 'before' | 'inside' | 'done' = kind.ext === 'astro' ? 'before' : 'none';
  lines.forEach((line, idx) => {
    if (frontmatterState === 'before') {
      if (line.trim() === '') return;
      if (line.trim() === '---') {
        frontmatterState = 'inside';
        return;
      }
      frontmatterState = 'done';
    } else if (frontmatterState === 'inside') {
      if (line.trim() === '---') frontmatterState = 'done';
      return;
    }

    const orig = original[idx] ?? '';
    const prev = original[idx - 1] ?? '';
    if (/bidi-guard-ignore(?!-next-line)/.test(orig) || /bidi-guard-ignore-next-line/.test(prev)) return;

    // track <script>/<style> blocks in HTML-like files (Latin text there is code, not UI copy)
    const wasInScript = inScript;
    let opensScript = false;
    if (kind.markup && !['jsx', 'tsx'].includes(kind.ext)) {
      if (/<(script|style)\b/i.test(line)) {
        opensScript = true;
        inScript = true;
      }
      if (/<\/(script|style)>/i.test(line)) inScript = false;
    }

    if (ARABIC_LETTER.test(line)) {
      const snippet = firstArabicSnippet(line) ?? '';
      if (!allowed(snippet)) {
        hits.push({
          ruleId: 'source/hardcoded-arabic',
          line: idx + 1,
          column: line.indexOf(snippet) + 1,
          message: `Hardcoded Arabic text "${snippet.length > 30 ? snippet.slice(0, 30) + '…' : snippet}" in source instead of a translation key.`,
          fix: 'Move the string into the locale files and reference it by key (e.g. t("namespace.key")).'
        });
      }
      return; // one hit per line is enough
    }

    if (!kind.markup || inScript || wasInScript || opensScript) return;
    for (const m of line.matchAll(TEXT_NODE_RE)) {
      const textNode = m[2] ?? '';
      if (!hasWords(textNode) || allowed(textNode)) continue;
      hits.push({
        ruleId: 'source/hardcoded-text',
        line: idx + 1,
        column: (m.index ?? 0) + (m[1]?.length ?? 0) + 1,
        message: `Hardcoded UI text "${textNode.trim().slice(0, 40)}" is not translatable.`,
        fix: 'Replace it with a translation lookup or add it to allowText if it is a brand/technical term.'
      });
      return;
    }
    for (const m of line.matchAll(ATTR_RE)) {
      const v = m[1] ?? m[2] ?? '';
      if (!hasWords(v) || allowed(v)) continue;
      hits.push({
        ruleId: 'source/hardcoded-text',
        line: idx + 1,
        column: (m.index ?? 0) + 1,
        message: `Hardcoded attribute text "${v.slice(0, 40)}" is not translatable.`,
        fix: 'Use a translation lookup for user-facing attributes (placeholder, title, alt, aria-label).'
      });
      return;
    }
  });
  return hits;
}
