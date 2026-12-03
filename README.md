# ngxcheck

Find the mistakes in an nginx configuration before a reload does.

`ngxcheck` reads a configuration the way nginx does, then reports the things that break a site quietly: a TLS listener with no certificate, a certificate no listener uses, TLS 1.0 still enabled, two `server` blocks claiming the same name, `proxy_pass` without a `Host` header, `add_header` in a location silently dropping the security headers set on the server, `proxy_pass` inside `if`, a location that serves files without `try_files`.

**1. The problem: a config that passes `nginx -t`** (`examples/nginx.conf`, flagged lines in red)

![examples/nginx.conf with the lines ngxcheck flags marked](docs/1-input.png)

**2. Run it**

![ngxcheck output: 2 errors, 4 warnings, 3 notes](docs/2-run.png)

**3. Use the result in CI** (exit code 1 on errors, `--json` for scripts, `--fail-on never` to only report)

![ngxcheck --quiet, --json and --fail-on never](docs/3-result.png)

The screenshots are terminal output of the real commands, rendered to PNG.

The config in the first screenshot is `examples/nginx.conf` in this repo: a two-server site with the mistakes people actually ship. The tool is a static analyser, so it needs no nginx binary, no root and no network.

## Start here

1. Install it, or run it with `npx` and skip the install:

   ```sh
   npm install -g github:lumiocraft/ngxcheck
   ```

2. Check a config:

   ```sh
   ngxcheck /etc/nginx/nginx.conf
   ```

3. It prints each finding with file, line and rule. `--fail-on warning` turns it into a CI gate; [Use](#use) has the rest.

## Why

The usual way to catch these is `nginx -t`, which only tells you the file parses, and a security scanner, which only looks for the dangerous cases. Neither tells you that your `location /admin/` block dropped the `X-Frame-Options` header from the server block, or that your second `server_name example.com` can never be reached.

Real output on a production-grade config: the HTML5 Boilerplate `nginx.conf` (192 lines) comes back with one note and nothing else, which is what a well-maintained config should look like. The example config in this repo gets 2 errors, 4 warnings and 3 notes.

## Install

```sh
npx github:lumiocraft/ngxcheck /etc/nginx/nginx.conf
# or install it globally
npm install -g github:lumiocraft/ngxcheck
```

Node 18 or newer. No dependencies.

## Use

```sh
ngxcheck /etc/nginx/nginx.conf
ngxcheck nginx.conf conf.d/*.conf
ngxcheck nginx.conf --fail-on warning    # CI gate
ngxcheck nginx.conf --json               # for scripts
```

| Option | Meaning |
| --- | --- |
| `--json` | every finding as JSON, with file, line, rule and message |
| `--fail-on <level>` | `error` (default), `warning`, `note` or `never` |
| `--no-color` | plain text, even on a TTY |
| `--quiet` | only the summary line |

Exit codes: `0` nothing at or above the fail level, `1` findings at that level, `2` a file could not be read or parsed, `64` bad usage.

## Rules

| Rule | Level | What it catches |
| --- | --- | --- |
| `ssl-listener-without-cert` | error | `listen 443 ssl` in a server with no `ssl_certificate` |
| `cert-without-ssl-listen` | warning | a certificate that no listener uses |
| `weak-tls-protocol` | error | `TLSv1`, `TLSv1.1` or `SSLv3` in `ssl_protocols` |
| `duplicate-server-name` | warning | the same `server_name` on the same port twice; the second is unreachable |
| `duplicate-location` | warning | the same `location` twice in one server |
| `proxy-pass-without-host` | warning | `proxy_pass` without `proxy_set_header Host` |
| `add-header-inheritance` | warning | `add_header` in a location, which replaces the ones inherited from the server |
| `if-with-proxy-pass` | error | `proxy_pass` inside `if` |
| `location-without-try-files` | note | a location that serves files but has no `try_files` |
| `server-tokens-on` | note | no `server_tokens off` anywhere |
| `default-body-limit` | note | `proxy_pass` with no `client_max_body_size`, so uploads over 1 MB get a 413 |
| `parse-error` | error | a block that is never closed, an unterminated quote, a directive with no `;` or `{` |

## What it does not do

- It does not test your configuration against the nginx binary. `nginx -t` is still the authority on whether nginx accepts the file.
- It does not resolve `include` paths, so a fragment included from another file is checked only if you pass that file too.
- It does not check upstream health, DNS or certificates on disk.
- It is not a replacement for [gixy](https://github.com/yandex/gixy) for deep SSRF and request-smuggling analysis.

The parser is deliberately simple: a missing `;` joins the following directive into the same one rather than guessing, which is why a `parse-error` points at the line where the unclosed block or quote started.

## Development

```sh
git clone https://github.com/lumiocraft/ngxcheck
cd ngxcheck
npm test
```

22 tests: the parser (quotes, escapes, comments, line numbers, unclosed blocks), every rule on a minimal config that should and should not trigger it, and the CLI (exit codes, `--json`, `--fail-on`, unreadable files).

MIT licensed.

---

Made by Lumiocraft - https://github.com/lumiocraft
