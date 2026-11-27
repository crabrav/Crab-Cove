'use strict';
// Finds Steam, every library folder, and every installed game - no setup needed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { parseVdf, getCI } = require('./vdf');

const FULLY_INSTALLED = 4;
const STEAMID64_BASE = 76561197960265728n;
const TOOL_APPIDS = new Set(['228980', '1070560', '1391110', '1628350', '1493710', '2180100']);
const TOOL_NAMES = /^(Proton\b|Steam Linux Runtime|Steamworks Common Redistributables|Steam Controller Configs)/i;

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const readText = (p) => fs.readFileSync(p, 'utf8');
const sameKey = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

// --- locating Steam ------------------------------------------------------------

function regQuery(key, value) {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('reg', ['query', key, '/v', value],
      { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(new RegExp(`${value}\\s+REG_SZ\\s+(.+)`));
    return m ? m[1].trim() : null;
  } catch { return null; }
}

const looksLikeSteam = (p) => !!p && (isDir(path.join(p, 'steamapps')) || isDir(path.join(p, 'config')));

function defaultPaths() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
      .filter(Boolean).map((base) => path.join(base, 'Steam'));
  }
  if (process.platform === 'darwin') return [path.join(home, 'Library', 'Application Support', 'Steam')];
  return [
    path.join(home, '.steam', 'steam'),
    path.join(home, '.local', 'share', 'Steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
  ];
}

// Returns { path, source } or null.
function findSteam(options = {}) {
  const tries = [
    ['option', options.steamPath],
    ['STEAM_PATH', process.env.STEAM_PATH],
    ['registry', regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')],
    ['registry (machine)', regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath')],
    ...defaultPaths().map((p) => ['default location', p]),
  ];
  for (const [source, p] of tries) {
    if (!p) continue;
    const norm = path.normalize(p);
    if (looksLikeSteam(norm)) return { path: norm, source };
  }
  return null;
}

// --- libraries and games -------------------------------------------------------

function findLibraries(steamPath, warnings) {
  const paths = [steamPath];
  const file = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  if (isFile(file)) {
    try {
      const folders = getCI(parseVdf(readText(file)), 'libraryfolders') || {};
      for (const [key, value] of Object.entries(folders)) {
        if (!/^\d+$/.test(key)) continue;
        const p = typeof value === 'string' ? value : getCI(value, 'path'); // old and new file layouts
        if (typeof p === 'string' && p) paths.push(path.normalize(p));
      }
    } catch (err) { warnings.push(`Could not read libraryfolders.vdf: ${err.message}`); }
  }
  const seen = new Set();
  const libraries = [];
  for (const p of paths) {
    if (seen.has(sameKey(p))) continue;
    seen.add(sameKey(p));
    const steamapps = path.join(p, 'steamapps');
    if (isDir(steamapps)) libraries.push({ path: p, steamapps });
    else warnings.push(`Library not found (drive disconnected?): ${p}`);
  }
  return libraries;
}

// appid -> last played time (ms), from the most recent account's localconfig.vdf. Best effort.
function readLastPlayed(steamPath) {
  const played = new Map();
  try {
    const userdata = path.join(steamPath, 'userdata');
    if (!isDir(userdata)) return played;
    const ids = fs.readdirSync(userdata).filter((d) => /^\d+$/.test(d) && d !== '0');
    let accountId = null;
    const login = path.join(steamPath, 'config', 'loginusers.vdf');
    if (isFile(login)) {
      const users = getCI(parseVdf(readText(login)), 'users') || {};
      for (const [id, info] of Object.entries(users)) {
        if (getCI(info, 'MostRecent') === '1' && /^\d+$/.test(id)) accountId = String(BigInt(id) - STEAMID64_BASE);
      }
    }
    let file = accountId && path.join(userdata, accountId, 'config', 'localconfig.vdf');
    if (!file || !isFile(file)) {
      const files = ids.map((d) => path.join(userdata, d, 'config', 'localconfig.vdf')).filter(isFile);
      file = files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    }
    if (!file) return played;
    const apps = getCI(parseVdf(readText(file)), 'UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'apps') || {};
    for (const [appid, info] of Object.entries(apps)) {
      const t = Number(getCI(info, 'LastPlayed'));
      if (t > 0) played.set(appid, t * 1000);
    }
  } catch { /* last played is optional */ }
  return played;
}

// Local cover art from Steam's cache (old flat layout and the newer per-app folders).
function findArt(steamPath, appid) {
  const base = path.join(steamPath, 'appcache', 'librarycache');
  const art = {
    cover: [`${appid}_library_600x900.jpg`].map((f) => path.join(base, f)).find(isFile) || null,
    header: [`${appid}_header.jpg`].map((f) => path.join(base, f)).find(isFile) || null,
    hero: [`${appid}_library_hero.jpg`].map((f) => path.join(base, f)).find(isFile) || null,
    logo: [`${appid}_logo.png`].map((f) => path.join(base, f)).find(isFile) || null,
  };
  const dir = path.join(base, String(appid));
  if (isDir(dir) && !(art.cover && art.header && art.hero && art.logo)) {
    const files = {};
    (function scan(d, depth) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isFile()) files[e.name.toLowerCase()] = files[e.name.toLowerCase()] || path.join(d, e.name);
        else if (e.isDirectory() && depth < 2) scan(path.join(d, e.name), depth + 1);
      }
    })(dir, 0);
    art.cover = art.cover || files['library_600x900.jpg'] || null;
    art.header = art.header || files['header.jpg'] || null;
    art.hero = art.hero || files['library_hero.jpg'] || null;
    art.logo = art.logo || files['logo.png'] || null;
  }
  return art;
}

// Why a game is not (fully) installed, from Steam's StateFlags bits.
function statusOf(flags, folderExists) {
  if (flags & 2048) return 'uninstalling';
  if (flags & FULLY_INSTALLED) return folderExists ? 'installed' : 'files missing';
  if (!folderExists) return 'not downloaded';
  if (flags & 512) return 'download paused';
  if (flags & (2 | 256 | 1024)) return 'download unfinished';
  return 'incomplete';
}

function readGame(file, library, steamPath, lastPlayed) {
  const state = getCI(parseVdf(readText(file)), 'AppState');
  const appid = state && getCI(state, 'appid');
  if (!appid) return null;
  const rawName = getCI(state, 'name') || '';
  const installDir = getCI(state, 'installdir') || '';
  // Steam sometimes stores a placeholder like "appid_1118200"; the install folder is a better name.
  const nameGuessed = !rawName || /^appid_\d+$/i.test(rawName);
  const name = nameGuessed ? (installDir ? installDir.replace(/_+/g, ' ').trim() : `App ${appid}`) : rawName;
  const installPath = installDir ? path.join(library.steamapps, 'common', installDir) : null;
  const stateFlags = Number(getCI(state, 'StateFlags')) || 0;
  const updated = Number(getCI(state, 'LastUpdated')) || 0;
  const art = findArt(steamPath, appid);
  const folderExists = !!installPath && isDir(installPath);
  return {
    appid: String(appid),
    name,
    installDir,
    installPath,
    library: library.path,
    manifest: file,
    nameGuessed,
    updatePending: (stateFlags & 2) !== 0 && (stateFlags & FULLY_INSTALLED) !== 0,
    installed: (stateFlags & FULLY_INSTALLED) !== 0 && folderExists,
    status: statusOf(stateFlags, folderExists),
    stateFlags,
    sizeOnDisk: Number(getCI(state, 'SizeOnDisk')) || 0,
    lastUpdated: updated ? updated * 1000 : null,
    lastPlayed: lastPlayed.get(String(appid)) || null,
    isTool: TOOL_APPIDS.has(String(appid)) || TOOL_NAMES.test(name),
    cover: art.cover,
    header: art.header,
    hero: art.hero,
    logo: art.logo,
    coverUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    launchUri: `steam://rungameid/${appid}`,
  };
}

// Finds Steam and returns { steam, libraries, games, warnings }. Synchronous and safe to call repeatedly.
function detectSteam(options = {}) {
  const warnings = [];
  const steam = findSteam(options);
  if (!steam) {
    return { steam: null, libraries: [], games: [], warnings: ['Steam was not found on this computer.'] };
  }
  const libraries = findLibraries(steam.path, warnings);
  const lastPlayed = readLastPlayed(steam.path);
  const byId = new Map();
  for (const lib of libraries) {
    let files = [];
    try { files = fs.readdirSync(lib.steamapps).filter((f) => /^appmanifest_\d+\.acf$/i.test(f)); }
    catch (err) { warnings.push(`Could not read ${lib.steamapps}: ${err.message}`); continue; }
    for (const f of files) {
      try {
        const game = readGame(path.join(lib.steamapps, f), lib, steam.path, lastPlayed);
        if (!game) continue;
        const existing = byId.get(game.appid);
        if (!existing || (game.installed && !existing.installed)) byId.set(game.appid, game);
      } catch (err) { warnings.push(`Skipped ${f}: ${err.message}`); }
    }
  }
  // A record can sit in one library while the files live in another (moved drives, manual copies).
  for (const g of byId.values()) {
    if (g.installed || !g.installDir) continue;
    for (const lib of libraries) {
      const alt = path.join(lib.steamapps, 'common', g.installDir);
      if (!isDir(alt)) continue;
      g.installPath = alt;
      g.relocated = true;
      g.installed = (g.stateFlags & FULLY_INSTALLED) !== 0;
      g.status = statusOf(g.stateFlags, true);
      g.updatePending = g.installed && (g.stateFlags & 2) !== 0;
      break;
    }
  }
  let games = [...byId.values()];
  if (!options.includeTools) games = games.filter((g) => !g.isTool);
  games.sort((a, b) => a.name.localeCompare(b.name));
  return { steam, libraries, games, warnings };
}

// --- live updates --------------------------------------------------------------

function diffGames(before, after) {
  const prev = new Map(before.map((g) => [g.appid, g]));
  const next = new Map(after.map((g) => [g.appid, g]));
  return {
    added: after.filter((g) => !prev.has(g.appid)),
    removed: before.filter((g) => !next.has(g.appid)),
    changed: after.filter((g) => prev.has(g.appid) && (prev.get(g.appid).installed !== g.installed || prev.get(g.appid).name !== g.name)),
  };
}

// Calls onChange(result, diff) when games are installed, removed or a library is added. Returns { stop() }.
function watchSteam(onChange, options = {}) {
  let current = detectSteam(options);
  let watchers = [];
  let timer = null;
  let stopped = false;

  const libKey = (r) => r.libraries.map((l) => sameKey(l.path)).sort().join('|');

  const setup = () => {
    watchers.forEach((w) => w.close());
    watchers = [];
    for (const lib of current.libraries) {
      try {
        watchers.push(fs.watch(lib.steamapps, (event, name) => {
          if (!name || /^appmanifest_\d+\.acf$/i.test(name) || /^libraryfolders\.vdf$/i.test(name)) schedule();
        }));
      } catch { /* a drive may have gone away */ }
    }
  };

  const refresh = () => {
    if (stopped) return;
    const next = detectSteam(options);
    const diff = diffGames(current.games, next.games);
    const libsChanged = libKey(current) !== libKey(next);
    current = next;
    if (libsChanged) setup();
    if (diff.added.length || diff.removed.length || diff.changed.length || libsChanged) onChange(next, diff);
  };

  const schedule = () => { clearTimeout(timer); timer = setTimeout(refresh, 500); };

  setup();
  return {
    get current() { return current; },
    stop() { stopped = true; clearTimeout(timer); watchers.forEach((w) => w.close()); watchers = []; },
  };
}

// Watches folders for changes to Steam's game records. getDirs() is asked again on retarget(), so the set can change.
// onTrigger() is called (debounced) when a record or libraryfolders.vdf changes; the caller rescans however it likes.
function watchDirs(getDirs, onTrigger, delayMs = 500) {
  let watchers = [];
  let timer = null;
  let stopped = false;
  const close = () => { watchers.forEach((w) => { try { w.close(); } catch { /* already closed */ } }); watchers = []; };
  const trigger = () => { clearTimeout(timer); timer = setTimeout(() => { if (!stopped) onTrigger(); }, delayMs); };
  const retarget = () => {
    close();
    for (const dir of getDirs()) {
      try {
        watchers.push(fs.watch(dir, (event, name) => {
          if (!name || /^appmanifest_\d+\.acf$/i.test(name) || /^libraryfolders\.vdf$/i.test(name)) trigger();
        }));
      } catch { /* a drive may have gone away */ }
    }
  };
  retarget();
  return { retarget, trigger, stop() { stopped = true; clearTimeout(timer); close(); } };
}

// --- launching -----------------------------------------------------------------

function launchGame(appid) {
  if (!/^\d+$/.test(String(appid))) throw new Error('Invalid Steam app id.');
  const uri = `steam://rungameid/${appid}`;
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', uri]]
    : process.platform === 'darwin' ? ['open', [uri]] : ['xdg-open', [uri]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return uri;
}

module.exports = { detectSteam, findSteam, watchSteam, watchDirs, launchGame, diffGames };
