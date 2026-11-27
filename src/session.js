'use strict';
// Follows one launched game: waits for it to start, then for it to close.
// The two lookups are passed in so this can be tested without Windows.

function createSession({
  names = new Set(), steamAppId = null, listProcesses, steamRunningAppId, now = Date.now,
  startTimeoutMs = 120000, endMisses = 2, onStart = () => {}, onEnd = () => {}, onTimeout = () => {},
}) {
  let state = 'waiting'; // waiting -> running -> done
  let misses = 0;
  let startedAt = 0;
  const launchedAt = now();

  // true / false, or null when nothing could be read (then we change nothing)
  async function isRunning() {
    let readable = false;
    if (steamAppId && steamRunningAppId) {
      try {
        const id = await steamRunningAppId();
        if (id !== null && id !== undefined) { readable = true; if (String(id) === String(steamAppId)) return true; }
      } catch { /* fall through */ }
    }
    if (names.size && listProcesses) {
      try {
        const running = await listProcesses();
        if (running) { readable = true; for (const n of names) if (running.has(n)) return true; }
      } catch { /* fall through */ }
    }
    return readable ? false : null;
  }

  async function step() {
    if (state === 'done') return state;
    const running = await isRunning();
    if (running === null) return state;
    if (state === 'waiting') {
      if (running) { state = 'running'; startedAt = now(); misses = 0; onStart(); }
      else if (now() - launchedAt > startTimeoutMs) { state = 'done'; onTimeout(); }
    } else if (state === 'running') {
      if (running) misses = 0;
      else if (++misses >= endMisses) { state = 'done'; onEnd({ playedMs: now() - startedAt }); }
    }
    return state;
  }

  return { step, get state() { return state; }, cancel() { state = 'done'; } };
}

// Calls session.step() every pollMs until the session is done. Returns a stop function.
function poll(session, pollMs = 4000) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await session.step(); } finally { busy = false; }
    if (session.state === 'done') clearInterval(timer);
  };
  const timer = setInterval(tick, pollMs);
  tick();
  return () => { clearInterval(timer); session.cancel(); };
}

module.exports = { createSession, poll };
