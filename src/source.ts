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

const SCRIPT_STYLE_MARKUP_EXT = new Set([
  'vue',
  'svelte',
  'astro',
  'html',
  'htm',
  'twig',
  'erb',
  'ejs',
  'hbs',
  'njk',
  'liquid',
  'mustache',
  'jinja2'
]);
const TEMPLATE_MARKUP_EXT = new Set(['html', 'htm', 'blade', 'twig', 'erb', 'ejs', 'hbs', 'njk', 'liquid', 'mustache', 'jinja2']);
const TEMPLATE_SUFFIXES: ReadonlyArray<readonly [string, string]> = [
  ['.blade.php', 'blade'],
  ['.twig', 'twig'],
  ['.erb', 'erb'],
  ['.ejs', 'ejs'],
  ['.hbs', 'hbs'],
  ['.njk', 'njk'],
  ['.liquid', 'liquid'],
  ['.mustache', 'mustache'],
  ['.jinja', 'jinja2'],
  ['.jinja2', 'jinja2'],
  ['.j2', 'jinja2']
];

export function sourceKind(relPath: string): { script: boolean; markup: boolean; ext: string } | undefined {
  const lower = relPath.toLowerCase();
  if (/\.d\.ts$/.test(lower)) return undefined;
  if (/(^|\/)(__tests__|__mocks__|tests?|specs?|stories|fixtures)\//.test(lower)) return undefined;
  if (/\.(test|spec|stories)\.[a-z]+$/.test(lower)) return undefined;
  for (const [suffix, ext] of TEMPLATE_SUFFIXES) {
    if (lower.endsWith(suffix)) return { script: false, markup: true, ext };
  }
  const ext = lower.slice(lower.lastIndexOf('.') + 1);
  if (JS_EXT.has(ext)) return { script: true, markup: MARKUP_EXT.has(ext), ext };
  if (ext === 'html' || ext === 'htm' || ext === 'astro') return { script: false, markup: true, ext };
  return undefined;
}

function blank(s: string): string {
  return s.replace(/[^\n]/g, ' ');
}

/**
 * Finds the exclusive end index of an EJS tag starting at `openIdx` (`<%`),
 * or `-1` if unclosed. Respects quoted strings and JS comments inside code tags
 * so `%>` inside a string literal does not end the tag early.
 */
function findEjsTagEnd(text: string, openIdx: number): number {
  if (text[openIdx + 2] === '#') {
    const close = text.indexOf('%>', openIdx + 3);
    return close === -1 ? -1 : close + 2;
  }

  let quote: "'" | '"' | '`' | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  let j = openIdx + 2;

  while (j < text.length) {
    const ch = text[j]!;
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      else if (ch === '%' && text[j + 1] === '>') return j + 2;
      j += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && text[j + 1] === '/') {
        inBlockComment = false;
        j += 2;
        continue;
      }
      j += 1;
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        j += 2;
        continue;
      }
      if (ch === quote) quote = null;
      j += 1;
      continue;
    }
    if (ch === '/' && text[j + 1] === '/') {
      inLineComment = true;
      j += 2;
      continue;
    }
    if (ch === '/' && text[j + 1] === '*') {
      inBlockComment = true;
      j += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      j += 1;
      continue;
    }
    if (ch === '%' && text[j + 1] === '>') return j + 2;
    j += 1;
  }

  if (quote !== null || inBlockComment) {
    const close = text.indexOf('%>', openIdx + 2);
    return close === -1 ? -1 : close + 2;
  }
  return -1;
}

/**
 * Blanks EJS tags (<% %>, <%= %>, <%- %>, <%_ _%>, <%# %>, including -%> / _%> closers)
 * while preserving newlines and leaving `<%%` literal escapes intact.
 */
function blankEjsTags(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('<%%', i)) {
      out += '<%%';
      i += 3;
      continue;
    }
    if (!text.startsWith('<%', i)) {
      out += text[i];
      i += 1;
      continue;
    }
    const end = findEjsTagEnd(text, i);
    if (end === -1) {
      out += text.slice(i);
      break;
    }
    out += blank(text.slice(i, end));
    i = end;
  }
  return out;
}

/**
 * Finds the exclusive end index of a Liquid `{{ ... }}` or `{% ... %}` tag starting
 * right after its 2-char opener, respecting single/double-quoted strings so `}}` or `%}`
 * inside string literals does not close the tag early.
 */
function findLiquidClose(text: string, startIdx: number, closeToken: string): number {
  let quote: "'" | '"' | null = null;
  let j = startIdx;
  while (j < text.length) {
    const ch = text[j]!;
    if (quote) {
      if (ch === '\\') {
        j += 2;
        continue;
      }
      if (ch === quote) quote = null;
      j += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      j += 1;
      continue;
    }
    if (text.startsWith(closeToken, j)) return j + closeToken.length;
    j += 1;
  }
  const fallback = text.indexOf(closeToken, startIdx);
  return fallback === -1 ? -1 : fallback + closeToken.length;
}

/**
 * Blanks Liquid block comments (`{% comment %}...{% endcomment %}`, including `{%- -%}`),
 * output expressions (`{{ }}` / `{{- -}}`), and tags (`{% %}` / `{%- -%}`) while preserving newlines.
 */
function blankLiquidTags(text: string): string {
  const withoutBlockComments = text.replace(
    /\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g,
    blank
  );

  let out = '';
  let i = 0;
  while (i < withoutBlockComments.length) {
    const open = withoutBlockComments.startsWith('{{', i)
      ? '{{'
      : withoutBlockComments.startsWith('{%', i)
        ? '{%'
        : null;
    if (!open) {
      out += withoutBlockComments[i];
      i += 1;
      continue;
    }
    const close = open === '{{' ? '}}' : '%}';
    const end = findLiquidClose(withoutBlockComments, i + 2, close);
    if (end === -1) {
      out += withoutBlockComments.slice(i);
      break;
    }
    out += blank(withoutBlockComments.slice(i, end));
    i = end;
  }
  return out;
}

/**
 * Blanks Jinja2 comments, expressions and statements using the default
 * delimiters, preserving offsets. Quoted strings and nested literals in
 * expressions may contain delimiter-like text. This is not a Jinja parser.
 */
function blankJinjaTags(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const open = text.slice(i, i + 2);
    if (open !== '{#' && open !== '{{' && open !== '{%') {
      out += text[i];
      i += 1;
      continue;
    }
    let end = -1;
    if (open === '{#') {
      const close = text.indexOf('#}', i + 2);
      if (close !== -1) end = close + 2;
    } else {
      const close = open === '{{' ? '}}' : '%}';
      const stack: string[] = [];
      let quote: "'" | '"' | null = null;
      for (let j = i + 2; j < text.length; j += 1) {
        const ch = text[j]!;
        if (quote) {
          if (ch === '\\') j += 1;
          else if (ch === quote) quote = null;
          continue;
        }
        if (ch === "'" || ch === '"') {
          quote = ch;
          continue;
        }
        if (stack.length === 0 && text.startsWith(close, j)) {
          end = j + close.length;
          break;
        }
        if (ch === '(' || ch === '[' || ch === '{') {
          stack.push(ch === '(' ? ')' : ch === '[' ? ']' : '}');
        } else if (ch === ')' || ch === ']' || ch === '}') {
          if (stack.pop() !== ch) break;
        }
      }
    }
    if (end === -1) {
      // Leave malformed/unclosed template text for manual review.
      out += text.slice(i);
      break;
    }
    out += blank(text.slice(i, end));
    i = end;
  }
  return out;
}

/** Replaces comments with spaces (newlines preserved) so line/column numbers stay valid. */
export function stripComments(text: string, ext: string): string {
  let out = text.replace(/<!--[\s\S]*?-->/g, blank).replace(/\{\{--[\s\S]*?--\}\}/g, blank);
  if (ext === 'twig' || ext === 'njk') {
    // Twig and Nunjucks share these delimiters ({# #}, {{ }}, {% %}, also with - for whitespace control).
    // Comments, expressions and block tags are template logic, not UI copy. Blank them
    // (keeping newlines) so text around a block tag is still scanned and lines stay valid.
    out = out
      .replace(/\{#[\s\S]*?#\}/g, blank)
      .replace(/\{\{[\s\S]*?\}\}/g, blank)
      .replace(/\{%[\s\S]*?%\}/g, blank);
  }
  if (ext === 'jinja2') {
    out = blankJinjaTags(out);
  }
  if (ext === 'liquid') {
    // Liquid uses {% comment %}...{% endcomment %} plus {{ }} / {% %} (and {%- -%} whitespace control).
    // Blank block comments first so markup or example tags inside comments are never flagged.
    out = blankLiquidTags(out);
  }
  if (ext === 'erb') {
    // ERB comments, expressions and block tags are template logic, not UI copy. Blank them
    // (keeping newlines) so text around a tag is still scanned and lines stay valid.
    out = out.replace(/<%#[\s\S]*?%>/g, blank).replace(/<%[\s\S]*?%>/g, blank);
  }
  if (ext === 'ejs') {
    // EJS comments and code/output tags are template logic, not UI copy. Blank them
    // (keeping newlines) while respecting quoted strings inside code tags so "%>" inside
    // a string literal does not terminate the tag early.
    out = blankEjsTags(out);
  }
  if (ext === 'hbs') {
    // Handlebars comments ({{!-- --}} and {{! }}), raw {{{ }}} and plain {{ }} expressions are
    // template logic, not UI copy. Long comments go first because they may hold "}}". Blank them
    // (keeping newlines) so text around an expression is still scanned and lines stay valid.
    out = out
      .replace(/\{\{!--[\s\S]*?--\}\}/g, blank)
      .replace(/\{\{\{[\s\S]*?\}\}\}/g, blank)
      .replace(/\{\{[\s\S]*?\}\}/g, blank);
  }
  if (ext === 'mustache') {
    // Mustache comments ({{! }}), triple-brace (unescaped) and plain {{ }} tags are template
    // logic, not UI copy. Comments and triple braces go first because they may hold "}}". Blank
    // them (keeping newlines) so text around a tag is still scanned and lines stay valid.
    out = out
      .replace(/\{\{![\s\S]*?\}\}/g, blank)
      .replace(/\{\{\{[\s\S]*?\}\}\}/g, blank)
      .replace(/\{\{[\s\S]*?\}\}/g, blank);
  }
  if (SCRIPT_STYLE_MARKUP_EXT.has(ext)) {
    // Astro frontmatter is code: a "<script>" mentioned there must not reach into the markup below it.
    const markupStart = ext === 'astro' ? (/^\s*---[^\n]*\n[\s\S]*?\n---[^\S\n]*(?=\n|$)/.exec(out)?.[0].length ?? 0) : 0;
    out = out.slice(0, markupStart) + out.slice(markupStart).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, blank);
  }
  if (!TEMPLATE_MARKUP_EXT.has(ext)) {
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
