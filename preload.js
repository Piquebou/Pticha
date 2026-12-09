const { contextBridge, ipcRenderer, webFrame } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  platform: process.platform,
  setUnread: (n) => ipcRenderer.send("unread", n),
  loopbackStart: (path) => ipcRenderer.invoke("loopback-start", path),
  loopbackWait: () => ipcRenderer.invoke("loopback-wait"),
  loopbackCancel: () => ipcRenderer.send("loopback-cancel"),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  focus: () => ipcRenderer.send("focus"),
  localKey: (name) => ipcRenderer.invoke("local-key", name),
  setTheme: (mode) => ipcRenderer.send("set-theme", mode),
  appVersion: () => ipcRenderer.invoke("app-version"),
  setLanguage: (lang) => ipcRenderer.send("set-language", ["fr", "es"].includes(lang) ? lang : "en"),
  setZoom: (factor) => { const f = Number(factor); if (f >= 0.5 && f <= 2) webFrame.setZoomFactor(f); },
  setCloseToTray: (enabled) => ipcRenderer.send("set-close-to-tray", enabled === true),
  getAutostart: () => ipcRenderer.invoke("get-autostart"),
  setAutostart: (enabled) => ipcRenderer.invoke("set-autostart", enabled === true),
  onFlush: (fn) => ipcRenderer.on("flush", async () => { try { await fn(); } finally { ipcRenderer.send("flushed"); } }),
});
