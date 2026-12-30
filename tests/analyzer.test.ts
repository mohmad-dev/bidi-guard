import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyze } from '../src/analyzer.js';
import { ConfigError, DEFAULT_CONFIG, mergeConfig } from '../src/config.js';

function makeProject(files: Record<string, string>): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'bidi-guard-test-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe('analyze() integration', () => {
  it('passes a clean Arabic/English project with 100% coverage and zero findings', () => {
    const proj = makeProject({
      'messages/en.json': JSON.stringify({
        greeting: 'Hello {name}',
        items_one: '{count} item',
        items_other: '{count} items',
        otp: 'OTP',
        docsUrl: 'https://example.com/docs'
      }),
      'messages/ar.json': JSON.stringify({
        greeting: 'مرحبًا {name}',
        items_zero: 'لا توجد عناصر',
        items_one: 'عنصر واحد',
        items_two: 'عنصران',
        items_few: '{count} عناصر',
        items_many: '{count} عنصرًا',
        items_other: '{count} عنصر',
        otp: 'OTP',
        docsUrl: 'https://example.com/docs'
      }),
      'src/App.tsx': 'export function App({ t }: { t: (k: string) => string }) { return <h1>{t("greeting")}</h1>; }'
    });
    try {
      const report = analyze(proj.dir);
      assert.deepEqual(report.findings, []);
      assert.equal(report.locales[0]?.coverage, 100);
      assert.equal(report.summary.localePairs, 1);
      assert.equal(report.summary.sourceFiles, 1);
    } finally {
      proj.cleanup();
    }
  });

  it('discovers Jinja2 template suffixes in a normal project', () => {
    const proj = makeProject({
      'messages/en.json': JSON.stringify({ title: 'Title' }),
      'messages/ar.json': JSON.stringify({ title: 'عنوان' }),
      'templates/a.jinja': '<p>Visible copy</p>',
      'templates/b.jinja2': '<p>مرحبا</p>',
      'templates/c.j2': '<p>{{ _("عنوان") }}</p>',
      'tests/ignored.j2': '<p>Ignored fixture</p>'
    });
    try {
      const report = analyze(proj.dir);
      assert.equal(report.summary.sourceFiles, 3);
      assert.deepEqual(report.findings.map((f) => [f.file, f.ruleId, f.line, f.column]), [
        ['templates/a.jinja', 'source/hardcoded-text', 1, 4],
        ['templates/b.jinja2', 'source/hardcoded-arabic', 1, 4]
      ]);
    } finally {
      proj.cleanup();
    }
  });

  it('detects missing, extra, empty, untranslated keys, and missing i18next plural forms', () => {
    const proj = makeProject({
      'locales/en/common.json': JSON.stringify({
        save: 'Save changes',
        cancel: 'Cancel',
        empty: 'Non-empty',
        untranslated: 'Billing Settings',
        files_one: '{count} file',
        files_other: '{count} files'
      }),
      'locales/ar/common.json': JSON.stringify({
        save: 'حفظ التغييرات',
        empty: '   ',
        untranslated: 'Billing Settings',
        staleKey: 'مفتاح قديم',
        files_one: 'ملف واحد',
        files_other: '{count} ملفات'
      })
    });
    try {
      const report = analyze(proj.dir, { src: false });
      const ids = report.findings.map((f) => `${f.ruleId}:${f.key}`);
      assert.ok(ids.includes('locale/missing-key:common:cancel'));
      assert.ok(ids.includes('locale/empty-value:common:empty'));
      assert.ok(ids.includes('locale/untranslated-value:common:untranslated'));
      assert.ok(ids.includes('locale/extra-key:common:staleKey'));
      assert.ok(ids.includes('plural/missing-forms:common:files'));
    } finally {
      proj.cleanup();
    }
  });

  it('reports missing target locale file when base namespace exists', () => {
    const proj = makeProject({
      'locales/en/billing.json': JSON.stringify({ invoice: 'Invoice', total: 'Total' })
    });
    try {
      const report = analyze(proj.dir, { src: false });
      assert.equal(report.findings.length, 2);
      assert.ok(report.findings.every((f) => f.ruleId === 'locale/missing-key'));
      assert.equal(report.findings[0]?.file, 'locales/ar/billing.json');
      assert.equal(report.locales[0]?.coverage, 0);
    } finally {
      proj.cleanup();
    }
  });

  it('detects locale-wide digit inconsistency in auto and explicit modes', () => {
    const proj = makeProject({
      'messages/en.json': JSON.stringify({ a: '1 item', b: '2 items', c: '3 items', d: '4 items' }),
      'messages/ar.json': JSON.stringify({
        a: 'الطلب 1',
        b: 'الطلب 2',
        c: 'الطلب 3',
        d: 'الطلب ٤'
      })
    });
    try {
      const autoReport = analyze(proj.dir, { src: false, digits: 'auto' });
      const hits = autoReport.findings.filter((f) => f.ruleId === 'digits/inconsistent-locale');
      assert.equal(hits.length, 1);
      assert.equal(hits[0]?.key, 'd');

      const nativeReport = analyze(proj.dir, { src: false, digits: 'native' });
      assert.equal(
        nativeReport.findings.filter((f) => f.ruleId === 'digits/inconsistent-locale').length,
        3
      );

      const anyReport = analyze(proj.dir, { src: false, digits: 'any' });
      assert.equal(
        anyReport.findings.filter((f) => f.ruleId === 'digits/inconsistent-locale').length,
        0
      );
    } finally {
      proj.cleanup();
    }
  });

  it('detects Laravel pipe-syntax plural with too few Arabic forms', () => {
    const proj = makeProject({
      'lang/en.json': JSON.stringify({ notifications: 'One notification|:count notifications' }),
      'lang/ar.json': JSON.stringify({ notifications: 'إشعار واحد|:count إشعارات' })
    });
    try {
      const report = analyze(proj.dir, { src: false });
      assert.ok(report.findings.some((f) => f.ruleId === 'plural/missing-forms' && f.key === 'notifications'));
    } finally {
      proj.cleanup();
    }
  });

  it('handles invalid JSON and duplicate keys gracefully and respects config rules/ignoreKeys', () => {
    const proj = makeProject({
      'bidi-guard.config.json': JSON.stringify({
        ignoreKeys: ['ignored.*'],
        rules: { 'locale/extra-key': 'off' }
      }),
      'messages/en.json': '{\n  "ok": "Ok",\n  "ignored": { "x": "X" }\n}',
      'messages/ar.json': '{\n  "ok": "حسناً",\n  "ok": "تم",\n  "extra": "زائد"\n}',
      'broken/ar.json': '{ "bad": '
    });
    try {
      const report = analyze(proj.dir, { src: false });
      assert.ok(report.findings.some((f) => f.ruleId === 'locale/duplicate-key' && f.key === 'ok'));
      assert.ok(report.findings.some((f) => f.ruleId === 'locale/invalid-json' && f.file === 'broken/ar.json'));
      assert.equal(report.findings.some((f) => f.ruleId === 'locale/extra-key'), false);
      assert.equal(report.findings.some((f) => f.key === 'ignored.x'), false);
    } finally {
      proj.cleanup();
    }
  });

  it('matches regional locale tags like ar-EG against configured target ar', () => {
    const proj = makeProject({
      'messages/en-US.json': JSON.stringify({ hi: 'Hello', bye: 'Goodbye' }),
      'messages/ar-EG.json': JSON.stringify({ hi: 'أهلاً' })
    });
    try {
      const report = analyze(proj.dir, { src: false });
      assert.equal(report.summary.localePairs, 1);
      assert.ok(report.findings.some((f) => f.ruleId === 'locale/missing-key' && f.key === 'bye'));
    } finally {
      proj.cleanup();
    }
  });
});

describe('config prototype-lookup safety', () => {
  it('rejects inherited Object.prototype names as unknown rules', () => {
    for (const id of ['constructor', 'toString', '__proto__']) {
      assert.throws(
        () => mergeConfig(DEFAULT_CONFIG, { rules: { [id]: 'off' } }),
        ConfigError,
      );
    }
  });
});
