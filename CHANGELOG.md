# Changelog

## 0.1.0

First release.

- Parser for nginx configuration files with line numbers, quoted strings, comments and nested blocks.
- Twelve rules covering TLS setup, duplicate server names and locations, proxy headers, `add_header` inheritance, `proxy_pass` inside `if`, `try_files`, `server_tokens` and the default body limit.
- `--json`, `--fail-on error|warning|note|never`, `--quiet`, `--no-color`.
- Exit codes 0/1/2/64 for CI.
- Checked against the HTML5 Boilerplate nginx.conf: one note, nothing else.
