'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ALLOWED_URI = /^(steam|com\.epicgames\.launcher):\/\//i;

function openUri(uri) {
  if (!ALLOWED_URI.test(uri)) throw new Error('That launch link is not allowed.');
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', uri]]
    : process.platform === 'darwin' ? ['open', [uri]] : ['xdg-open', [uri]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

function openExe(exe, args = [], onError = () => {}) {
  if (!fs.existsSync(exe)) throw new Error('The game file no longer exists.');
  const child = spawn(exe, args, { cwd: path.dirname(exe), detached: true, stdio: 'ignore' });
  child.on('error', onError); // e.g. a game that needs admin rights: let the caller retry another way
  child.unref();
}

module.exports = { openUri, openExe };
