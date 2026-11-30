#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { parse, ParseError } from '../src/parse.js';
import { lint, summarize } from '../src/rules.js';
import { formatFindings, formatSummary, exitCodeFor } from '../src/report.js';

const HELP = `nginx-lint - find the mistakes in an nginx configuration before a reload does

Usage
  nginx-lint <nginx.conf ...> [options]

Options
  --json               print every finding as JSON
  --fail-on <level>    error (default), warning, note or never
  --no-color           plain text, even on a TTY
  --quiet              only print the summary line
  --version            print the version
  --help               print this text

Checks TLS listeners without a certificate, certificates that no listener
uses, deprecated TLS versions, duplicate server names and locations,
proxy_pass without a Host header, add_header inheritance traps, proxy_pass
inside if, locations that serve files without try_files, and a few things
worth knowing (server_tokens, the default 1 MB body limit).

Exit codes
  0 nothing at or above the --fail-on level
  1 findings at that level
  2 a file could not be read or parsed
`;

function main(argv) {
  const options = { json: false, failOn: 'error', color: process.stdout.isTTY === true && !process.env.NO_COLOR, quiet: false };
  const files = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        process.stdout.write(HELP);
        return 0;
      case '-v':
      case '--version': {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        process.stdout.write(`${pkg.version}\n`);
        return 0;
      }
      case '--json':
        options.json = true;
        break;
      case '--no-color':
        options.color = false;
        break;
      case '--quiet':
        options.quiet = true;
        break;
      case '--fail-on': {
        const value = argv[++i];
        if (!['error', 'warning', 'note', 'never'].includes(value)) fail(`--fail-on needs error, warning, note or never, got "${value}"`);
        options.failOn = value;
        break;
      }
      default:
        if (arg.startsWith('-')) fail(`unknown option ${arg}`);
        files.push(arg);
    }
  }

  if (files.length === 0) fail('no configuration files given');

  const findings = [];
  const unreadable = [];
  let unparsable = 0;
  let checked = 0;

  for (const file of files) {
    let text;
    try {
      if (statSync(file).isDirectory()) {
        unreadable.push({ file, message: 'is a directory, pass the configuration file' });
        continue;
      }
      text = readFileSync(file, 'utf8');
    } catch (error) {
      unreadable.push({ file, message: error.message });
      continue;
    }
    checked += 1;
    try {
      findings.push(...lint(parse(text, file), options));
    } catch (error) {
      if (error instanceof ParseError) {
        unparsable += 1;
        findings.push({ level: 'error', rule: 'parse-error', line: error.line, file, message: error.message });
      } else {
        throw error;
      }
    }
  }

  for (const item of unreadable) process.stderr.write(`nginx-lint: ${item.file}: ${item.message}\n`);

  const counts = summarize(findings);
  // A file that could not be read or parsed is not a lint result: exit 2 so CI
  // can tell "could not analyse" from "found problems".
  const code = unreadable.length > 0 || unparsable > 0 ? 2 : exitCodeFor(counts, options.failOn);

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ filesChecked: checked, counts, exitCode: code, findings }, null, 2)}\n`);
    return code;
  }

  const lines = ['nginx-lint 0.1.0'];
  if (findings.length > 0 && !options.quiet) {
    lines.push('');
    lines.push(formatFindings(findings, options));
  }
  lines.push('');
  lines.push(formatSummary(counts, checked));
  process.stdout.write(`${lines.join('\n')}\n`);
  return code;
}

function fail(message) {
  process.stderr.write(`nginx-lint: ${message}\n\n${HELP}`);
  process.exit(64);
}

process.exitCode = main(process.argv.slice(2));
