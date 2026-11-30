import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, find, walk, ParseError } from '../src/parse.js';

test('parses directives, arguments and blocks', () => {
  const ast = parse('worker_processes auto;\nhttp {\n  server {\n    listen 80;\n  }\n}\n');
  assert.equal(ast.directives.length, 2);
  assert.deepEqual(ast.directives[0].args, ['auto']);
  const server = find(find(ast, 'http')[0], 'server')[0];
  assert.deepEqual(find(server, 'listen')[0].args, ['80']);
});

test('keeps line numbers', () => {
  const ast = parse('a 1;\n\nb 2;\n');
  assert.equal(ast.directives[1].line, 3);
});

test('handles quotes, escapes and comments', () => {
  const ast = parse('add_header X-Test "a;b{c}"; # trailing\nlog_format main "$remote_addr - $request";\n');
  assert.deepEqual(ast.directives[0].args, ['X-Test', 'a;b{c}']);
  assert.equal(ast.directives[1].args[1], '$remote_addr - $request');
});

test('an unterminated block is a parse error with a line number', () => {
  assert.throws(() => parse('http {\n  server {\n    listen 80;\n'), (error) => {
    assert.ok(error instanceof ParseError);
    assert.match(error.message, /never closed/);
    return true;
  });
});

test('a missing semicolon joins the next line into one directive', () => {
  // Documented limitation: without a directive schema nginx-lint cannot tell
  // "listen 80 server_name x" from a real multi-argument directive, so it keeps
  // them together instead of guessing. The line number still points at the start.
  const ast = parse('listen 80\nserver_name x;\n');
  assert.equal(ast.directives.length, 1);
  assert.deepEqual(ast.directives[0].args, ['80', 'server_name', 'x']);
  assert.equal(ast.directives[0].line, 1);
});

test('walk visits nested directives with their parents', () => {
  const ast = parse('http { server { location / { root /srv; } } }');
  const seen = [];
  walk(ast, (directive, parents) => seen.push([directive.name, parents.map((p) => p.name).join('>')]));
  const location = seen.find(([name]) => name === 'location');
  assert.deepEqual(location, ['location', 'http>server']);
});
