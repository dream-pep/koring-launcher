import electron from 'electron';
import { scanStorage, type StorageReport } from '../core/storage';
import { handleResult } from './ipc-result';

interface WinRef {
  mainWindow: electron.BrowserWindow | null;
}

export function registerStorageHandlers(win: WinRef) {
  // 并发去重：页面 keep-alive / React StrictMode 双触发时共享同一个进行中的扫描
  let inflight: Promise<StorageReport> | null = null;

  handleResult('storage:scan', async () => {
    if (inflight) return inflight;
    inflight = scanStorage((progress) => {
      win.mainWindow?.webContents.send('storage:progress', progress);
    });
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }, String);
}
