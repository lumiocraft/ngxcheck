import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = new URL('../bin/nginx-lint.js', import.meta.url).pathname;
const run = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('a clean file exits 0 and says so', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nginxlint-'));
  const file = join(dir, 'ok.conf');
  writeFileSync(file, 'http { server_tokens off; server { listen 443 ssl; server_name a.com;\nssl_certificate /c.pem; ssl_certificate_key /k.pem;\nlocation / { try_files $uri /index.html; } } }');
  const result = run([file, '--no-color']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /no findings/);
  rmSync(dir, { recursive: true, force: true });
});

test('findings at the fail level exit 1 and --json carries them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nginxlint-'));
  const file = join(dir, 'bad.conf');
  writeFileSync(file, 'http { ssl_protocols TLSv1; }');
  const text = run([file, '--no-color']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /weak-tls-protocol/);

  const json = run([file, '--json']);
  assert.equal(json.status, 1);
  const payload = JSON.parse(json.stdout);
  assert.ok(payload.findings.some((finding) => finding.rule === 'weak-tls-protocol'));
  assert.equal(payload.counts.error, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('--fail-on warning also fails on warnings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nginxlint-'));
  const file = join(dir, 'warn.conf');
  writeFileSync(file, 'http { server_tokens off; server { location / { proxy_pass http://127.0.0.1:3000; } } }');
  assert.equal(run([file, '--no-color']).status, 0);
  assert.equal(run([file, '--no-color', '--fail-on', 'warning']).status, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('an unparsable file exits 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nginxlint-'));
  const file = join(dir, 'broken.conf');
  writeFileSync(file, 'http { server { listen 80;');
  const result = run([file, '--no-color']);
  assert.equal(result.status, 2);
  assert.match(result.stdout, /parse-error/);
  rmSync(dir, { recursive: true, force: true });
});

test('a missing file is reported and exits 2', () => {
  const result = run(['/nope/nginx.conf']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /nginx-lint:/);
});

test('bad usage exits 64', () => {
  assert.equal(run([]).status, 64);
  assert.equal(run(['x.conf', '--fail-on', 'sometimes']).status, 64);
});
