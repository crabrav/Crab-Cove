'use strict';
// A small log file, so an intermittent problem leaves evidence behind.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 200 * 1024;

function createLogger(file) {
  const write = (line) => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try {
        if (fs.statSync(file).size > MAX_BYTES) { // keep the newest half
          const tail = fs.readFileSync(file, 'utf8').slice(-MAX_BYTES / 2);
          fs.writeFileSync(file, tail.slice(tail.indexOf('\n') + 1));
        }
      } catch { /* no file yet */ }
      fs.appendFileSync(file, `${new Date().toISOString()}  ${line}\n`);
    } catch { /* logging must never break the app */ }
  };
  return { file, log: (message) => write(String(message)) };
}

module.exports = { createLogger };
