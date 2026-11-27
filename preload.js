'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const INVOKE = new Set([
  'library:get', 'library:refresh', 'library:launch', 'library:fav', 'library:hide', 'library:remove',
  'library:open-folder', 'library:add-exe', 'library:scan', 'library:add-many', 'library:drop',
  'library:set-cover', 'settings:set', 'app:gpu', 'app:open-log',
]);
const EVENTS = new Set(['library-changed', 'toast']);

contextBridge.exposeInMainWorld('api', {
  invoke: (channel, payload) => {
    if (!INVOKE.has(channel)) throw new Error(`Blocked channel: ${channel}`);
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, callback) => {
    if (!EVENTS.has(channel)) throw new Error(`Blocked channel: ${channel}`);
    ipcRenderer.on(channel, (_event, data) => callback(data));
  },
  // kind: cover | hero | logo | icon. Served by the crab:// handler in the main process.
  assetUrl: (kind, id) => `crab://${kind}/${encodeURIComponent(id)}`,
  pathForFile: (file) => webUtils.getPathForFile(file),
});
