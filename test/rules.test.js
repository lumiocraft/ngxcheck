import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.js';
import { lint, summarize } from '../src/rules.js';

const rules = (config) => lint(parse(config, 'test.conf')).map((finding) => finding.rule);
const has = (config, rule) => rules(config).includes(rule);

test('a TLS listener without a certificate is an error', () => {
  assert.ok(has('http { server { listen 443 ssl; server_name a.com; } }', 'ssl-listener-without-cert'));
});

test('a certificate no listener uses is a warning', () => {
  const config = 'http { server { listen 80; server_name a.com; ssl_certificate /c.pem; ssl_certificate_key /k.pem; } }';
  assert.ok(has(config, 'cert-without-ssl-listen'));
});

test('a correct TLS server raises neither certificate rule', () => {
  const config = `http { server { listen 443 ssl; server_name a.com;
    ssl_certificate /c.pem; ssl_certificate_key /k.pem;
    location / { try_files $uri /index.html; } } }`;
  const found = rules(config);
  assert.ok(!found.includes('ssl-listener-without-cert'));
  assert.ok(!found.includes('cert-without-ssl-listen'));
});

test('deprecated TLS versions are an error', () => {
  assert.ok(has('http { ssl_protocols TLSv1.1 TLSv1.2; }', 'weak-tls-protocol'));
  assert.ok(!has('http { ssl_protocols TLSv1.2 TLSv1.3; }', 'weak-tls-protocol'));
});

test('proxy_pass without a Host header is a warning', () => {
  assert.ok(has('http { server { location / { proxy_pass http://127.0.0.1:3000; } } }', 'proxy-pass-without-host'));
  const withHost = `http { server { location / { proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host; } } }`;
  assert.ok(!has(withHost, 'proxy-pass-without-host'));
});

test('add_header in a location that inherits server headers is a warning', () => {
  const config = `http { server { add_header X-A 1;
    location /x { add_header X-B 2; } } }`;
  assert.ok(has(config, 'add-header-inheritance'));
});

test('proxy_pass inside if is an error', () => {
  const config = 'http { server { location / { if ($x) { proxy_pass http://a; } } } }';
  assert.ok(has(config, 'if-with-proxy-pass'));
});

test('duplicate locations and duplicate server names are warnings', () => {
  assert.ok(has('http { server { location /a { return 200; } location /a { return 204; } } }', 'duplicate-location'));
  const config = `http {
    server { listen 80; server_name a.com; }
    server { listen 80; server_name a.com; } }`;
  assert.ok(has(config, 'duplicate-server-name'));
});

test('a server that serves files without try_files gets a note', () => {
  assert.ok(has('http { server { location / { root /srv; } } }', 'location-without-try-files'));
});

test('findings are sorted by line and summarised by level', () => {
  const findings = lint(parse('http { ssl_protocols TLSv1;\nserver { listen 80; server_name a.com; } }', 't.conf'));
  const lines = findings.map((finding) => finding.line);
  // Findings that point at a line come first, ascending; config-wide ones last.
  const withLines = lines.filter((line) => line > 0);
  assert.deepEqual(withLines, [...withLines].sort((a, b) => a - b));
  assert.equal(lines[lines.length - 1], 0);
  const counts = summarize(findings);
  assert.equal(counts.error, 1);
  assert.equal(counts.error + counts.warning + counts.note, findings.length);
});
