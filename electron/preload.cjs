const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("vibe", {
  getStartupProject: () => ipcRenderer.invoke("project:startup"),
  selectProject: () => ipcRenderer.invoke("project:select"),
  createProject: (prompt) => ipcRenderer.invoke("project:create", { prompt }),
  rescanProject: (root) => ipcRenderer.invoke("project:rescan", { root }),
  showInFolder: (root) => ipcRenderer.invoke("project:show-in-folder", { root }),
  startPreview: (root) => ipcRenderer.invoke("preview:start", { root }),
  setPreviewViewport: (webContentsId, preset) =>
    ipcRenderer.invoke("preview:set-viewport", { webContentsId, preset }),
  stopPreview: () => ipcRenderer.invoke("preview:stop"),
  installDependencies: (root) => ipcRenderer.invoke("project:install", { root }),
  runCodex: (payload) => ipcRenderer.invoke("codex:run", payload),
  listSnapshots: (root) => ipcRenderer.invoke("snapshots:list", { root }),
  restoreSnapshot: (root, snapshotId) =>
    ipcRenderer.invoke("snapshots:restore", { root, snapshotId }),
  getRuntimeInfo: () => ipcRenderer.invoke("runtime:info"),
  getProxySettings: () => ipcRenderer.invoke("proxy:get"),
  setProxySettings: (settings) => ipcRenderer.invoke("proxy:set", settings),
  exportWebsite: (root, kind) =>
    ipcRenderer.invoke("website:export", { root, kind }),
  showExportInFolder: (filePath) =>
    ipcRenderer.invoke("website:show-export", { filePath }),
  onCodexActivity: (callback) => subscribe("codex:activity", callback),
  onPreviewLog: (callback) => subscribe("preview:log", callback),
  onInstallProgress: (callback) =>
    subscribe("project:install-progress", callback),
  onExportProgress: (callback) =>
    subscribe("website:export-progress", callback)
});
