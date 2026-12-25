import electron from 'electron';
import { CRASH_WINDOW_IPC_NAMESPACES, isAllowedIpcChannel } from './shared/ipc-channels';
const { contextBridge, ipcRenderer } = electron;

/** 通用 invoke / on / send 只放行本窗口用得到的通道 */
const allowed = (channel: unknown): channel is string => isAllowedIpcChannel(channel, CRASH_WINDOW_IPC_NAMESPACES);

contextBridge.exposeInMainWorld('electronAPI', {
  invoke: (channel: string, ...args: unknown[]) =>
    allowed(channel)
      ? ipcRenderer.invoke(channel, ...args)
      : Promise.reject(new Error(`不允许的 IPC 通道：${String(channel)}`)),

  on: (channel: string, callback: (...args: unknown[]) => void) => {
    if (!allowed(channel)) return () => {};
    const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },

  send: (channel: string, ...args: unknown[]) => {
    if (allowed(channel)) ipcRenderer.send(channel, ...args);
  },

  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('crash:closeWindow'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onResized: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('window:resized', handler);
    return () => ipcRenderer.removeListener('window:resized', handler);
  },

  getTheme: () => ipcRenderer.invoke('window:getTheme'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
});
