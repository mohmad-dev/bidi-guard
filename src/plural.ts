export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/**
 * CLDR cardinal plural categories per language (subset relevant to RTL locales).
 * Source: Unicode CLDR plural rules (he follows CLDR 42+, which dropped `many`).
 */
export const PLURAL_CATEGORIES: Record<string, readonly PluralCategory[]> = {
  ar: ['zero', 'one', 'two', 'few', 'many', 'other'],
  he: ['one', 'two', 'other'],
  fa: ['one', 'other'],
  ur: ['one', 'other'],
  ps: ['one', 'other'],
  ku: ['one', 'other']
};

export const ALL_CATEGORIES: readonly PluralCategory[] = ['zero', 'one', 'two', 'few', 'many', 'other'];

export function requiredCategories(lang: string): readonly PluralCategory[] | undefined {
  return PLURAL_CATEGORIES[lang];
}

export interface IcuPlural {
  kind: 'plural' | 'selectordinal';
  variable: string;
  selectors: string[];
}

interface Block {
  start: number;
  end: number; // index of matching '}'
}

function matchBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function topLevelBlocks(s: string): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === '{') {
      const end = matchBrace(s, i);
      if (end === -1) break;
      blocks.push({ start: i, end });
      i = end + 1;
    } else i++;
  }
  return blocks;
}

function parseOptions(rest: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  let i = 0;
  while (i < rest.length) {
    while (i < rest.length && /\s/.test(rest[i] ?? '')) i++;
    if (i >= rest.length) break;
    const selStart = i;
    while (i < rest.length && !/[\s{]/.test(rest[i] ?? '')) i++;
    const selector = rest.slice(selStart, i);
    while (i < rest.length && /\s/.test(rest[i] ?? '')) i++;
    if (rest[i] !== '{') break;
    const end = matchBrace(rest, i);
    if (end === -1) break;
    out.push({ selector, body: rest.slice(i + 1, end) });
    i = end + 1;
  }
  return out;
}

/** Extracts every ICU `plural` / `selectordinal` expression (including nested ones). */
export function extractIcuPlurals(value: string): IcuPlural[] {
  const found: IcuPlural[] = [];
  const walk = (s: string): void => {
    for (const b of topLevelBlocks(s)) {
      const inner = s.slice(b.start + 1, b.end);
      const head = /^\s*([\w.-]+)\s*,\s*(plural|selectordinal|select)\s*,/.exec(inner);
      if (!head) {
        walk(inner);
        continue;
      }
      const options = parseOptions(inner.slice(head[0].length));
      const type = head[2] as 'plural' | 'selectordinal' | 'select';
      if (type !== 'select') {
        found.push({
          kind: type,
          variable: head[1] ?? '',
          selectors: options.map((o) => o.selector)
        });
      }
      for (const o of options) walk(o.body);
    }
  };
  walk(value);
  return found;
}

/** Categories covered by a selector list; `=0` / `=1` / `=2` count for zero / one / two. */
export function coveredCategories(selectors: string[]): Set<PluralCategory> {
  const set = new Set<PluralCategory>();
  for (const sel of selectors) {
    if (sel === '=0') set.add('zero');
    else if (sel === '=1') set.add('one');
    else if (sel === '=2') set.add('two');
    else if ((ALL_CATEGORIES as readonly string[]).includes(sel)) set.add(sel as PluralCategory);
  }
  return set;
}

export function missingCategories(present: Iterable<PluralCategory>, lang: string): PluralCategory[] {
  const required = requiredCategories(lang);
  if (!required) return [];
  const have = new Set(present);
  return required.filter((c) => !have.has(c));
}

const SUFFIX_RE = /^(.*)_(zero|one|two|few|many|other)$/;

export function splitPluralSuffix(key: string): { stem: string; category: PluralCategory } | undefined {
  const m = SUFFIX_RE.exec(key);
  if (!m || !m[1]) return undefined;
  return { stem: m[1], category: m[2] as PluralCategory };
}

/** Laravel `trans_choice` pipe strings without explicit `{n}` / `[a,b]` selectors. */
export function laravelPipeSegments(value: string): string[] | undefined {
  if (!value.includes('|')) return undefined;
  const segs = value.split('|').map((s) => s.trim());
  if (segs.length < 2 || segs.some((s) => s === '')) return undefined;
  return segs;
}

export function hasExplicitLaravelSelectors(segments: string[]): boolean {
  return segments.some((s) => /^(\{[^}]*\}|\[[^\]]*\])/.test(s));
}
