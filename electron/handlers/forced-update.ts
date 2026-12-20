import electron from 'electron';
import { forcedUpdateService } from '../core/forced-update';
import { handleResult } from './ipc-result';

/**
 * 强制升级（强下载版本页面）IPC handler。
 * - 状态变化广播到所有窗口（forced-update:status），渲染端驱动大圆环进度
 * - forced-update:prepare 进入页面时调用（解析目标版本 + 检查本地已有安装包 + 开始下载）
 * - forced-update:install 点击「立即安装」（不校验，直接静默安装；dev 下仅重启）
 */
export function registerForcedUpdateHandlers() {
  forcedUpdateService.init((status) => {
    for (const win of electron.BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('forced-update:status', status);
      }
    }
  });

  handleResult('forced-update:prepare', async (payload?: { targetVersion?: string }) => {
    return await forcedUpdateService.prepare(payload?.targetVersion);
  }, String);

  handleResult('forced-update:install', async () => {
    return await forcedUpdateService.install();
  }, String);

  handleResult('forced-update:getState', () => forcedUpdateService.getStatus(), String);
}
