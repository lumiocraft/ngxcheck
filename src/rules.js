// Each rule looks at the parsed configuration and returns findings.
// Levels: error (this breaks or endangers the server), warning (a real problem
// waiting to happen), note (worth knowing, not wrong).

import { find, walk } from './parse.js';

const MODIFIERS = new Set(['=', '~', '~*', '^~']);

function listenPorts(server) {
  const ports = [];
  for (const directive of find(server, 'listen')) {
    const first = directive.args[0] || '80';
    const port = first.includes(':') ? first.slice(first.lastIndexOf(':') + 1) : first;
    ports.push({ port, ssl: directive.args.includes('ssl') || port === '443', line: directive.line });
  }
  if (ports.length === 0) ports.push({ port: '80', ssl: false, line: server.line });
  return ports;
}

function locationKey(location) {
  const args = [...location.args];
  let modifier = '';
  if (args.length > 1 && MODIFIERS.has(args[0])) modifier = args.shift();
  return `${modifier} ${args.join(' ')}`;
}

export function lint(ast, options = {}) {
  const findings = [];
  const add = (level, rule, directive, message) =>
    findings.push({ level, rule, line: directive?.line ?? 0, file: directive?.file ?? ast.file, message });

  const httpBlocks = find(ast, 'http');
  const servers = [];
  for (const http of httpBlocks) servers.push(...find(http, 'server'));
  // A config without an http block can still hold servers (conf.d fragments).
  if (servers.length === 0) servers.push(...find(ast, 'server'));

  for (const server of servers) {
    const ports = listenPorts(server);
    const certs = find(server, 'ssl_certificate');
    const sslPort = ports.find((port) => port.ssl);

    if (sslPort && certs.length === 0) {
      add('error', 'ssl-listener-without-cert', sslPort, `this server listens for TLS on ${sslPort.port} but has no ssl_certificate, so it cannot serve HTTPS`);
    }
    if (!sslPort && certs.length > 0) {
      add('warning', 'cert-without-ssl-listen', certs[0], 'ssl_certificate is set but no listen line has the ssl flag, so the certificate is never used');
    }

    const locations = find(server, 'location');
    const seen = new Map();
    for (const location of locations) {
      const key = locationKey(location);
      if (seen.has(key)) {
        add('warning', 'duplicate-location', location, `location "${key}" is defined twice in the same server; nginx uses the first match and the second never runs`);
      } else {
        seen.set(key, location);
      }

      const nested = find(location, 'if');
      for (const block of nested) {
        if (find(block, 'proxy_pass').length > 0) {
          add('error', 'if-with-proxy-pass', block, 'proxy_pass inside if is unsafe: the if block runs before the request is matched, which is the documented cause of hard-to-reproduce bugs');
        }
      }

      const serverHeaders = find(server, 'add_header');
      const locationHeaders = find(location, 'add_header');
      if (serverHeaders.length > 0 && locationHeaders.length > 0) {
        add('warning', 'add-header-inheritance', locationHeaders[0], 'add_header in a location replaces every add_header inherited from the server; repeat the server ones here if you still want them');
      }

      const proxies = find(location, 'proxy_pass');
      if (proxies.length > 0) {
        const hostHeader = find(location, 'proxy_set_header').some((directive) => directive.args[0] === 'Host');
        if (!hostHeader) {
          add('warning', 'proxy-pass-without-host', proxies[0], 'proxy_pass without proxy_set_header Host sends the upstream address as Host, which breaks name-based virtual hosts and cookie domains');
        }
      }

      const servesFiles = find(location, 'root').length + find(location, 'alias').length > 0;
      if (servesFiles && proxies.length === 0 && find(location, 'try_files').length === 0) {
        add('note', 'location-without-try-files', location, 'this location serves files but has no try_files, so a missing file returns a bare nginx 404 instead of your error page');
      }
    }
  }

  const protocols = [];
  walk(ast, (directive) => {
    if (directive.name === 'ssl_protocols') protocols.push(directive);
  });
  for (const directive of protocols) {
    const weak = directive.args.filter((value) => value === 'TLSv1' || value === 'TLSv1.1' || value === 'SSLv3');
    if (weak.length > 0) {
      add('error', 'weak-tls-protocol', directive, `${weak.join(', ')} ${weak.length === 1 ? 'is' : 'are'} deprecated and rejected by current browsers; keep TLSv1.2 and TLSv1.3`);
    }
  }

  // Same server_name on the same port in one http block: the first server wins
  // and the second is unreachable for that name.
  for (const http of httpBlocks) {
    const byName = new Map();
    for (const server of find(http, 'server')) {
      const ports = listenPorts(server).map((port) => port.port).join(',');
      for (const directive of find(server, 'server_name')) {
        for (const name of directive.args) {
          if (name === '_' || name.startsWith('~')) continue;
          const key = `${ports}|${name}`;
          if (byName.has(key)) {
            add('warning', 'duplicate-server-name', directive, `server_name ${name} on port ${ports} is already served by the server at line ${byName.get(key)}; requests for it will never reach this block`);
          } else {
            byName.set(key, directive.line);
          }
        }
      }
    }
  }

  const tokensOff = [];
  walk(ast, (directive) => {
    if (directive.name === 'server_tokens' && directive.args[0] === 'off') tokensOff.push(directive);
  });
  if (tokensOff.length === 0 && (options.serverTokensNote ?? true)) {
    add('note', 'server-tokens-on', null, 'no server_tokens off anywhere: nginx advertises its exact version on every error page');
  }

  const hasProxy = [];
  walk(ast, (directive) => {
    if (directive.name === 'proxy_pass') hasProxy.push(directive);
  });
  const bodySize = [];
  walk(ast, (directive) => {
    if (directive.name === 'client_max_body_size') bodySize.push(directive);
  });
  if (hasProxy.length > 0 && bodySize.length === 0) {
    add('note', 'default-body-limit', hasProxy[0], 'proxy_pass is used but client_max_body_size is never set, so uploads over 1 MB are rejected with a 413');
  }

  // A finding with no line (a config-wide note) goes last so the reader sees the
  // problems that point at a specific line first.
  return findings.sort((a, b) => (a.line || Infinity) - (b.line || Infinity) || a.rule.localeCompare(b.rule));
}

export function summarize(findings) {
  const counts = { error: 0, warning: 0, note: 0 };
  for (const finding of findings) counts[finding.level] += 1;
  return counts;
}
