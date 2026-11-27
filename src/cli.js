#!/usr/bin/env node
'use strict';
const { detectSteam, watchSteam, launchGame } = require('./steam');

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const options = { steamPath: valueOf('--steam'), includeTools: has('--all') };

const gb = (bytes) => (bytes ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : '-');
const date = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '-');

function print(result) {
  console.log('Crab Cove\n');
  if (!result.steam) {
    console.log(result.warnings.join('\n'));
    console.log('Pass the folder yourself with: --steam "C:\\Program Files (x86)\\Steam"');
    return;
  }
  console.log(`Steam: ${result.steam.path}  (found via ${result.steam.source})`);
  console.log('Libraries:');
  for (const lib of result.libraries) console.log(`  ${lib.path}`);
  const installed = result.games.filter((g) => g.installed);
  console.log(`\n${installed.length} installed, ${result.games.length - installed.length} not fully installed\n`);
  const width = Math.min(46, Math.max(10, ...result.games.map((g) => g.name.length)));
  console.log(`${'GAME'.padEnd(width)}  ${'APPID'.padEnd(8)}  ${'SIZE'.padEnd(8)}  ${'LAST PLAYED'.padEnd(11)}  STATUS`);
  for (const g of result.games) {
    console.log(`${g.name.slice(0, width).padEnd(width)}  ${g.appid.padEnd(8)}  ${gb(g.sizeOnDisk).padEnd(8)}  ${date(g.lastPlayed).padEnd(11)}  ${g.status}${g.updatePending ? ' (update pending)' : ''}${g.relocated ? ' [other library]' : ''}`);
  }
  for (const w of result.warnings) console.log(`\nwarning: ${w}`);
}

if (has('--problems')) {
  const r = detectSteam(options);
  const bad = r.games.filter((g) => !g.installed);
  console.log(bad.length ? `${bad.length} game(s) Steam lists but Crab Cove can't find on disk:\n` : 'No problems found.');
  for (const g of bad) console.log(`${g.name} (${g.appid}) - ${g.status}\n  record:   ${g.manifest}\n  expected: ${g.installPath}\n`);
} else if (has('--launch')) {
  console.log(`Opened ${launchGame(valueOf('--launch'))}`);
} else if (has('--watch')) {
  const watcher = watchSteam((result, diff) => {
    for (const g of diff.added) console.log(`+ ${g.name} (${g.appid})`);
    for (const g of diff.removed) console.log(`- ${g.name} (${g.appid})`);
    for (const g of diff.changed) console.log(`~ ${g.name} is now ${g.status}`);
  }, options);
  print(watcher.current);
  console.log('\nWatching for installs and uninstalls. Press Ctrl+C to stop.');
} else if (has('--json')) {
  console.log(JSON.stringify(detectSteam(options), null, 2));
} else {
  print(detectSteam(options));
}
