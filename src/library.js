'use strict';
// One merged library from Steam, Epic and manually added games.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { detectSteam, watchDirs } = require('./steam');
const { detectEpic } = require('./epic');
const { scanFolder } = require('./manual');
const defaultOpener = require('./launch');
const { gameExeNames, clip } = require('./procs');

const fileExists = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const manualId = (exe) => `manual:${crypto.createHash('sha1').update(exe.toLowerCase()).digest('hex').slice(0, 10)}`;

function createLibrary({ store, steamOptions = {}, epicOptions = {}, opener = defaultOpener, accentOf = () => null } = {}) {
  let games = [];
  let sources = { steam: { found: false }, epic: { found: false } };
  let warnings = [];
  let scanning = false;
  let libraryDirs = [];
  let lastCacheSave = 0;
  const accents = new Map(); // art file -> accent color, so each image is only decoded once
  const accentFor = (file) => {
    if (!file) return null;
    if (!accents.has(file)) { let a = null; try { a = accentOf(file); } catch { /* optional */ } accents.set(file, a); }
    return accents.get(file);
  };

  // Everything that touches the drives; run on a worker thread in the app.
  const scanRequest = () => ({
    steamOptions, epicOptions,
    files: store.data.manual.flatMap((m) => [m.exe, m.cover].filter(Boolean)),
  });
  const scanNow = () => {
    const request = scanRequest();
    const exists = {};
    for (const f of request.files) exists[f] = fileExists(f);
    return { steam: detectSteam(steamOptions), epic: detectEpic(epicOptions), exists };
  };

  function build(scan) {
    const { steam, epic, exists } = scan || scanNow();
    const d = store.data;
    const all = [];

    for (const g of steam.games) {
      const id = `steam:${g.appid}`;
      const better = g.nameGuessed && typeof d.names[g.appid] === 'string' && d.names[g.appid];
      all.push({
        id, source: 'steam', appid: g.appid, name: better || g.name, nameGuessed: g.nameGuessed && !better,
        installed: g.installed, status: g.status, updatePending: g.updatePending, relocated: !!g.relocated,
        sizeOnDisk: g.sizeOnDisk, installPath: g.installPath, launchUri: g.launchUri,
        lastPlayed: Math.max(g.lastPlayed || 0, d.lastLaunched[id] || 0) || null,
        coverFile: g.cover || g.header || null, heroFile: g.hero || null, logoFile: g.logo || null, coverUrl: g.coverUrl,
      });
    }
    for (const g of epic.games) {
      all.push({ ...g, updatePending: false, lastPlayed: d.lastLaunched[g.id] || null, coverFile: null, heroFile: null, logoFile: null, coverUrl: null });
    }
    for (const m of d.manual) {
      const id = manualId(m.exe);
      const ok = !!exists[m.exe];
      all.push({
        id, source: 'manual', name: m.name, exe: m.exe, args: m.args || [], installed: ok,
        status: ok ? 'installed' : 'files missing', updatePending: false, sizeOnDisk: 0,
        installPath: path.dirname(m.exe), lastPlayed: d.lastLaunched[id] || null, coverFile: m.cover && exists[m.cover] ? m.cover : null, heroFile: null, logoFile: null, coverUrl: null,
      });
    }
    for (const g of all) {
      g.accent = accentFor(g.coverFile);
      g.favorite = d.favorites.includes(g.id);
      g.hidden = d.hidden.includes(g.id);
    }
    games = all;
    sources = {
      steam: { found: !!steam.steam, path: steam.steam && steam.steam.path, libraries: steam.libraries.length },
      epic: { found: epic.found },
    };
    warnings = [...steam.warnings, ...epic.warnings];
    libraryDirs = steam.libraries.map((l) => l.steamapps);
    saveCache();
    return snapshot();
  }

  // The last result is kept on disk so the next start can show your games instantly, before any drive is touched.
  function saveCache(force) {
    store.data.cache = { games, sources, warnings, libraryDirs };
    if (force || Date.now() - lastCacheSave > 10000) { lastCacheSave = Date.now(); store.save(); }
  }

  function loadCache() {
    const c = store.data.cache;
    if (!c || !Array.isArray(c.games) || !c.games.length) return null;
    games = c.games.map((g) => ({ ...g, favorite: store.data.favorites.includes(g.id), hidden: store.data.hidden.includes(g.id) }));
    sources = c.sources || sources;
    warnings = c.warnings || [];
    libraryDirs = c.libraryDirs || [];
    return snapshot();
  }

  // Scans with the given scanner (a worker in the app) and rebuilds. Never throws: a failed scan keeps what we had.
  async function refresh(scanner) {
    scanning = true;
    try {
      build(await scanner(scanRequest()));
    } catch (err) {
      warnings = [`Scan failed: ${String(err.message || err)}`, ...warnings.filter((w) => !w.startsWith('Scan failed'))];
    } finally {
      scanning = false;
    }
    return snapshot();
  }

  // What the window gets: no file paths, just what it needs to draw.
  function snapshot() {
    return {
      games: games.map((g) => ({
        id: g.id, source: g.source, name: g.name, installed: g.installed, status: g.status,
        updatePending: g.updatePending, relocated: !!g.relocated, sizeOnDisk: g.sizeOnDisk,
        lastPlayed: g.lastPlayed, playMs: store.data.playtime[g.id] || 0, favorite: g.favorite, hidden: g.hidden,
        hasCover: !!g.coverFile, hasHero: !!g.heroFile, hasLogo: !!g.logoFile, accent: g.accent || null, coverUrl: g.coverUrl,
      })),
      settings: store.data.settings,
      sources,
      warnings,
      scanning,
    };
  }

  const find = (id) => games.find((g) => g.id === id);
  const assetFile = (kind, id) => {
    const g = find(id);
    return (g && { cover: g.coverFile, hero: g.heroFile, logo: g.logoFile }[kind]) || null;
  };
  const coverFile = (id) => assetFile('cover', id);
  const exeOf = (id) => { const g = find(id); return g && g.source === 'manual' ? g.exe : null; };

  function launch(id) {
    const g = find(id);
    if (!g) return { ok: false, message: 'Game not found.' };
    if (!g.installed) return { ok: false, message: `${g.name} is not installed (${g.status}).` };
    try {
      if (g.source === 'manual') opener.openExe(g.exe, g.args);
      else opener.openUri(g.launchUri);
    } catch (err) { return { ok: false, message: String(err.message || err) }; }
    store.data.lastLaunched[id] = Date.now();
    store.save();
    g.lastPlayed = store.data.lastLaunched[id];
    return { ok: true, message: `Launching ${g.name}...` };
  }

  function toggle(list, id) {
    const on = store.toggle(list, id);
    const g = find(id);
    if (g) g[list === 'favorites' ? 'favorite' : 'hidden'] = on;
    return on;
  }

  function addManual(entries) {
    let added = 0;
    for (const e of entries) {
      if (!e || typeof e.exe !== 'string' || !/\.exe$/i.test(e.exe) || !fileExists(e.exe)) continue;
      if (store.data.manual.some((m) => m.exe.toLowerCase() === e.exe.toLowerCase())) continue;
      store.data.manual.push({ name: String(e.name || path.basename(e.exe, '.exe')).slice(0, 120), exe: e.exe, args: [] });
      added++;
    }
    if (added) store.save();
    return added;
  }

  function removeManual(id) {
    const before = store.data.manual.length;
    store.data.manual = store.data.manual.filter((m) => manualId(m.exe) !== id);
    if (store.data.manual.length !== before) store.save();
    return store.data.manual.length !== before;
  }

  // What to look for to know when this game is running: Steam's running app id and/or its exe names.
  function sessionInfo(id) {
    const g = find(id);
    if (!g) return null;
    const names = g.installPath ? gameExeNames(g.installPath) : new Set();
    if (g.exe) names.add(clip(path.basename(g.exe)));
    return { id, name: g.name, source: g.source, steamAppId: g.source === 'steam' ? g.appid : null, names };
  }

  function addPlaytime(id, ms) {
    if (!find(id) || !(ms > 0)) return;
    store.data.playtime[id] = (store.data.playtime[id] || 0) + Math.round(ms);
    store.save();
    find(id).playMs = store.data.playtime[id];
  }

  // Copies a picked image into destDir and uses it as the cover of a manually added game.
  function setCover(id, srcFile, destDir) {
    const entry = store.data.manual.find((m) => manualId(m.exe) === id);
    const ext = path.extname(String(srcFile)).toLowerCase();
    if (!entry || !['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) || !fileExists(srcFile)) return false;
    fs.mkdirSync(destDir, { recursive: true });
    const dest = path.join(destDir, `${id.replace(/[^a-z0-9]/gi, '-')}${ext}`);
    fs.copyFileSync(srcFile, dest);
    entry.cover = dest;
    store.save();
    return true;
  }

  function scan(dir) {
    const known = new Set();
    for (const g of games) {
      if (g.installPath) known.add(g.installPath.toLowerCase());
      if (g.exe) known.add(g.exe.toLowerCase());
    }
    return scanFolder(dir, known);
  }

  const settings = () => store.data.settings;

  function setSetting(key, value) {
    if (!(key in store.data.settings)) return false;
    store.data.settings[key] = value;
    store.save();
    return true;
  }

  // Rescans (off the main thread) when Steam installs or removes something, and reports only real changes.
  function watch(onChange, scanner) {
    let busy = false;
    let again = false;
    const key = () => JSON.stringify(snapshot().games);
    const watcher = watchDirs(() => libraryDirs, async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        const before = key();
        const snap = await refresh(scanner);
        watcher.retarget();
        if (key() !== before) onChange(snap);
      } finally {
        busy = false;
        if (again) { again = false; watcher.trigger(); }
      }
    });
    return { stop: watcher.stop, retarget: watcher.retarget };
  }

  return { build, refresh, loadCache, saveCache, snapshot, find, coverFile, assetFile, exeOf, setCover, sessionInfo, addPlaytime, launch, toggle, addManual, removeManual, scan, setSetting, settings, watch, get games() { return games; } };
}

module.exports = { createLibrary, manualId };
