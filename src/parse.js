// A small nginx configuration parser: directives, arguments and nested blocks.
// It keeps line numbers so every finding can point at the line that caused it.

export class ParseError extends Error {
  constructor(message, line) {
    super(`${message} (line ${line})`);
    this.line = line;
  }
}

export function tokenize(text) {
  const tokens = [];
  let line = 1;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      continue;
    }
    if (ch === '#') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === ';' || ch === '{' || ch === '}') {
      tokens.push({ type: ch, line });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      i += 1;
      let value = '';
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\' && i + 1 < text.length) {
          value += text[i + 1];
          i += 2;
          continue;
        }
        if (text[i] === '\n') line += 1;
        value += text[i];
        i += 1;
      }
      if (i >= text.length) throw new ParseError('unterminated quoted string', startLine);
      i += 1;
      tokens.push({ type: 'word', value, line: startLine });
      continue;
    }
    let value = '';
    const startLine = line;
    while (i < text.length && !' \t\r\n;{}#'.includes(text[i])) {
      value += text[i];
      i += 1;
    }
    tokens.push({ type: 'word', value, line: startLine });
  }
  return tokens;
}

export function parse(text, file = '<input>') {
  const tokens = tokenize(text);
  let index = 0;

  function parseBlock(name, args, line) {
    const directives = [];
    while (index < tokens.length) {
      const token = tokens[index];
      if (token.type === '}') {
        index += 1;
        return { name, args, line, file, directives };
      }
      if (token.type === 'word') {
        const words = [];
        const directiveLine = token.line;
        while (index < tokens.length && tokens[index].type === 'word') {
          words.push(tokens[index].value);
          index += 1;
        }
        const next = tokens[index];
        if (!next) throw new ParseError(`"${words.join(' ')}" is not terminated with ; or {`, directiveLine);
        if (next.type === ';') {
          index += 1;
          directives.push({ name: words[0], args: words.slice(1), line: directiveLine, file, directives: null });
          continue;
        }
        if (next.type === '{') {
          index += 1;
          directives.push(parseBlock(words[0], words.slice(1), directiveLine));
          continue;
        }
        throw new ParseError(`unexpected "${next.type}" after "${words.join(' ')}"`, next.line);
      }
      throw new ParseError(`unexpected "${token.type}"`, token.line);
    }
    if (name === null) return { name: null, args: [], line: 0, file, directives };
    throw new ParseError(`block "${name}" is never closed`, line);
  }

  const root = parseBlock(null, [], 0);
  if (index < tokens.length) throw new ParseError('unexpected "}" at the end of the file', tokens[index].line);
  return root;
}

export function walk(block, visit, parents = []) {
  for (const directive of block.directives) {
    visit(directive, parents);
    if (directive.directives) walk(directive, visit, [...parents, directive]);
  }
}

export function find(block, name) {
  return block.directives.filter((directive) => directive.name === name);
}

export function findDeep(block, name) {
  const out = [];
  walk(block, (directive) => {
    if (directive.name === name) out.push(directive);
  });
  return out;
}
