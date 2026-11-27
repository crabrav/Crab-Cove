'use strict';
// Runs the slow part of a scan (touching every drive) away from the window, on its own thread.
const fs = require('fs');
const { parentPort, workerData } = require('worker_threads');
const { detectSteam } = require('./steam');
const { detectEpic } = require('./epic');

const exists = {};
for (const file of workerData.files || []) {
  try { exists[file] = fs.statSync(file).isFile(); } catch { exists[file] = false; }
}
parentPort.postMessage({ steam: detectSteam(workerData.steamOptions || {}), epic: detectEpic(workerData.epicOptions || {}), exists });
