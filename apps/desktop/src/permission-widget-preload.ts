import { contextBridge, ipcRenderer } from "electron";

import {
  PERMISSION_WIDGET_INPUT_CHANNEL,
  PERMISSION_WIDGET_RENDER_CHANNEL,
} from "./ipc/channels.ts";

contextBridge.exposeInMainWorld("permissionWidget", {
  onState: (listener: (state: unknown) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, state: unknown) => listener(state);
    ipcRenderer.on(PERMISSION_WIDGET_RENDER_CHANNEL, wrapped);
    return () => ipcRenderer.removeListener(PERMISSION_WIDGET_RENDER_CHANNEL, wrapped);
  },
  send: (input: unknown) => ipcRenderer.send(PERMISSION_WIDGET_INPUT_CHANNEL, input),
});
