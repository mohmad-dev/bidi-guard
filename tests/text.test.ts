import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FSI,
  LRE,
  LRI,
  LRM,
  PDF,
  PDI,
  RLO,
  checkBidi,
  checkDigitsInValue,
  classifyDigits,
  digitProfile,
  outlierClass
} from '../src/text.js';

describe('checkBidi', () => {
  it('passes clean Arabic text and properly balanced isolates', () => {
    assert.deepEqual(checkBidi('مرحبًا بكم في متجرنا'), []);
    assert.deepEqual(checkBidi(`مرحبًا بكم في ${FSI}Next.js${PDI} اليوم`), []);
    assert.deepEqual(checkBidi(`اتصل على ${LRI}+20 100 555 0199${PDI}`), []);
    assert.deepEqual(checkBidi(`اتصل على ${LRM}+20 100 555 0199`), []);
  });

  it('flags unbalanced isolate openers and stray PDI', () => {
    const missingClose = checkBidi(`باقة ${FSI}Pro Plan الآن`);
    assert.ok(missingClose.some((i) => i.ruleId === 'bidi/unbalanced-isolate'));

    const strayClose = checkBidi(`نص ${PDI} غير متوازن`);
    assert.ok(strayClose.some((i) => i.ruleId === 'bidi/unbalanced-isolate'));
  });

  it('flags unbalanced embedding/override characters and stray PDF', () => {
    const unclosed = checkBidi(`نص ${RLO}خطير`);
    assert.ok(unclosed.some((i) => i.ruleId === 'bidi/unbalanced-embedding'));

    const stray = checkBidi(`نص ${PDF} إضافي`);
    assert.ok(stray.some((i) => i.ruleId === 'bidi/unbalanced-embedding'));

    const balanced = checkBidi(`نص ${LRE}ABC${PDF} طبيعي`);
    assert.equal(balanced.filter((i) => i.ruleId === 'bidi/unbalanced-embedding').length, 0);
  });

  it('flags trailing ASCII punctuation after Latin/placeholder before Arabic', () => {
    const withPlaceholder = checkBidi('مرحبًا {name}! أهلاً بك');
    assert.ok(withPlaceholder.some((i) => i.ruleId === 'bidi/trailing-punct-after-ltr'));

    const withLatin = checkBidi('أهلاً في React! ابدأ الآن');
    assert.ok(withLatin.some((i) => i.ruleId === 'bidi/trailing-punct-after-ltr'));

    // With LRM after punctuation, no warning
    const guarded = checkBidi(`مرحبًا {name}!${LRM} أهلاً بك`);
    assert.equal(guarded.filter((i) => i.ruleId === 'bidi/trailing-punct-after-ltr').length, 0);
  });

  it('flags unisolated signed numbers in Arabic text', () => {
    const phone = checkBidi('اتصل على +20 100 555 0199');
    assert.ok(phone.some((i) => i.ruleId === 'bidi/unisolated-signed-number'));

    const discount = checkBidi('خصم -25% اليوم');
    assert.ok(discount.some((i) => i.ruleId === 'bidi/unisolated-signed-number'));
  });

  it('does not flag punctuation or signed numbers in pure English strings', () => {
    assert.deepEqual(checkBidi('Call +20 100 555 0199! Thanks.'), []);
  });
});

describe('digits checks', () => {
  it('ignores digits in placeholders, URLs, emails, and technical tokens', () => {
    const p = digitProfile('الرابط https://example.com/v2 ملف MP3 و {count} للمستخدم user99@test.com');
    assert.deepEqual(p, { latin: 0, arabicIndic: 0, extended: 0 });
  });

  it('flags mixed digit systems in a single string', () => {
    const issues = checkDigitsInValue('تم شحن 3 من أصل ٥ منتجات', 'ar');
    assert.ok(issues.some((i) => i.ruleId === 'digits/mixed-systems'));
  });

  it('flags Persian/Urdu digits in Arabic and Arabic-Indic digits in Persian', () => {
    const persianInAr = checkDigitsInValue('عدد الطلبات ۵', 'ar');
    assert.ok(persianInAr.some((i) => i.ruleId === 'digits/wrong-script'));

    const arInFa = checkDigitsInValue('تعداد سفارش‌ها ٥', 'fa');
    assert.ok(arInFa.some((i) => i.ruleId === 'digits/wrong-script'));
  });

  it('classifies digits and computes locale-wide outliers across modes', () => {
    assert.equal(classifyDigits('المجموع 150 جنيه', 'ar'), 'latin');
    assert.equal(classifyDigits('المجموع ١٥٠ جنيه', 'ar'), 'native');
    assert.equal(classifyDigits('المجموع 150 و ٥٠', 'ar'), 'mixed');
    assert.equal(classifyDigits('لا توجد أرقام', 'ar'), 'none');

    assert.equal(outlierClass({ latin: 5, native: 1 }, 'auto'), 'native');
    assert.equal(outlierClass({ latin: 1, native: 5 }, 'auto'), 'latin');
    assert.equal(outlierClass({ latin: 3, native: 3 }, 'auto'), undefined);
    assert.equal(outlierClass({ latin: 1, native: 5 }, 'latin'), 'native');
    assert.equal(outlierClass({ latin: 5, native: 1 }, 'native'), 'latin');
    assert.equal(outlierClass({ latin: 5, native: 1 }, 'any'), undefined);
  });
});
