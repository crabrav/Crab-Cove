'use strict';
// Epic Games Launcher keeps one JSON ".item" file per installed game.
const fs = require('fs');
const path = require('path');

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

function manifestDir(options = {}) {
  if (options.epicManifestDir) return options.epicManifestDir;
  if (process.env.EPIC_MANIFEST_DIR) return process.env.EPIC_MANIFEST_DIR;
  const base = process.env.ProgramData || (process.platform === 'win32' ? 'C:\\ProgramData' : null);
  return base ? path.join(base, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests') : null;
}

// Returns { found, games, warnings }. Never throws.
function detectEpic(options = {}) {
  const dir = manifestDir(options);
  const warnings = [];
  if (!dir || !isDir(dir)) return { found: false, games: [], warnings };
  const games = [];
  for (const file of fs.readdirSync(dir).filter((f) => /\.item$/i.test(f))) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\ufeff/, ''));
      const appName = m.AppName;
      if (!appName || !m.DisplayName) continue;
      if (m.MainGameAppName && m.MainGameAppName !== appName) continue;           // DLC
      if (Array.isArray(m.AppCategories) && !m.AppCategories.includes('games')) continue; // engines, tools
      const installPath = m.InstallLocation || null;
      const folderExists = !!installPath && isDir(installPath);
      const incomplete = m.bIsIncompleteInstall === true;
      games.push({
        id: `epic:${appName}`,
        source: 'epic',
        appName,
        name: m.DisplayName,
        installPath,
        exe: installPath && m.LaunchExecutable ? path.join(installPath, m.LaunchExecutable) : null,
        installed: folderExists && !incomplete,
        status: incomplete ? 'incomplete' : folderExists ? 'installed' : 'files missing',
        sizeOnDisk: Number(m.InstallSize) || 0,
        launchUri: `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=launch&silent=true`,
      });
    } catch (err) { warnings.push(`Skipped Epic manifest ${file}: ${err.message}`); }
  }
  games.sort((a, b) => a.name.localeCompare(b.name));
  return { found: true, games, warnings };
}

module.exports = { detectEpic };
