import electron from 'electron';
const { ipcMain, app } = electron;
import * as fs from 'fs';
import { getConfig, saveConfig, updateConfig, type AppConfig, configPath } from '../config';
import { resetStartupCache } from '../core/launcher-api';
import { isKoringDeviceServiceEnabled } from '../core/koring-device';
import { terracottaService } from '../core/terracotta';
import { createLogger } from '../core/logger';

const log = createLogger('handlers/config');

interface WinRef {
  mainWindow: electron.BrowserWindow | null;
}

export function registerConfigHandlers(win: WinRef) {
  ipcMain.handle('config:get', () => {
    try {
      const config = getConfig();
      return { success: true, data: config, error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });

  ipcMain.handle('config:save', (_event, config: AppConfig) => {
    try {
      saveConfig(config);
      return { success: true, data: null, error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });

  // 广播防抖：输入框/滑块每键触发 update 时，不立刻全树广播（避免整页重渲染打断交互），
  // 合并到 250ms 后只广播一次最新配置；渲染端乐观更新保证即时反馈。
  let broadcastTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleBroadcast = () => {
    if (broadcastTimer) clearTimeout(broadcastTimer);
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null;
      if (win.mainWindow && !win.mainWindow.isDestroyed()) {
        win.mainWindow.webContents.send('config:changed', getConfig());
      }
    }, 250);
  };

  // 主进程权威更新：渲染进程提交 { section, patch } 补丁，
  // 主进程深度合并到内存配置 → debounce 稀疏写盘 → 防抖广播完整配置给所有渲染进程
  ipcMain.handle('config:update', (_event, payload: { section: string; patch: unknown }) => {
    try {
      const { section, patch } = payload;
      const config = updateConfig({ [section]: patch } as Record<string, unknown>);
      scheduleBroadcast();

      // KoringDevice 开关 / OOBE 完成状态变化：
      // - 清掉启动检查缓存，让下一次检查按新值决定是否请求 /device/status；
      // - 按开关启停陶瓦联机（关闭服务后 Koring Link 不可用）。
      if (section === 'koringDevice' || section === 'oobe') {
        resetStartupCache();
        if (isKoringDeviceServiceEnabled()) {
          void terracottaService.ensureReady().catch((e) => {
            log.warn(
              `[terracotta] 开启 KoringDevice 服务后准备联机失败：${e instanceof Error ? e.message : String(e)}`,
            );
          });
        } else {
          void terracottaService.stop().catch((e) => {
            log.warn(
              `[terracotta] 关闭 KoringDevice 服务后停止联机失败：${e instanceof Error ? e.message : String(e)}`,
            );
          });
        }
      }

      return { success: true, data: config, error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });

  ipcMain.handle('config:reset', () => {
    try {
      const filePath = configPath();
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      app.relaunch();
      app.exit(0);
      return { success: true, data: null, error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });
}
