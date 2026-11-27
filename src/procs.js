'use strict';
// Looking at what is running, so Crab Cove can tell when a game starts and when it closes.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const JUNK = /(unins|uninstall|setup|install|redist|vcredist|dxsetup|dotnet|crash|report|helper|updater|update|patch|config|diagnos|support)/i;
// tasklist cuts image names at 25 characters, so compare names cut the same way.
const clip = (name) => name.toLowerCase().slice(0, 25);

// Names of the .exe files inside a game's folder (two levels deep), minus installers and crash handlers.
function gameExeNames(dir, limit = 500) {
  const names = new Set();
  let seen = 0;
  (function walk(d, depth) {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (++seen > limit) return;
      if (e.isFile() && /\.exe$/i.test(e.name) && !JUNK.test(e.name)) names.add(clip(e.name));
      else if (e.isDirectory() && depth < 2 && !/^(_?redist|directx|vcredist)/i.test(e.name)) walk(path.join(d, e.name), depth + 1);
    }
  })(dir, 0);
  return names;
}

function parseTasklistCsv(text) {
  const names = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^"([^"]+)"/.exec(line);
    if (m) names.add(clip(m[1]));
  }
  return names;
}

function parseRegDword(text, name) {
  const m = new RegExp(`${name}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i').exec(String(text));
  return m ? parseInt(m[1], 16) : null;
}

// Resolves to a Set of running image names, or null when the list could not be read.
function listProcessNames() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 8000 },
      (err, out) => resolve(err ? null : parseTasklistCsv(out)));
  });
}

// Steam writes the app id of the game that is running right now (0 when none) to the registry.
function steamRunningAppId() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID'], { windowsHide: true, timeout: 5000 },
      (err, out) => resolve(err ? null : parseRegDword(out, 'RunningAppID')));
  });
}

module.exports = { gameExeNames, parseTasklistCsv, parseRegDword, listProcessNames, steamRunningAppId, clip };
