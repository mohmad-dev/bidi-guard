import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  coveredCategories,
  extractIcuPlurals,
  hasExplicitLaravelSelectors,
  laravelPipeSegments,
  missingCategories,
  splitPluralSuffix
} from '../src/plural.js';

describe('plural helpers', () => {
  it('extracts top-level and nested ICU plural expressions', () => {
    const msg =
      '{gender, select, female {{count, plural, zero {لا رسائل} one {رسالة} two {رسالتان} few {# رسائل} many {# رسالة} other {# رسالة}}} other {{count, plural, one {#} other {#}}}}';
    const found = extractIcuPlurals(msg);
    assert.equal(found.length, 2);
    assert.deepEqual(missingCategories(coveredCategories(found[0]!.selectors), 'ar'), []);
    assert.deepEqual(missingCategories(coveredCategories(found[1]!.selectors), 'ar'), [
      'zero',
      'two',
      'few',
      'many'
    ]);
  });

  it('treats =0, =1, =2 as covering zero, one, two', () => {
    const cov = coveredCategories(['=0', '=1', '=2', 'few', 'many', 'other']);
    assert.deepEqual(missingCategories(cov, 'ar'), []);
  });

  it('supports Hebrew and Persian/Urdu CLDR categories', () => {
    assert.deepEqual(missingCategories(coveredCategories(['one', 'other']), 'he'), ['two']);
    assert.deepEqual(missingCategories(coveredCategories(['one', 'other']), 'fa'), []);
  });

  it('splits i18next plural suffix keys cleanly', () => {
    assert.deepEqual(splitPluralSuffix('cart.items_few'), { stem: 'cart.items', category: 'few' });
    assert.equal(splitPluralSuffix('cart.items'), undefined);
    assert.equal(splitPluralSuffix('_one'), undefined);
  });

  it('parses Laravel pipe plural strings and detects explicit selectors', () => {
    const simple = laravelPipeSegments('عنصر واحد | عناصر');
    assert.deepEqual(simple, ['عنصر واحد', 'عناصر']);
    assert.equal(hasExplicitLaravelSelectors(simple!), false);

    const explicit = laravelPipeSegments('{0} لا عناصر | {1} عنصر | [2,*] :count عناصر');
    assert.equal(hasExplicitLaravelSelectors(explicit!), true);
  });
});
