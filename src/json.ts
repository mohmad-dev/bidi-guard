export interface JsonEntry {
  /** Dot-joined path of the leaf (array items use their index). */
  key: string;
  value: string | number | boolean | null;
  line: number;
  column: number;
}

export interface JsonDuplicate {
  key: string;
  line: number;
  column: number;
}

export interface JsonParseResult {
  entries: JsonEntry[];
  duplicates: JsonDuplicate[];
}

export class JsonSyntaxError extends Error {
  constructor(
    message: string,
    public line: number,
    public column: number
  ) {
    super(message);
    this.name = 'JsonSyntaxError';
  }
}

/**
 * Parses JSON into flattened leaf entries while tracking the source position of
 * each key and reporting duplicate keys (which `JSON.parse` silently swallows).
 */
export function parseJsonEntries(input: string): JsonParseResult {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lineStarts.push(i + 1);

  const locate = (offset: number): { line: number; column: number } => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - (lineStarts[lo] ?? 0) + 1 };
  };
  const fail = (message: string, offset: number): never => {
    const p = locate(offset);
    throw new JsonSyntaxError(message, p.line, p.column);
  };

  const entries: JsonEntry[] = [];
  const duplicates: JsonDuplicate[] = [];
  let i = 0;

  const ws = (): void => {
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) i++;
      else break;
    }
  };

  const readString = (): string => {
    const start = i;
    i++; // opening quote
    while (i < text.length) {
      const c = text[i];
      if (c === '\\') i += 2;
      else if (c === '"') {
        i++;
        try {
          return JSON.parse(text.slice(start, i)) as string;
        } catch {
          return fail('Invalid string escape', start);
        }
      } else if (c === '\n') return fail('Unterminated string', start);
      else i++;
    }
    return fail('Unterminated string', start);
  };

  const join = (path: string, key: string): string => (path === '' ? key : `${path}.${key}`);

  const value = (path: string, anchor: number): void => {
    ws();
    const c = text[i];
    if (c === undefined) return fail('Unexpected end of input', i);
    if (c === '{') {
      i++;
      ws();
      const seen = new Set<string>();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') return fail('Expected a string key', i);
        const keyAt = i;
        const key = readString();
        const childPath = join(path, key);
        if (seen.has(key)) {
          const p = locate(keyAt);
          duplicates.push({ key: childPath, line: p.line, column: p.column });
        }
        seen.add(key);
        ws();
        if (text[i] !== ':') return fail("Expected ':' after key", i);
        i++;
        value(childPath, keyAt);
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return;
        }
        return fail("Expected ',' or '}'", i);
      }
    }
    if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') {
        i++;
        return;
      }
      let index = 0;
      for (;;) {
        ws();
        value(join(path, String(index++)), i);
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          return;
        }
        return fail("Expected ',' or ']'", i);
      }
    }
    let leaf: JsonEntry['value'];
    if (c === '"') leaf = readString();
    else {
      const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
      if (!m) return fail(`Unexpected character '${c}'`, i);
      leaf = JSON.parse(m[0]) as JsonEntry['value'];
      i += m[0].length;
    }
    if (path !== '') {
      const p = locate(anchor);
      entries.push({ key: path, value: leaf, line: p.line, column: p.column });
    }
  };

  value('', 0);
  ws();
  if (i < text.length) fail('Unexpected content after JSON document', i);
  return { entries, duplicates };
}
