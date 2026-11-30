// Connector: RTF.

// ---------- RTF ----------
function rtfToText(s) {
  let out = ''; const stack = []; let skip = false; let i = 0; let uc = 1;
  const SKIP_DEST = /^(fonttbl|colortbl|stylesheet|info|pict|object|themedata|datastore|latentstyles|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|mmathPr|header|footer)$/;
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { stack.push(skip); i++; if (s.startsWith('\\*', i)) skip = true; continue; }
    if (c === '}') { skip = stack.pop() || false; i++; continue; }
    if (c === '\\') {
      const n = s[i + 1];
      if (n === '\'' ) { if (!skip) out += new TextDecoder('windows-1252').decode(new Uint8Array([parseInt(s.substr(i + 2, 2), 16)])); i += 4; continue; }
      if (n === '\\' || n === '{' || n === '}') { if (!skip) out += n; i += 2; continue; }
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(s.slice(i + 1, i + 40));
      if (!m) { i += 2; continue; }
      const word = m[1]; i += 1 + m[0].length;
      if (SKIP_DEST.test(word)) { skip = true; continue; }
      if (skip) continue;
      if (word === 'par' || word === 'line' || word === 'row' || word === 'sect' || word === 'page') out += '\n';
      else if (word === 'tab' || word === 'cell') out += ' | ';
      else if (word === 'uc') uc = +m[2] || 1;
      else if (word === 'u') { let code = +m[2]; if (code < 0) code += 65536; out += String.fromCharCode(code); i += uc; }
      continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (!skip) out += c;
    i++;
  }
  return out;
}

export { rtfToText };
