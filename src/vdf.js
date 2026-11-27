'use strict';
// Parser for Valve's text KeyValues format (libraryfolders.vdf, appmanifest_*.acf, localconfig.vdf ...).

function parseVdf(text) {
  let i = 0;
  const n = text.length;

  const skip = () => {
    while (i < n) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\ufeff') i++;
      else if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; }
      else break;
    }
  };

  const token = () => {
    if (text[i] === '"') {
      i++;
      let s = '';
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const e = text[i + 1];
          s += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
        } else s += text[i++];
      }
      i++;
      return s;
    }
    let s = '';
    while (i < n && !/[\s{}"]/.test(text[i])) s += text[i++];
    return s;
  };

  const block = () => {
    const obj = {};
    for (;;) {
      skip();
      if (i >= n) return obj;
      if (text[i] === '}') { i++; return obj; }
      const start = i;
      const key = token();
      skip();
      if (text[i] === '{') { i++; obj[key] = block(); }
      else obj[key] = token();
      if (i === start) i++; // never stall on malformed input
    }
  };

  const root = {};
  for (;;) {
    skip();
    if (i >= n) break;
    if (text[i] === '}') { i++; continue; }
    const start = i;
    const key = token();
    skip();
    if (text[i] === '{') { i++; root[key] = block(); }
    else root[key] = token();
    if (i === start) i++;
  }
  return root;
}

// Steam is inconsistent about key case ("AppState" vs "appstate"), so look keys up case-insensitively.
function getCI(obj, ...keys) {
  let cur = obj;
  for (const key of keys) {
    if (!cur || typeof cur !== 'object') return undefined;
    const found = Object.keys(cur).find((k) => k.toLowerCase() === key.toLowerCase());
    if (found === undefined) return undefined;
    cur = cur[found];
  }
  return cur;
}

module.exports = { parseVdf, getCI };
