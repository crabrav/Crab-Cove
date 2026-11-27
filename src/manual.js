'use strict';
// Finds the likely main .exe of each game folder inside a games directory (like E:\Games).
const fs = require('fs');
const path = require('path');

const JUNK = /(unins|uninstall|setup|install|redist|vcredist|dxsetup|dotnet|crash|report|helper|updater|update|patch|config|diagnos|support)/i;
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function exesIn(dir, depth = 0, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isFile() && /\.exe$/i.test(e.name)) out.push({ file: full, depth });
    else if (e.isDirectory() && depth < 2 && !/^(_?redist|directx|vcredist|__?macosx|\$)/i.test(e.name)) exesIn(full, depth + 1, out);
  }
  return out;
}

function pickMain(folderName, exes) {
  const folder = norm(folderName);
  let best = null;
  for (const { file, depth } of exes) {
    const stem = norm(path.basename(file, path.extname(file)));
    let score = 0;
    if (stem === folder) score += 20;
    else if (stem && (folder.includes(stem) || stem.includes(folder))) score += 10;
    if (JUNK.test(path.basename(file))) score -= 15;
    score -= depth * 3;
    try { score += Math.min(5, fs.statSync(file).size / (20 * 1024 * 1024)); } catch { /* ignore */ }
    if (!best || score > best.score) best = { file, score };
  }
  return best && best.score > -10 ? best.file : null;
}

// known: lowercase install paths / exe paths already in the library, so nothing appears twice.
function scanFolder(dir, known = new Set()) {
  const found = [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return found; }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const folder = path.join(dir, e.name);
    if (known.has(folder.toLowerCase())) continue;
    const exe = pickMain(e.name, exesIn(folder));
    if (exe && !known.has(exe.toLowerCase())) found.push({ name: e.name, exe });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { scanFolder, pickMain };
