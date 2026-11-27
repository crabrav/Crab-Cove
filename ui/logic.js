// Pure view logic, shared by the window and the tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrabLogic = factory();
})(this, function () {
  const SOURCES = ['steam', 'epic', 'manual'];

  function visible(games, { query = '', filter = 'all', showUninstalled = false, showHidden = false } = {}) {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      if (!showUninstalled && !g.installed) return false;
      if (!showHidden && g.hidden) return false;
      if (filter === 'favorites' && !g.favorite) return false;
      if (filter === 'recent' && !g.lastPlayed) return false;
      if (SOURCES.includes(filter) && g.source !== filter) return false;
      return !q || g.name.toLowerCase().includes(q);
    });
  }

  function sortGames(games, sort) {
    const byName = (a, b) => a.name.localeCompare(b.name);
    const out = games.slice();
    if (sort === 'name') return out.sort(byName);
    if (sort === 'size') return out.sort((a, b) => (b.sizeOnDisk || 0) - (a.sizeOnDisk || 0) || byName(a, b));
    return out.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || byName(a, b)); // recent
  }

  function hue(name) {
    let h = 0;
    for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360;
    return h;
  }

  function initials(name) {
    const words = String(name).replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
  }

  function formatSize(bytes) {
    if (!bytes) return '';
    const gb = bytes / 1024 ** 3;
    return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
  }

  function formatDuration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `${Math.max(1, minutes)}m`;
    const h = Math.floor(minutes / 60);
    return minutes % 60 ? `${h}h ${minutes % 60}m` : `${h}h`;
  }

  function timeAgo(ms, now = Date.now()) {
    if (!ms) return 'Never played';
    const days = Math.floor((now - ms) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 31) return `${days} days ago`;
    if (days < 365) return `${Math.floor(days / 30)} months ago`;
    return `${Math.floor(days / 365)} years ago`;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Palette search. Matches a substring ("garry") or word initials ("gm", "cod", "cs2").
  // -1 = no match, higher = better.
  function fuzzy(query, text) {
    const q = String(query).trim().toLowerCase();
    const t = String(text).toLowerCase();
    if (!q) return 0;
    const at = t.indexOf(q);
    if (at >= 0) return 1000 - at - t.length * 0.01;
    const letters = q.replace(/\s+/g, '');
    const words = t.split(/[^a-z0-9]+/).filter(Boolean);
    let used = 0;
    for (const w of words) {
      if (used >= letters.length) break;
      let n = 0;
      while (used + n < letters.length && w[n] === letters[used + n]) n++;
      if (n) used += n; // this word's first letter(s) matched; otherwise skip the word
    }
    return used === letters.length ? 500 - words.length : -1;
  }

  // Where a card sits in the arc. o = offset from the selected card; x and z are in card widths.
  function arcPose(o) {
    const a = Math.abs(o);
    const s = Math.sign(o);
    return {
      x: s * (a === 0 ? 0 : 0.92 + (a - 1) * 0.5),
      z: -a * 0.34,
      ry: -s * Math.min(a, 3) * 17,
      scale: a === 0 ? 1.14 : Math.max(0.6, 1 - a * 0.07),
      opacity: a <= 4 ? 1 : Math.max(0, 1 - (a - 4) * 0.45),
      brightness: a === 0 ? 1 : Math.max(0.28, 0.82 - a * 0.14),
    };
  }

  function hexToHsl(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    let h = 0, sat = 0;
    if (d) {
      sat = d / (1 - Math.abs(2 * l - 1));
      h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h, s: sat, l };
  }

  // The color a game glows with: its cover's accent, or a stable one made from its name.
  function accentCss(game) {
    return game.accent || `hsl(${hue(game.name)} 78% 60%)`;
  }

  // A second color next to the accent, for gradients.
  function partnerCss(game, degrees = 42) {
    const c = hexToHsl(game.accent);
    const h = c ? c.h : hue(game.name);
    return `hsl(${Math.round((h + degrees) % 360)} 85% 62%)`;
  }

  return { visible, sortGames, hue, initials, formatSize, formatDuration, timeAgo, escapeHtml, fuzzy, arcPose, hexToHsl, accentCss, partnerCss };
});
