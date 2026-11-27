'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol, shell } = require('electron');
const { createStore } = require('./src/store');
const { createLibrary } = require('./src/library');
const { resolveNames } = require('./src/names');
const { accentFromBitmap } = require('./src/accent');
const { createSession, poll } = require('./src/session');
const { runScan } = require('./src/scan');
const { createLogger } = require('./src/log');
const procs = require('./src/procs');
const launch = require('./src/launch');

// A second copy hands over to the first one and exits at once. (Stopping here matters: without it the
// second copy keeps starting up and can linger as an invisible process.)
if (!app.requestSingleInstanceLock()) { app.exit(0); return; }

// Read before the app is ready: graphics switches have to be set this early.
const store = createStore();
const logger = createLogger(path.join(path.dirname(store.file), 'crabcove.log'));
const log = logger.log;
process.on('uncaughtException', (err) => log(`uncaught error: ${err && err.stack || err}`));
process.on('unhandledRejection', (err) => log(`unhandled promise rejection: ${err && err.stack || err}`));
if (store.data.settings.gpuBoost !== false) {
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
// If the graphics process ever crashes, start in safe mode next time instead of looping on a black window.
app.on('child-process-gone', (_e, details) => {
  log(`${details.type} process gone: ${details.reason}`);
  if (details.type === 'GPU' && details.reason !== 'clean-exit') { store.data.settings.gpuBoost = false; store.save(); }
});

protocol.registerSchemesAsPrivileged([{ scheme: 'crab', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setAppUserModelId('com.crabcove.app'); // taskbar grouping and icon

const ICON = path.join(__dirname, 'build', 'icon.ico');
const ALLOWED_URI = /^(steam|com\.epicgames\.launcher):\/\//i;
const SORTS = ['recent', 'name', 'size'];
const VIEWS = ['arc', 'reef'];
const EFFECTS = ['live', 'calm', 'minimal'];
const BOOLEAN_SETTINGS = ['showUninstalled', 'showHidden', 'hideOnLaunch'];
const IMAGE_FILTER = { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] };

let win = null;
let library = null;
let watcher = null;
let stopSession = null;
let minimizedForGame = false;

const opener = {
  openUri(uri) {
    if (!ALLOWED_URI.test(uri)) throw new Error('That launch link is not allowed.');
    shell.openExternal(uri).catch(() => {});
  },
  // Games that need admin rights fail to spawn; hand those to Windows so it can show the prompt.
  openExe(exe, args) { launch.openExe(exe, args, () => shell.openPath(exe)); },
};

// Dominant color of a cover, from a 24x24 thumbnail.
function accentOf(file) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return null;
  return accentFromBitmap(img.resize({ width: 24, height: 24, quality: 'good' }).toBitmap());
}

const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const reply = (message) => ({ ok: true, message, state: library.snapshot() });
const str = (v) => (typeof v === 'string' ? v : '');

function createWindow() {
  const t0 = Date.now();
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, backgroundColor: '#04070d', title: 'Crab Cove', show: false,
    icon: fs.existsSync(ICON) ? ICON : undefined,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#dbe4f3', height: 56 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const w = win;
  w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.once('ready-to-show', () => { log(`window ready after ${Date.now() - t0} ms`); w.show(); });
  w.on('closed', () => { if (win === w) win = null; });

  // Never leave an invisible app running: show the window even if the first paint is late.
  setTimeout(() => { if (!w.isDestroyed() && !w.isVisible() && !minimizedForGame) { log('window was slow to appear; showing it anyway'); w.show(); } }, 4000);

  // If the page has not loaded after 20 seconds the graphics setup is probably stuck: restart once in safe mode.
  const watchdog = setTimeout(() => {
    if (w.isDestroyed()) return;
    log('page did not load in 20 s');
    if (store.data.settings.gpuBoost !== false) {
      store.data.settings.gpuBoost = false;
      store.save();
      log('restarting in safe graphics mode');
      app.relaunch();
      app.exit(0);
    }
  }, 20000);
  w.webContents.once('did-finish-load', () => { clearTimeout(watchdog); log(`page loaded after ${Date.now() - t0} ms`); });

  let unresponsive = null;
  w.on('unresponsive', () => {
    log('window stopped responding');
    unresponsive = setTimeout(() => { if (!w.isDestroyed()) { log('still stuck after 10 s; restarting the page'); w.webContents.forcefullyCrashRenderer(); } }, 10000);
  });
  w.on('responsive', () => { clearTimeout(unresponsive); log('window responding again'); });
  w.webContents.on('render-process-gone', (_e, d) => {
    log(`page process gone: ${d.reason}`);
    if (d.reason !== 'clean-exit' && !w.isDestroyed()) w.reload();
  });

  w.loadFile(path.join(__dirname, 'index.html')).catch((err) => {
    log(`could not load the page: ${err.message || err}`);
    dialog.showErrorBox('Crab Cove failed to start', String(err.message || err));
  });
}

// ---------- playing a game: hide while it runs, come back when it closes ----------
const hours = (ms) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.max(1, m)}m`;
};

function showWindow() {
  minimizedForGame = false;
  if (!win || win.isDestroyed()) { log('no window; creating one'); createWindow(); }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// A minimized window draws nothing, so Crab Cove uses no CPU while you play.
// The short delay lets the launch effect finish before the window drops to the taskbar.
function minimizeForGame() {
  setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    minimizedForGame = true;
    win.minimize();
  }, 700);
}

function trackGame(id) {
  if (stopSession) { stopSession(); stopSession = null; }
  if (library.settings().hideOnLaunch) minimizeForGame();
  const info = library.sessionInfo(id);
  if (!info || (!info.steamAppId && !info.names.size)) return; // can't tell when it closes: click the taskbar to come back
  const session = createSession({
    names: info.names,
    steamAppId: info.steamAppId,
    listProcesses: procs.listProcessNames,
    steamRunningAppId: procs.steamRunningAppId,
    onEnd: ({ playedMs }) => {
      library.addPlaytime(id, playedMs);
      stopSession = null;
      showWindow();
      library.refresh(runScan).then((snap) => send('library-changed', snap));
      send('toast', `Welcome back! You played ${info.name} for ${hours(playedMs)}.`);
    },
    onTimeout: () => {
      stopSession = null;
      if (minimizedForGame && win && !win.isDestroyed() && win.isMinimized()) {
        showWindow();
        send('toast', `Couldn't see ${info.name} start, so Crab Cove is back.`);
      }
    },
  });
  stopSession = poll(session);
}

function registerIpc() {
  ipcMain.handle('library:get', () => reply());
  ipcMain.handle('library:refresh', async () => { await library.refresh(runScan); return reply('Library refreshed.'); });
  ipcMain.handle('library:launch', (_e, id) => {
    const result = library.launch(str(id));
    if (result.ok) trackGame(str(id));
    return { ...result, state: library.snapshot() };
  });
  ipcMain.handle('library:fav', (_e, id) => { library.toggle('favorites', str(id)); return reply(); });
  ipcMain.handle('library:hide', (_e, id) => { library.toggle('hidden', str(id)); return reply(); });
  ipcMain.handle('library:remove', async (_e, id) => { library.removeManual(str(id)); await library.refresh(runScan); return reply('Removed.'); });

  ipcMain.handle('library:open-folder', async (_e, id) => {
    const game = library.find(str(id));
    if (game && game.installPath) await shell.openPath(game.installPath);
    return reply();
  });

  ipcMain.handle('library:add-exe', async () => {
    const r = await dialog.showOpenDialog(win, { title: "Pick the game's .exe", properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe', 'lnk'] }] });
    if (r.canceled || !r.filePaths[0]) return reply();
    const exe = resolveDropped(r.filePaths[0]);
    const added = library.addManual([{ exe, name: path.basename(exe, path.extname(exe)) }]);
    await library.refresh(runScan);
    return reply(added ? 'Game added.' : 'That game is already in your library.');
  });

  ipcMain.handle('library:scan', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Pick a folder that holds your games', properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? { canceled: true, found: [] } : { canceled: false, found: library.scan(r.filePaths[0]) };
  });

  ipcMain.handle('library:add-many', async (_e, list) => {
    const clean = Array.isArray(list) ? list.map((g) => ({ name: str(g && g.name), exe: str(g && g.exe) })) : [];
    const added = library.addManual(clean);
    await library.refresh(runScan);
    return reply(`${added} game(s) added.`);
  });

  // Files or folders dropped on the window: exes (and shortcuts) are added, folders are scanned.
  ipcMain.handle('library:drop', async (_e, paths) => {
    const list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string').slice(0, 50) : [];
    let added = 0;
    const found = [];
    for (const raw of list) {
      const p = resolveDropped(raw);
      let st = null;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.isFile() && /\.exe$/i.test(p)) added += library.addManual([{ exe: p, name: path.basename(p, '.exe') }]);
      else if (st.isDirectory()) found.push(...library.scan(p));
    }
    await library.refresh(runScan);
    return { ...reply(added ? `${added} game(s) added.` : undefined), found };
  });

  ipcMain.handle('library:set-cover', async (_e, id) => {
    const r = await dialog.showOpenDialog(win, { title: 'Pick a cover image', properties: ['openFile'], filters: [IMAGE_FILTER] });
    if (r.canceled || !r.filePaths[0]) return reply();
    const ok = library.setCover(str(id), r.filePaths[0], path.join(path.dirname(store.file), 'covers'));
    await library.refresh(runScan);
    return reply(ok ? 'Cover updated.' : 'Could not use that image.');
  });

  ipcMain.handle('settings:set', (_e, arg) => {
    const { key, value } = arg || {};
    const ok = (BOOLEAN_SETTINGS.includes(key) && typeof value === 'boolean')
      || (key === 'sort' && SORTS.includes(value))
      || (key === 'view' && VIEWS.includes(value))
      || (key === 'effects' && EFFECTS.includes(value))
      || (key === 'selected' && typeof value === 'string' && value.length < 120);
    if (ok) library.setSetting(key, value);
    return reply();
  });

  ipcMain.handle('app:open-log', async () => { await shell.openPath(logger.file); return { ok: true }; });

  // Is the window really drawn by the graphics card? (Software rendering is what makes an app eat CPU.)
  ipcMain.handle('app:gpu', () => {
    const status = app.getGPUFeatureStatus();
    return { compositing: String(status.gpu_compositing || 'unknown'), boost: store.data.settings.gpuBoost !== false };
  });
}

// A dropped .lnk shortcut points at the real game exe.
function resolveDropped(p) {
  if (/\.lnk$/i.test(p)) {
    try { return shell.readShortcutLink(p).target || p; } catch { return p; }
  }
  return p;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Crab-Cove' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// crab://cover|hero|logo/<id> serve art Steam cached locally; crab://icon/<id> is a manual game's exe icon.
async function serveAsset(request) {
  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice(1));
  if (['cover', 'hero', 'logo'].includes(url.hostname)) {
    const file = library.assetFile(url.hostname, id);
    return file ? net.fetch(pathToFileURL(file).toString()) : new Response('', { status: 404 });
  }
  if (url.hostname === 'icon') {
    const exe = library.exeOf(id);
    if (!exe) return new Response('', { status: 404 });
    try {
      const icon = await app.getFileIcon(exe, { size: 'large' });
      return new Response(icon.toPNG(), { headers: { 'content-type': 'image/png' } });
    } catch { return new Response('', { status: 404 }); }
  }
  return new Response('', { status: 404 });
}

app.whenReady().then(() => {
  log(`starting Crab Cove ${app.getVersion()} (Electron ${process.versions.electron}, graphics boost ${store.data.settings.gpuBoost !== false ? 'on' : 'off'})`);
  library = createLibrary({ store, opener, accentOf });

  // Show what we knew last time straight away; the drives are only touched afterwards, off the main thread.
  const cached = library.loadCache();
  log(cached ? `showing ${cached.games.length} games from the last session` : 'no saved library yet');
  protocol.handle('crab', serveAsset);
  registerIpc();
  createWindow();
  log(`graphics: ${JSON.stringify(app.getGPUFeatureStatus().gpu_compositing)}`);

  const scanStart = Date.now();
  library.refresh(runScan).then((snap) => {
    log(`scan finished in ${Date.now() - scanStart} ms: ${snap.games.length} games${snap.warnings.length ? `, warnings: ${snap.warnings.join(' | ')}` : ''}`);
    send('library-changed', snap);
    // Look up real titles for games Steam only left placeholder names for, then redraw.
    return resolveNames(library.games, store, fetchJson).then((n) => (n ? library.refresh(runScan).then((s) => send('library-changed', s)) : null));
  }).catch((err) => log(`startup scan error: ${err && err.message}`));
  watcher = library.watch((state) => send('library-changed', state), runScan);
});

// A second launch brings the first one back, even if its window was lost.
app.on('second-instance', () => { log('second launch: bringing Crab Cove to the front'); showWindow(); });
app.on('before-quit', () => { log('quitting'); if (stopSession) stopSession(); if (watcher) watcher.stop(); });
app.on('window-all-closed', () => {
  app.quit();
  setTimeout(() => app.exit(0), 3000); // if anything is slow to stop, quit anyway so no invisible copy is left running
});
