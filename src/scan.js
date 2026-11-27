'use strict';
const path = require('path');
const { Worker } = require('worker_threads');

// Scans Steam, Epic and the given files on a worker thread, so a sleeping or slow drive can never freeze the window.
// Resolves { steam, epic, exists }. Rejects if the scan fails or takes longer than timeoutMs.
function runScan(options, { timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    let worker;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (worker) worker.terminate().catch(() => {});
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('Scanning your drives took too long.')), timeoutMs);
    try { worker = new Worker(path.join(__dirname, 'scan-worker.js'), { workerData: options }); }
    catch (err) { finish(reject, err); return; }
    worker.once('message', (result) => finish(resolve, result));
    worker.once('error', (err) => finish(reject, err));
    worker.once('exit', (code) => finish(reject, new Error(`Scan stopped unexpectedly (code ${code}).`)));
  });
}

module.exports = { runScan };
