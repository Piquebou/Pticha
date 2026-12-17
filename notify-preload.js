// Quick-reply window: the only actions it may ask for (reply, open, mark as read, size); it receives plain texts.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("notify", {
  onAdd: (fn) => ipcRenderer.on("popup-add", (_e, d) => fn(d)),
  reply: (id, text) => ipcRenderer.send("popup-reply", String(id), String(text)),
  open: (id) => ipcRenderer.send("popup-open", String(id)),
  read: (id) => ipcRenderer.send("popup-read", String(id)),
  size: (height) => ipcRenderer.send("popup-size", Number(height) || 0),
});
