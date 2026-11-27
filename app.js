(() => {
'use strict';
// Crab Cove window. All data comes from the main process through window.api.
const $ = (id) => document.getElementById(id);
const L = window.CrabLogic;
const api = window.api;
const esc = L.escapeHtml;

let state = { games: [], settings: { showUninstalled: false, showHidden: false, sort: 'recent', view: 'arc', selected: '' }, sources: {}, warnings: [] };
const ui = { query: '', filter: 'all', sel: null };
let list = [];
let restored = false;
let menuGame = null;
let scanFound = [];
const bust = {}; // id -> cache-buster after a cover changes

const SOURCE_NAME = { steam: 'Steam', epic: 'Epic Games', manual: 'On this PC' };
const SOURCE_TAG = { steam: 'Steam', epic: 'Epic', manual: 'PC' };
const RANGE = 6; // cards drawn on each side of the selected one

// ---------- helpers ----------
const current = () => list.find((g) => g.id === ui.sel) || null;
const index = () => list.findIndex((g) => g.id === ui.sel);
const asset = (kind, id) => `${api.assetUrl(kind, id)}${bust[id] ? `?v=${bust[id]}` : ''}`;
// Same formula as --cw in style.css.
const cardWidth = () => Math.max(118, Math.min(280, (window.innerHeight - 316) / 1.95));
const sig = (g) => [g.installed, g.favorite, g.updatePending, g.status, g.hasCover, g.name, g.accent, bust[g.id]].join('|');

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

const call = async (channel, payload) => {
  try { return await api.invoke(channel, payload); } catch (err) { toast(String(err.message || err)); return null; }
};

function apply(result) {
  if (!result) return;
  if (result.state) {
    state = result.state;
    if (!restored) { restored = true; if (state.settings.selected) ui.sel = state.settings.selected; setViewAttr(state.settings.view); }
    renderAll();
  }
  if (result.message) toast(result.message);
}

// ---------- card art ----------
function artHtml(g) {
  const initials = esc(L.initials(g.name));
  const icon = !g.hasCover && g.source === 'manual' ? `<img class="icon" src="${esc(asset('icon', g.id))}" alt="">` : '';
  let img = '';
  if (g.hasCover) img = `<img class="art" src="${esc(asset('cover', g.id))}" alt="" decoding="async">`;
  else if (g.coverUrl) img = `<img class="art" src="${esc(g.coverUrl)}" alt="" decoding="async" loading="lazy">`;
  return `<div class="ph${icon ? ' has-icon' : ''}" style="--h:${L.hue(g.name)}"><span>${initials}</span>${icon}</div>${img}`;
}

function tagsHtml(g) {
  return `<div class="tags"><span>${SOURCE_TAG[g.source] || g.source}</span>${g.updatePending ? '<span class="upd">Update</span>' : ''}${g.installed ? '' : `<span class="off">${esc(g.status)}</span>`}</div>`;
}

// A cover that fails to load simply disappears, leaving the colored placeholder underneath.
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName !== 'IMG') return;
  if (t.id === 'st-logo') { t.hidden = true; $('st-title').hidden = false; return; }
  if (t.classList.contains('art') || t.classList.contains('icon')) {
    const ph = t.parentElement && t.parentElement.querySelector('.ph');
    if (t.classList.contains('icon') && ph) ph.classList.remove('has-icon');
    t.remove();
  }
}, true);

// ---------- the arc ----------
const arcEls = new Map();

function applyPose(el, o, cw) {
  const p = L.arcPose(o);
  el.style.transform = `translate3d(${(p.x * cw).toFixed(1)}px,0,${(p.z * cw).toFixed(1)}px) rotateY(${p.ry}deg) scale(${p.scale.toFixed(3)})`;
  el.style.opacity = p.opacity.toFixed(3);
  el.style.setProperty('--b', p.brightness.toFixed(2));
}

// With plenty of games the arc loops, so the left side is never empty.
const wraps = () => list.length > RANGE * 2 + 1;
function offsetOf(j, i) {
  let d = j - i;
  if (wraps()) { const n = list.length; if (d > n / 2) d -= n; else if (d < -n / 2) d += n; }
  return d;
}

function paintArc(el, g) {
  el.dataset.sig = sig(g);
  el.classList.toggle('gone', !g.installed);
  el.style.setProperty('--accent', L.accentCss(g));
  el.innerHTML = `${artHtml(g)}<div class="gloss"></div>${tagsHtml(g)}${g.favorite ? '<span class="favmark">★</span>' : ''}`;
}

function layoutArc() {
  const track = $('track');
  const cw = cardWidth();
  const i = index();
  const wanted = new Set();
  if (i >= 0) {
    for (let o = -RANGE; o <= RANGE; o++) {
      const j = wraps() ? (((i + o) % list.length) + list.length) % list.length : i + o;
      const g = list[j];
      if (!g) continue;
      wanted.add(g.id);
      let el = arcEls.get(g.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'acard';
        el.dataset.id = g.id;
        paintArc(el, g);
        arcEls.set(g.id, el);
        track.appendChild(el);
        applyPose(el, o < 0 ? -(RANGE + 2) : RANGE + 2, cw); // start off-screen, then glide in
        void el.offsetWidth;
      } else if (el.dataset.sig !== sig(g)) paintArc(el, g);
      applyPose(el, o, cw);
      el.classList.toggle('sel', o === 0);
    }
  }
  for (const [id, el] of arcEls) {
    if (wanted.has(id)) continue;
    arcEls.delete(id);
    const side = (Number(el.dataset.o) || 0) < 0 ? -1 : 1;
    applyPose(el, side * (RANGE + 2), cw);
    setTimeout(() => el.remove(), 650);
  }
  for (const [id, el] of arcEls) el.dataset.o = offsetOf(list.findIndex((g) => g.id === id), i);
}

// ---------- the reef ----------
let reefSig = '';
function renderReef() {
  const grid = $('reef-grid');
  const next = list.map((g) => g.id + sig(g)).join('|');
  if (next !== reefSig) {
    reefSig = next;
    grid.innerHTML = list.map((g, n) => `<div class="rcard${g.installed ? '' : ' gone'}" data-id="${esc(g.id)}" style="--ca:${L.accentCss(g)};--i:${Math.min(n, 30)}">
      ${artHtml(g)}<div class="gloss"></div>${tagsHtml(g)}${g.favorite ? '<span class="favmark">★</span>' : ''}<div class="glare"></div><div class="name">${esc(g.name)}</div></div>`).join('');
  }
  grid.querySelectorAll('.rcard.sel').forEach((el) => el.classList.remove('sel'));
  const sel = [...grid.children].find((el) => el.dataset.id === ui.sel);
  if (sel) { sel.classList.add('sel'); sel.scrollIntoView({ block: 'nearest' }); }
}

// ---------- stage (the selected game) ----------
function renderStage() {
  const g = current();
  $('stage').hidden = !g;
  if (!g) return;
  const logo = $('st-logo');
  if (g.hasLogo) { logo.src = asset('logo', g.id); logo.alt = g.name; logo.hidden = false; $('st-title').hidden = true; }
  else { logo.hidden = true; logo.removeAttribute('src'); $('st-title').hidden = false; }
  $('st-title').textContent = g.name;
  const pills = [`<span class="pill">${SOURCE_NAME[g.source] || g.source}</span>`];
  if (g.updatePending) pills.push('<span class="pill hot">Update ready</span>');
  if (!g.installed) pills.push(`<span class="pill bad">${esc(g.status)}</span>`);
  const size = L.formatSize(g.sizeOnDisk);
  if (size) pills.push(`<span class="pill">${size}</span>`);
  pills.push(`<span class="pill">${esc(L.timeAgo(g.lastPlayed))}</span>`);
  if (g.playMs >= 60000) pills.push(`<span class="pill">${L.formatDuration(g.playMs)} played</span>`);
  $('st-chips').innerHTML = pills.join('');
  $('btn-play').disabled = !g.installed;
  $('btn-play').querySelector('span').textContent = g.installed ? 'PLAY' : esc(g.status).toUpperCase();
  $('btn-fav').classList.toggle('on', !!g.favorite);
}

// ---------- background ----------
let heroKey = '';
let heroFlip = false;
function renderHero() {
  const g = current();
  const root = document.body.style;
  root.setProperty('--accent', g ? L.accentCss(g) : '#ff6b57');
  root.setProperty('--accent2', g ? L.partnerCss(g) : '#2de2c8');
  let url = null, sharp = false;
  if (g) {
    if (g.hasHero) { url = asset('hero', g.id); sharp = true; }
    else if (g.hasCover) url = asset('cover', g.id);
    else if (g.coverUrl) url = g.coverUrl;
  }
  const key = `${g && g.id}|${url}`;
  if (key === heroKey) return;
  heroKey = key;
  heroFlip = !heroFlip;
  const on = $(heroFlip ? 'hero-a' : 'hero-b'), off = $(heroFlip ? 'hero-b' : 'hero-a');
  if (url) { on.style.backgroundImage = `url("${url}")`; on.classList.toggle('sharp', sharp); on.classList.toggle('soft', !sharp); }
  on.classList.toggle('on', !!url);
  off.classList.remove('on');
}

// Bubbles. Only "Live" mode has them drifting all the time; otherwise they appear for a moment when a game launches.
// The animation loop runs only while there is something to draw, so an idle window costs almost nothing.
const bubbles = [];
const canvas = $('bubbles');
const ctx = canvas.getContext('2d');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let loopOn = false;
let lastFrame = 0;
const effectsMode = () => state.settings.effects || 'calm';
const ambient = () => effectsMode() === 'live' && !reducedMotion;
const wantLoop = () => ambient() || bubbles.some((b) => b.burst);
function fitCanvas() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; }
function newBubble(atBottom) {
  return { x: Math.random() * canvas.width, y: atBottom ? canvas.height + 20 : Math.random() * canvas.height, r: 2 + Math.random() * 7,
    v: 0.25 + Math.random() * 0.7, t: Math.random() * 6, life: 1, burst: false };
}
function ensureLoop() {
  if (loopOn || !wantLoop()) return;
  loopOn = true;
  requestAnimationFrame(tickBubbles);
}
function releaseBubbles(x, y) {
  if (reducedMotion) return;
  for (let n = 0; n < 34; n++) bubbles.push({ x, y, r: 2 + Math.random() * 8, v: 1.6 + Math.random() * 3.2, vx: (Math.random() - 0.5) * 4, t: 0, life: 1, burst: true });
  ensureLoop();
}
function applyEffects() {
  const mode = effectsMode();
  document.body.classList.remove('fx-live', 'fx-calm', 'fx-minimal');
  document.body.classList.add(`fx-${mode}`);
  if (ambient()) { if (!bubbles.some((b) => !b.burst)) for (let n = 0; n < 22; n++) bubbles.push(newBubble(false)); }
  else for (let n = bubbles.length - 1; n >= 0; n--) if (!bubbles[n].burst) bubbles.splice(n, 1);
  ensureLoop();
}
function tickBubbles(ts) {
  if (!wantLoop()) { loopOn = false; ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
  if (document.hidden || document.body.classList.contains('idle') || ts - lastFrame < 33) { requestAnimationFrame(tickBubbles); return; } // 30 frames a second is plenty
  lastFrame = ts;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let n = bubbles.length - 1; n >= 0; n--) {
    const b = bubbles[n];
    b.y -= b.v; b.t += 0.03;
    b.x += b.burst ? b.vx * 0.5 : Math.sin(b.t) * 0.5;
    if (b.burst) { b.life -= 0.018; if (b.life <= 0) { bubbles.splice(n, 1); continue; } }
    else if (b.y < -20) Object.assign(b, newBubble(true));
    const a = (b.burst ? b.life : 1) * 0.35;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.2832);
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = `rgba(255,255,255,${a * 0.12})`; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.22, 0, 6.2832); ctx.fillStyle = `rgba(255,255,255,${a * 1.3})`; ctx.fill();
  }
  requestAnimationFrame(tickBubbles);
}

// ---------- rendering ----------
function compute() {
  const s = state.settings;
  list = L.sortGames(
    L.visible(state.games, { query: ui.query, filter: ui.filter, showUninstalled: s.showUninstalled, showHidden: s.showHidden }),
    ui.filter === 'recent' ? 'recent' : s.sort,
  );
  if (!list.some((g) => g.id === ui.sel)) ui.sel = list.length ? list[0].id : null;
}

function renderChrome() {
  const s = state.settings;
  document.querySelectorAll('#chips button').forEach((b) => {
    b.classList.toggle('on', b.dataset.filter === ui.filter);
    b.querySelector('em').textContent = L.visible(state.games, { filter: b.dataset.filter, showUninstalled: s.showUninstalled, showHidden: s.showHidden }).length;
  });
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.view === s.view));
  document.querySelectorAll('#tune input[name="sort"]').forEach((r) => { r.checked = r.value === s.sort; });
  $('chk-uninstalled').checked = !!s.showUninstalled;
  $('chk-hidden').checked = !!s.showHidden;
  $('chk-hide').checked = s.hideOnLaunch !== false;
  document.querySelectorAll('#tune input[name="effects"]').forEach((r) => { r.checked = r.value === effectsMode(); });
  applyEffects();

  const installed = state.games.filter((g) => g.installed).length;
  const stores = [state.sources.steam && state.sources.steam.found && 'Steam', state.sources.epic && state.sources.epic.found && 'Epic'].filter(Boolean).join(' + ');
  $('status').textContent = `${installed} installed · ${state.games.length} games${stores ? ` · ${stores}` : ''}${state.scanning ? ' · checking your drives…' : ''}${state.warnings && state.warnings.length ? ` · ${state.warnings.length} warning(s)` : ''}`;
  $('status').title = (state.warnings || []).join('\n');

  const empty = $('empty');
  empty.hidden = list.length > 0;
  if (!list.length) {
    const none = !state.games.length;
    $('empty-title').textContent = none ? (state.scanning ? 'Finding your games…' : 'Your cove is empty') : 'Nothing washed up here';
    $('empty-text').textContent = none && state.scanning ? 'Looking through your drives. This can take a moment if a drive was asleep.' : none
      ? (state.sources.steam && state.sources.steam.found ? 'No installed games found yet.' : 'No Steam or Epic install found.') + ' Use + to add a game or scan a folder, or drop an .exe on the window.'
      : 'No games match this search or filter.';
  }
}

function renderAll() {
  compute();
  renderChrome();
  if (state.settings.view === 'arc') layoutArc(); else renderReef();
  renderStage();
  renderHero();
}

function setViewAttr(view) { document.body.dataset.view = view === 'reef' ? 'reef' : 'arc'; }

// ---------- actions ----------
let persistTimer = null;
function select(id) {
  if (id === ui.sel || !list.some((g) => g.id === id)) return;
  ui.sel = id;
  if (state.settings.view === 'arc') layoutArc(); else renderReef();
  renderStage();
  renderHero();
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => call('settings:set', { key: 'selected', value: id }), 700);
}

function step(n) {
  if (!list.length) return;
  const len = list.length;
  const i = wraps() ? (((index() + n) % len) + len) % len : Math.max(0, Math.min(len - 1, index() + n));
  select(list[i].id);
}

const recentLaunch = new Map();
async function play(id) {
  const g = list.find((x) => x.id === id) || state.games.find((x) => x.id === id);
  if (!g || Date.now() - (recentLaunch.get(id) || 0) < 2000) return;
  recentLaunch.set(id, Date.now());
  const rect = $('btn-play').getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  const result = await call('library:launch', id);
  if (result && result.ok) {
    const ring = document.createElement('div');
    ring.className = 'ring';
    ring.style.left = `${x}px`; ring.style.top = `${y}px`;
    $('burst').appendChild(ring);
    setTimeout(() => ring.remove(), 1000);
    releaseBubbles(x, y);
    $('logo').classList.add('launching');
    setTimeout(() => $('logo').classList.remove('launching'), 1100);
  }
  apply(result);
}

async function toggleFavorite(id) { apply(await call('library:fav', id)); }

function setView(view) {
  if (state.settings.view === view) return;
  state.settings.view = view;
  setViewAttr(view);
  renderAll();
  call('settings:set', { key: 'view', value: view });
}

async function setting(key, value) {
  state.settings[key] = value;
  renderAll();
  call('settings:set', { key, value });
}

function setFilter(f) { ui.filter = f; renderAll(); }

// ---------- popovers ----------
const POPS = ['tune', 'addmenu', 'menu'];
function closePops(except) { POPS.forEach((id) => { if (id !== except) $(id).hidden = true; }); }
function placePop(el, x, y) {
  el.hidden = false;
  el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8))}px`;
  el.style.right = 'auto';
}
function openMenu(id, x, y) {
  menuGame = state.games.find((g) => g.id === id);
  if (!menuGame) return;
  closePops('menu');
  const menu = $('menu');
  menu.querySelector('[data-m="hide"]').textContent = menuGame.hidden ? 'Unhide' : 'Hide';
  menu.querySelector('[data-m="cover"]').hidden = menuGame.source !== 'manual';
  menu.querySelector('[data-m="remove"]').hidden = menuGame.source !== 'manual';
  placePop(menu, x, y);
}

async function scanFolder() {
  const r = await call('library:scan');
  if (r && !r.canceled) showScan(r.found);
}
function showScan(found) {
  if (!found.length) { toast('No new games found there.'); return; }
  scanFound = found;
  $('scan-list').innerHTML = found.map((g, n) => `<label><input type="checkbox" data-i="${n}" checked><span>${esc(g.name)}</span><small>${esc(g.exe)}</small></label>`).join('');
  $('modal').hidden = false;
}

// ---------- command palette ----------
let palItems = [];
let palIndex = 0;
function commands() {
  const s = state.settings;
  return [
    { t: state.settings.view === 'arc' ? 'Switch to Reef view' : 'Switch to Cove view', run: () => setView(s.view === 'arc' ? 'reef' : 'arc') },
    { t: 'Add a game…', run: async () => apply(await call('library:add-exe')) },
    { t: 'Scan a folder for games…', run: scanFolder },
    { t: 'Refresh library', run: async () => apply(await call('library:refresh')) },
    { t: s.showUninstalled ? 'Hide uninstalled games' : 'Show uninstalled games', run: () => setting('showUninstalled', !s.showUninstalled) },
    { t: 'Show favorites', run: () => setFilter('favorites') },
    { t: 'Show everything', run: () => { ui.query = ''; $('search').value = ''; setFilter('all'); } },
  ];
}
function buildPalette(q) {
  const pool = state.games.filter((g) => !g.hidden || state.settings.showHidden);
  let games;
  if (q.trim()) games = pool.map((g) => ({ g, s: L.fuzzy(q, g.name) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.g);
  else games = L.sortGames(pool.filter((g) => g.installed), 'recent').slice(0, 6);
  const cmds = commands().filter((c) => !q.trim() || L.fuzzy(q, c.t) >= 0);
  palItems = [...games.map((g) => ({ kind: 'game', g })), ...cmds.map((c) => ({ kind: 'cmd', c }))];
  palIndex = Math.min(palIndex, Math.max(0, palItems.length - 1));
  let html = '', shown = '';
  palItems.forEach((it, n) => {
    const section = it.kind === 'game' ? (q.trim() ? 'Games' : 'Jump back in') : 'Commands';
    if (section !== shown) { shown = section; html += `<div class="pal-sep">${section}</div>`; }
    if (it.kind === 'game') {
      const bg = it.g.hasCover ? `background-image:url('${esc(asset('cover', it.g.id))}')` : `background-image:linear-gradient(160deg,hsl(${L.hue(it.g.name)} 50% 34%),hsl(${L.hue(it.g.name)} 55% 14%))`;
      html += `<div class="pal-item${n === palIndex ? ' on' : ''}" data-n="${n}"><i style="${bg}"></i><span class="t">${esc(it.g.name)}</span><small>${esc(it.g.installed ? SOURCE_NAME[it.g.source] : it.g.status)}</small></div>`;
    } else html += `<div class="pal-item${n === palIndex ? ' on' : ''}" data-n="${n}"><span class="t">${esc(it.c.t)}</span></div>`;
  });
  $('pal-list').innerHTML = html;
  const on = $('pal-list').querySelector('.pal-item.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function openPalette() { closePops(); $('palette').hidden = false; $('pal-input').value = ''; palIndex = 0; buildPalette(''); $('pal-input').focus(); }
function closePalette() { $('palette').hidden = true; }
async function runPalette(n, justSelect) {
  const it = palItems[n];
  if (!it) return;
  closePalette();
  if (it.kind === 'cmd') { it.c.run(); return; }
  if (!list.some((g) => g.id === it.g.id)) { ui.query = ''; $('search').value = ''; ui.filter = 'all'; compute(); if (!list.some((g) => g.id === it.g.id)) await setting('showUninstalled', true); }
  ui.sel = it.g.id;
  renderAll();
  if (!justSelect && it.g.installed) play(it.g.id);
}

// ---------- wiring ----------
const wheelGate = { at: 0 };
$('arc').addEventListener('wheel', (e) => {
  e.preventDefault();
  if (Date.now() - wheelGate.at < 110) return;
  wheelGate.at = Date.now();
  step(e.deltaY + e.deltaX > 0 ? 1 : -1);
}, { passive: false });

let drag = null;
$('arc').addEventListener('pointerdown', (e) => { drag = { x: e.clientX, moved: false }; });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (Math.abs(e.clientX - drag.x) > cardWidth() * 0.5) { step(e.clientX < drag.x ? 1 : -1); drag.x = e.clientX; drag.moved = true; }
});
window.addEventListener('pointerup', () => setTimeout(() => { drag = null; }, 0));

$('track').addEventListener('click', (e) => {
  const card = e.target.closest('.acard');
  if (!card || (drag && drag.moved)) return;
  if (card.dataset.id === ui.sel) play(card.dataset.id); else select(card.dataset.id);
});
$('track').addEventListener('contextmenu', (e) => {
  const card = e.target.closest('.acard');
  if (card) { e.preventDefault(); select(card.dataset.id); openMenu(card.dataset.id, e.clientX, e.clientY); }
});

const grid = $('reef-grid');
grid.addEventListener('click', (e) => { const c = e.target.closest('.rcard'); if (c) select(c.dataset.id); });
grid.addEventListener('dblclick', (e) => { const c = e.target.closest('.rcard'); if (c) play(c.dataset.id); });
grid.addEventListener('contextmenu', (e) => {
  const c = e.target.closest('.rcard');
  if (c) { e.preventDefault(); select(c.dataset.id); openMenu(c.dataset.id, e.clientX, e.clientY); }
});
grid.addEventListener('mousemove', (e) => {
  const c = e.target.closest('.rcard');
  if (!c) return;
  const r = c.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
  c.style.setProperty('--ry', `${((px - 0.5) * 14).toFixed(2)}deg`);
  c.style.setProperty('--rx', `${((0.5 - py) * 14).toFixed(2)}deg`);
  c.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
  c.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
});
grid.addEventListener('mouseout', (e) => {
  const c = e.target.closest('.rcard');
  if (c && !c.contains(e.relatedTarget)) { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); }
});

$('btn-play').addEventListener('click', () => { if (ui.sel) play(ui.sel); });
$('btn-fav').addEventListener('click', () => { if (ui.sel) toggleFavorite(ui.sel); });
$('btn-more').addEventListener('click', (e) => {
  e.stopPropagation();
  const r = e.currentTarget.getBoundingClientRect();
  if (ui.sel) openMenu(ui.sel, r.left, r.top - 170);
});
$('menu').addEventListener('click', async (e) => {
  const item = e.target.closest('[data-m]');
  if (!item || !menuGame) return;
  $('menu').hidden = true;
  const id = menuGame.id;
  const channel = { folder: 'library:open-folder', hide: 'library:hide', cover: 'library:set-cover', remove: 'library:remove' }[item.dataset.m];
  if (item.dataset.m === 'cover') bust[id] = Date.now();
  apply(await call(channel, id));
});

$('chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setFilter(b.dataset.filter); });
$('views').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });
$('search').addEventListener('input', (e) => { ui.query = e.target.value; renderAll(); });
$('btn-refresh').addEventListener('click', async () => apply(await call('library:refresh')));
$('btn-log').addEventListener('click', () => call('app:open-log'));
$('btn-tune').addEventListener('click', (e) => { e.stopPropagation(); closePops('tune'); $('tune').hidden = !$('tune').hidden; });
$('btn-add').addEventListener('click', (e) => { e.stopPropagation(); closePops('addmenu'); $('addmenu').hidden = !$('addmenu').hidden; });
$('addmenu').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-add]');
  if (!b) return;
  $('addmenu').hidden = true;
  if (b.dataset.add === 'exe') apply(await call('library:add-exe')); else scanFolder();
});
$('tune').addEventListener('change', (e) => {
  if (e.target.name === 'sort') setting('sort', e.target.value);
  else if (e.target.id === 'chk-uninstalled') setting('showUninstalled', e.target.checked);
  else if (e.target.id === 'chk-hidden') setting('showHidden', e.target.checked);
  else if (e.target.name === 'effects') setting('effects', e.target.value);
  else if (e.target.id === 'chk-hide') setting('hideOnLaunch', e.target.checked);
});
document.addEventListener('click', (e) => { if (!e.target.closest('.pop')) closePops(); });

$('scan-cancel').addEventListener('click', () => { $('modal').hidden = true; });
$('scan-add').addEventListener('click', async () => {
  const picked = [...document.querySelectorAll('#scan-list input:checked')].map((box) => scanFound[Number(box.dataset.i)]);
  $('modal').hidden = true;
  if (picked.length) apply(await call('library:add-many', picked));
});

$('pal-input').addEventListener('input', (e) => { palIndex = 0; buildPalette(e.target.value); });
$('pal-list').addEventListener('click', (e) => { const it = e.target.closest('.pal-item'); if (it) runPalette(Number(it.dataset.n)); });
$('palette').addEventListener('mousedown', (e) => { if (e.target === $('palette')) closePalette(); });

// keyboard
document.addEventListener('keydown', (e) => {
  const typing = document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'text';
  if (!$('palette').hidden) {
    if (e.key === 'Escape') closePalette();
    else if (e.key === 'ArrowDown') { e.preventDefault(); palIndex = Math.min(palItems.length - 1, palIndex + 1); buildPalette($('pal-input').value); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palIndex = Math.max(0, palIndex - 1); buildPalette($('pal-input').value); }
    else if (e.key === 'Enter') runPalette(palIndex, e.shiftKey);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape') {
    if (!$('modal').hidden) $('modal').hidden = true;
    else if (POPS.some((id) => !$(id).hidden)) closePops();
    else if (ui.query) { ui.query = ''; $('search').value = ''; renderAll(); }
    document.activeElement.blur();
    return;
  }
  if (typing) { if (e.key === 'Enter' && ui.sel) { play(ui.sel); document.activeElement.blur(); } return; }
  const key = e.key.toLowerCase();
  if (key === '/') { e.preventDefault(); $('search').focus(); }
  else if (key === 'g') setView(state.settings.view === 'arc' ? 'reef' : 'arc');
  else if (key === 'f' && ui.sel) toggleFavorite(ui.sel);
  else if (e.key === 'Enter' && ui.sel) play(ui.sel);
  else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  else if (e.key === 'Home' && list.length) select(list[0].id);
  else if (e.key === 'End' && list.length) select(list[list.length - 1].id);
  else if (e.key === 'PageDown') { e.preventDefault(); step(8); }
  else if (e.key === 'PageUp') { e.preventDefault(); step(-8); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && state.settings.view === 'reef') {
    e.preventDefault();
    const cards = [...grid.children];
    const top = cards[0] && cards[0].offsetTop;
    const cols = Math.max(1, cards.findIndex((c) => c.offsetTop !== top) < 0 ? cards.length : cards.findIndex((c) => c.offsetTop !== top));
    step(e.key === 'ArrowDown' ? cols : -cols);
  }
});

// dropping files or folders anywhere adds them
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; $('drop').hidden = false; } });
window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('drop').hidden = true;
  const paths = [...e.dataTransfer.files].map((f) => { try { return api.pathForFile(f); } catch { return ''; } }).filter(Boolean);
  if (!paths.length) return;
  const r = await call('library:drop', paths);
  if (!r) return;
  apply(r);
  if (r.found && r.found.length) showScan(r.found);
});

// controller: d-pad / left stick to browse, A play, X favorite, Y jump
const pad = { held: {}, last: 0 };
function pollGamepad() {
  const p = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
  if (p) {
    const now = Date.now();
    const down = (i) => p.buttons[i] && p.buttons[i].pressed;
    const left = down(14) || p.axes[0] < -0.6, right = down(15) || p.axes[0] > 0.6;
    if ((left || right) && now - pad.last > 170) { step(right ? 1 : -1); pad.last = now; }
    [[0, () => ui.sel && play(ui.sel)], [2, () => ui.sel && toggleFavorite(ui.sel)], [3, openPalette], [4, () => step(-8)], [5, () => step(8)]].forEach(([i, fn]) => {
      if (down(i) && !pad.held[i]) fn();
      pad.held[i] = down(i);
    });
  }
  requestAnimationFrame(pollGamepad);
}
window.addEventListener('gamepadconnected', () => { toast('Controller connected'); requestAnimationFrame(pollGamepad); });

// While the window is being dragged bigger or smaller, drop the expensive effects (see body.resizing in
// style.css) so the page keeps up with the window edge instead of showing black borders.
let resizeTimer = null;
let resizeFrame = 0;
window.addEventListener('resize', () => {
  document.body.classList.add('resizing');
  if (!resizeFrame) resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; fitCanvas(); if (state.settings.view === 'arc') layoutArc(); });
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => document.body.classList.remove('resizing'), 180);
});

// While another window has focus (say, a game), pause anything that animates on its own.
window.addEventListener('blur', () => document.body.classList.add('idle'));
window.addEventListener('focus', () => document.body.classList.remove('idle'));

// ---------- start ----------
fitCanvas();
api.on('library-changed', (next) => apply({ state: next }));
api.on('toast', (text) => toast(text));
(async () => {
  apply(await call('library:get'));
  const gpu = await call('app:gpu');
  if (gpu) {
    const on = gpu.compositing.startsWith('enabled');
    $('gpu-status').textContent = on ? 'Graphics: drawn by your GPU' : `Graphics: software drawing (${gpu.compositing}). This uses your CPU; try Minimal effects.`;
  }
})();
})();
