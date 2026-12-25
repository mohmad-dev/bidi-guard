import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli } from '../src/cli.js';
import type { Report } from '../src/types.js';

const DEMO_DIR = resolve('examples/demo');

describe('CLI', () => {
  it('prints version and help with exit code 0', () => {
    const ver = runCli(['--version'], false);
    assert.equal(ver.exitCode, 0);
    assert.match(ver.stdout.trim(), /^\d+\.\d+\.\d+/);

    const help = runCli(['--help'], false);
    assert.equal(help.exitCode, 0);
    assert.match(help.stdout, /Usage:/);
  });

  it('fails examples/demo with exit code 1 and reports all key categories', () => {
    const res = runCli([DEMO_DIR, '--no-color'], false);
    assert.equal(res.exitCode, 1);
    assert.match(res.stdout, /locale\/missing-key/);
    assert.match(res.stdout, /locale\/extra-key/);
    assert.match(res.stdout, /locale\/untranslated-value/);
    assert.match(res.stdout, /bidi\/unbalanced-isolate/);
    assert.match(res.stdout, /bidi\/trailing-punct-after-ltr/);
    assert.match(res.stdout, /bidi\/unisolated-signed-number/);
    assert.match(res.stdout, /digits\/mixed-systems/);
    assert.match(res.stdout, /plural\/missing-forms/);
    assert.match(res.stdout, /source\/hardcoded-arabic/);
    assert.match(res.stdout, /source\/hardcoded-text/);
  });

  it('supports json, github, and sarif output formats and --fail-on never', () => {
    const jsonRes = runCli([DEMO_DIR, '--format', 'json', '--fail-on', 'never'], false);
    assert.equal(jsonRes.exitCode, 0);
    const parsed = JSON.parse(jsonRes.stdout) as Report;
    assert.ok(parsed.summary.errors > 0);
    assert.ok(parsed.summary.warnings > 0);

    const ghRes = runCli([DEMO_DIR, '-f', 'github'], false);
    assert.equal(ghRes.exitCode, 1);
    assert.match(ghRes.stdout, /^::(error|warning) file=/m);

    const sarifRes = runCli([DEMO_DIR, '-f', 'sarif'], false);
    assert.equal(sarifRes.exitCode, 1);
    const sarif = JSON.parse(sarifRes.stdout) as { version: string; runs: Array<{ results: unknown[] }> };
    assert.equal(sarif.version, '2.1.0');
    assert.ok((sarif.runs[0]?.results.length ?? 0) > 0);
  });

  it('creates bidi-guard.config.json via --init and refuses to overwrite it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bidi-guard-init-'));
    try {
      const first = runCli([dir, '--init'], false);
      assert.equal(first.exitCode, 0);
      assert.ok(existsSync(join(dir, 'bidi-guard.config.json')));

      const second = runCli([dir, '--init'], false);
      assert.equal(second.exitCode, 2);
      assert.match(second.stderr, /already exists/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('respects failOn: "warn" from config file and returns exit 2 on invalid args', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bidi-guard-warn-'));
    try {
      writeFileSync(join(dir, 'bidi-guard.config.json'), JSON.stringify({ failOn: 'warn', src: false }));
      writeFileSync(join(dir, 'en.json'), JSON.stringify({ a: 'Hello' }));
      writeFileSync(join(dir, 'ar.json'), JSON.stringify({ a: 'أهلاً', extra: 'زائد' }));
      const res = runCli([dir, '--no-color'], false);
      assert.equal(res.exitCode, 1);
      assert.match(res.stdout, /locale\/extra-key/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const bad = runCli(['--unknown-flag'], false);
    assert.equal(bad.exitCode, 2);
    assert.match(bad.stderr, /Unknown option/);

    const missing = runCli(['./does-not-exist-bidi-guard'], false);
    assert.equal(missing.exitCode, 2);
    void readFileSync;
  });
});
