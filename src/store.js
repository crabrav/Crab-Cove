'use strict';
// Everything Crab Cove remembers: manual games, favorites, hidden games, launch times, settings.
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = () => process.env.CRAB_COVE_DATA
  || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'CrabCove');

const defaults = () => ({
  version: 1,
  manual: [],
  favorites: [],
  hidden: [],
  lastLaunched: {},
  names: {},
  playtime: {},
  cache: null,
  settings: { showUninstalled: false, showHidden: false, sort: 'recent', view: 'arc', selected: '', effects: 'calm', hideOnLaunch: true },
});

function createStore(file = path.join(dataDir(), 'crabcove.json')) {
  let data = defaults();
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { ...defaults(), ...saved, settings: { ...defaults().settings, ...saved.settings } };
  } catch { /* first run or unreadable file: start fresh */ }

  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    } catch { /* never crash because the disk said no */ }
  };

  // Adds id to the list if missing, removes it if present. Returns true when it is now in the list.
  const toggle = (list, id) => {
    const i = data[list].indexOf(id);
    if (i >= 0) data[list].splice(i, 1); else data[list].push(id);
    save();
    return i < 0;
  };

  return { get data() { return data; }, file, save, toggle };
}

module.exports = { createStore };
