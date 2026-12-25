import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JsonSyntaxError, parseJsonEntries } from '../src/json.js';

describe('parseJsonEntries', () => {
  it('flattens nested objects and arrays with accurate 1-based line/column positions', () => {
    const src = [
      '{',
      '  "title": "مرحبا",',
      '  "nested": {',
      '    "ok": true,',
      '    "items": ["أ", "ب"]',
      '  }',
      '}'
    ].join('\n');

    const { entries, duplicates } = parseJsonEntries(src);
    assert.equal(duplicates.length, 0);
    assert.deepEqual(
      entries.map((e) => [e.key, e.value, e.line, e.column]),
      [
        ['title', 'مرحبا', 2, 3],
        ['nested.ok', true, 4, 5],
        ['nested.items.0', 'أ', 5, 15],
        ['nested.items.1', 'ب', 5, 20]
      ]
    );
  });

  it('strips UTF-8 BOM and decodes unicode escapes', () => {
    const src = '\uFEFF{\n  "a": "hello \\u2068world\\u2069"\n}';
    const { entries } = parseJsonEntries(src);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.value, 'hello \u2068world\u2069');
    assert.equal(entries[0]?.line, 2);
  });

  it('reports duplicate keys at the same object level', () => {
    const src = '{\n  "a": "one",\n  "b": "two",\n  "a": "three"\n}';
    const { duplicates } = parseJsonEntries(src);
    assert.equal(duplicates.length, 1);
    assert.equal(duplicates[0]?.key, 'a');
    assert.equal(duplicates[0]?.line, 4);
  });

  it('throws JsonSyntaxError with line and column on malformed JSON', () => {
    assert.throws(
      () => parseJsonEntries('{\n  "a": "ok",\n  "b": \n}'),
      (err: unknown) => {
        assert.ok(err instanceof JsonSyntaxError);
        assert.equal(err.line, 4);
        return true;
      }
    );
  });
});
