'use strict';
// Real titles for Steam games whose local record only has a placeholder name. Results are cached.
async function resolveNames(games, store, fetchJson, { limit = 30, delayMs = 250 } = {}) {
  let resolved = 0;
  const todo = games.filter((g) => g.source === 'steam' && g.nameGuessed && !(g.appid in store.data.names)).slice(0, limit);
  for (const g of todo) {
    try {
      const json = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${g.appid}&filters=basic`);
      const entry = json && json[g.appid];
      store.data.names[g.appid] = entry && entry.success && entry.data && entry.data.name ? entry.data.name : null;
      if (store.data.names[g.appid]) resolved++;
    } catch { break; } // offline or rate limited: try again next launch
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  }
  if (todo.length) store.save();
  return resolved;
}

module.exports = { resolveNames };
