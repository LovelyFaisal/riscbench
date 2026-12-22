// Minimal GDB/MI output parser.
// Handles result records (^done), async records (*stopped, =thread-...), and stream records (~"...").

function parseCString(s, i) {
  // s[i] === '"'
  let out = '';
  i++;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') {
      const n = s[i + 1];
      if (n === 'n') out += '\n';
      else if (n === 't') out += '\t';
      else if (n === 'r') out += '\r';
      else if (/[0-7]/.test(n)) {
        const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1))[0];
        out += String.fromCharCode(parseInt(oct, 8));
        i += oct.length + 1;
        continue;
      } else out += n;
      i += 2;
      continue;
    }
    if (c === '"') return { value: out, i: i + 1 };
    out += c;
    i++;
  }
  return { value: out, i };
}

function parseValue(s, i) {
  const c = s[i];
  if (c === '"') return parseCString(s, i);
  if (c === '{') {
    if (s[i + 1] === '}') return { value: {}, i: i + 2 };
    const r = parseResults(s, i + 1, '}');
    return { value: r.value, i: r.i + 1 };
  }
  if (c === '[') {
    const arr = [];
    i++;
    if (s[i] === ']') return { value: arr, i: i + 1 };
    while (i < s.length) {
      // list items are either values or key=value results
      if (s[i] === '"' || s[i] === '{' || s[i] === '[') {
        const v = parseValue(s, i);
        arr.push(v.value);
        i = v.i;
      } else {
        const eq = s.indexOf('=', i);
        const key = s.slice(i, eq);
        const v = parseValue(s, eq + 1);
        arr.push({ [key]: v.value });
        i = v.i;
      }
      if (s[i] === ',') i++;
      else if (s[i] === ']') return { value: arr, i: i + 1 };
      else break;
    }
    return { value: arr, i };
  }
  throw new Error(`MI parse error at ${i}: ${s.slice(i, i + 20)}`);
}

function parseResults(s, i, end) {
  const obj = {};
  while (i < s.length && s[i] !== end) {
    const eq = s.indexOf('=', i);
    const key = s.slice(i, eq);
    const v = parseValue(s, eq + 1);
    obj[key] = v.value;
    i = v.i;
    if (s[i] === ',') i++;
  }
  return { value: obj, i };
}

export function parseLine(line) {
  if (line === '(gdb)' || line === '(gdb) ') return { type: 'prompt' };
  const m = /^(\d*)([\^*=+~@&])(.*)$/.exec(line);
  if (!m) return { type: 'raw', text: line };
  const [, token, kind, rest] = m;
  if (kind === '~' || kind === '@' || kind === '&') {
    return { type: 'stream', kind, text: parseCString(rest, 0).value };
  }
  const comma = rest.indexOf(',');
  const cls = comma === -1 ? rest : rest.slice(0, comma);
  const results = comma === -1 ? {} : parseResults(rest, comma + 1, undefined).value;
  const type = kind === '^' ? 'result' : kind === '*' ? 'exec' : kind === '=' ? 'notify' : 'status';
  return { type, token: token ? Number(token) : null, cls, results };
}
