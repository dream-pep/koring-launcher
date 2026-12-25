import electron from 'electron';
import { MAIN_WINDOW_IPC_NAMESPACES, isAllowedIpcChannel } from './shared/ipc-channels';
const { contextBridge, ipcRenderer } = electron;

/** 通用 invoke / on / send 只放行本窗口用得到的通道 */
const allowed = (channel: unknown): channel is string => isAllowedIpcChannel(channel, MAIN_WINDOW_IPC_NAMESPACES);

// 按当前窗口实际像素需求计算壁纸长边上限（含高分屏余量），
// 主进程据此把大图压到「屏幕可见」尺寸后落盘（配置只存文件路径，不存 BASE64）。
function computeMaxEdge(): number {
  const dpr = window.devicePixelRatio || 1;
  const css = Math.max(window.innerWidth || 1280, window.innerHeight || 800);
  const target = Math.round(Math.max(css, 1920) * dpr * 1.1);
  return Math.min(4096, Math.max(1920, target));
}

contextBridge.exposeInMainWorld('electronAPI', {
  // Generic IPC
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

  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  openDevTools: () => ipcRenderer.invoke('window:openDevTools'),
  onResized: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('window:resized', handler);
    return () => ipcRenderer.removeListener('window:resized', handler);
  },

  // Theme
  getTheme: () => ipcRenderer.invoke('window:getTheme'),

  // Config preloading
  onConfigPreload: (callback: (data: { config: unknown; isFirstLaunch: boolean }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { config: unknown; isFirstLaunch: boolean }) => callback(data);
    ipcRenderer.on('config:preload', handler);
    return () => ipcRenderer.removeListener('config:preload', handler);
  },

  // Config changed broadcast (authoritative full config from main process)
  onConfigChanged: (callback: (config: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, config: unknown) => callback(config);
    ipcRenderer.on('config:changed', handler);
    return () => ipcRenderer.removeListener('config:changed', handler);
  },

  // 主进程运行时提示（如 Linux 未以 AppImage 方式运行，影响更新组件）
  onRuntimeNotice: (callback: (notice: { kind: string; message: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, notice: { kind: string; message: string }) => callback(notice);
    ipcRenderer.on('runtime:notice', handler);
    return () => ipcRenderer.removeListener('runtime:notice', handler);
  },

  // 背景图 — 选择本地图片：主进程复制到 userData、按窗口尺寸优化并落盘，
  // 返回【文件路径】（配置/Store 以路径保存，不使用 BASE64）。
  pickBackgroundImage: async (): Promise<string | null> => {
    const result = await ipcRenderer.invoke('dialog:openFile', {
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
    });
    // dialog:openFile 现在统一返回 { success, data }
    const picked = result?.success ? result.data : null;
    if (!picked) return null;
    const { srcPath } = picked as { srcPath: string };
    const imported = await ipcRenderer.invoke('background:import', {
      srcPath,
      maxEdge: computeMaxEdge(),
    });
    if (imported && imported.success && typeof imported.data?.filePath === 'string' && imported.data.filePath) {
      return imported.data.filePath;
    }
    return null;
  },

  // 背景视频 — 选择本地视频：复制到 userData 后返回文件路径（静音循环播放）。
  pickBackgroundVideo: async (): Promise<string | null> => {
    const result = await ipcRenderer.invoke('dialog:openFile', {
      filters: [{ name: '视频', extensions: ['mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov'] }],
    });
    const picked = result?.success ? result.data : null;
    if (!picked) return null;
    const { srcPath } = picked as { srcPath: string };
    const imported = await ipcRenderer.invoke('background:import-video', { srcPath });
    if (imported && imported.success && typeof imported.data?.filePath === 'string' && imported.data.filePath) {
      return imported.data.filePath;
    }
    return null;
  },

  // 删除受管背景文件（从多图轮播移除 / 更换视频）
  removeBackgroundFile: async (filePath: string): Promise<boolean> => {
    try {
      const result = await ipcRenderer.invoke('background:remove-file', { filePath });
      return Boolean(result && result.success && result.data?.removed);
    } catch {
      return false;
    }
  },

  // 清理全部受管背景文件（恢复默认背景）
  clearBackgroundFiles: async (): Promise<number> => {
    try {
      const result = await ipcRenderer.invoke('background:clear-files');
      return result && result.success ? Number(result.data?.removed) || 0 : 0;
    } catch {
      return 0;
    }
  },

  // 把配置文件/Store 中的壁纸值解析为可显示的资源引用：
  // data:/http(s):/file: 及 /、./ 相对 URL → 原样返回；
  // userData 内受管壁纸文件路径 → koring-res:// 协议 URL（流式读取，无 base64 副本）。
  resolveBackgroundResource: async (value: string): Promise<{ url: string | null; bytes: number }> => {
    try {
      const result = await ipcRenderer.invoke('background:resolve', { value });
      if (result && result.success && typeof result.data?.url === 'string' && result.data.url) {
        return { url: result.data.url, bytes: typeof result.data.bytes === 'number' ? result.data.bytes : 0 };
      }
    } catch {
      // fallthrough
    }
    return { url: null, bytes: 0 };
  },

  // 日志：渲染端经 IPC 汇入主进程统一日志（debug 模式写文件；否则仅控制台）
  log: (level: 'debug' | 'info' | 'warn' | 'error', scope: string, message: string) => {
    ipcRenderer.send('log:write', { level, scope, message });
  },

  // Open external URL in system browser
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

  // Crash monitoring — devtools only
  simulateCrash: () => ipcRenderer.invoke('crash:simulate'),
  testCrashDialog: () => ipcRenderer.invoke('crash:testDialog'),

  // Config reset
  resetConfig: () => ipcRenderer.invoke('config:reset'),

  // Koring Account 启动器 API（主进程发起：API KEY 与网络请求不下发到渲染层）
  launcherEnvInfo: () => ipcRenderer.invoke('launcher-api:env-info'),
  launcherDeviceCheck: (options?: { verifyStatus?: boolean }) =>
    ipcRenderer.invoke('launcher-api:device-check', { verifyStatus: options?.verifyStatus }),
  launcherVersionPolicy: (version?: string) => ipcRenderer.invoke('launcher-api:version-policy', { version }),
  launcherStartupCheck: (force = false, verifyStatus?: boolean) =>
    ipcRenderer.invoke('launcher-api:startup-check', { force, verifyStatus }),
  launcherDeviceUuid: () => ipcRenderer.invoke('launcher-api:device-uuid'),
  launcherDeviceStatus: () => ipcRenderer.invoke('launcher-api:device-status'),
  launcherDeviceReport: () => ipcRenderer.invoke('launcher-api:device-report'),
  launcherDeviceNotifications: () => ipcRenderer.invoke('launcher-api:device-notifications'),

  // Auto-update (main process: electron/updater.ts)
  checkForUpdates: (manual = false, targetVersion?: string) => ipcRenderer.invoke('update:check', { manual, targetVersion }),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  pauseUpdate: () => ipcRenderer.invoke('update:pause'),
  resumeUpdate: () => ipcRenderer.invoke('update:resume'),
  cancelUpdate: () => ipcRenderer.invoke('update:cancel'),
  quitAndInstall: () => ipcRenderer.invoke('update:quitAndInstall'),
  getUpdateState: () => ipcRenderer.invoke('update:getState'),
  getReleaseNotes: (tag?: string) => ipcRenderer.invoke('update:getReleaseNotes', { tag }),
  getUpdateChannels: () => ipcRenderer.invoke('update:getChannels'),
  setUpdateChannel: (channel: string) => ipcRenderer.invoke('update:setChannel', { channel }),
  setTestVersion: (version: string) => ipcRenderer.invoke('update:setTestVersion', { version }),
  compareVersions: (a: string, b: string) => ipcRenderer.invoke('update:compareVersions', { a, b }),
  onUpdateStatus: (callback: (data: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on('update:status', handler);
    return () => ipcRenderer.removeListener('update:status', handler);
  },

  // Forced update（强制升级页面：绕过 electron-updater 直下安装包 + 静默安装）
  prepareForcedUpdate: (targetVersion?: string) => ipcRenderer.invoke('forced-update:prepare', { targetVersion }),
  installForcedUpdate: () => ipcRenderer.invoke('forced-update:install'),
  getForcedUpdateState: () => ipcRenderer.invoke('forced-update:getState'),
  onForcedUpdateStatus: (callback: (data: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on('forced-update:status', handler);
    return () => ipcRenderer.removeListener('forced-update:status', handler);
  },

  // 陶瓦联机（Terracotta）：HTTP API 只在主进程访问 127.0.0.1，渲染端只收发状态
  terracottaStatus: () => ipcRenderer.invoke('terracotta:status'),
  terracottaInstall: (force = false) => ipcRenderer.invoke('terracotta:install', { force }),
  terracottaStart: (payload?: { player?: string }) => ipcRenderer.invoke('terracotta:start', payload),
  terracottaStop: () => ipcRenderer.invoke('terracotta:stop'),
  terracottaHost: (payload?: { player?: string; publicNodes?: string[] }) =>
    ipcRenderer.invoke('terracotta:host', payload),
  terracottaGuest: (payload: { room: string; player?: string; publicNodes?: string[] }) =>
    ipcRenderer.invoke('terracotta:guest', payload),
  terracottaReset: () => ipcRenderer.invoke('terracotta:reset'),
  terracottaOpenDir: () => ipcRenderer.invoke('terracotta:open-dir'),
  terracottaPickBinary: () => ipcRenderer.invoke('terracotta:pick-binary'),
  terracottaClearBinary: () => ipcRenderer.invoke('terracotta:clear-binary'),
  terracottaCheckNodes: (nodes?: string[]) => ipcRenderer.invoke('terracotta:check-nodes', { nodes }),
  onTerracottaStatus: (callback: (data: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on('terracotta:status', handler);
    return () => ipcRenderer.removeListener('terracotta:status', handler);
  },
  onTerracottaInstallProgress: (callback: (data: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on('terracotta:install-progress', handler);
    return () => ipcRenderer.removeListener('terracotta:install-progress', handler);
  },

  // koring:// 深链：浏览器点击 koring://room-join?code=… 唤醒启动器，主进程把房间码投递到这里
  consumeDeepLinks: () => ipcRenderer.invoke('deep-link:consume'),
  onDeepLinkRoomJoin: (callback: (payload: { type: string; code: string; id: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { type: string; code: string; id: string }) =>
      callback(payload);
    ipcRenderer.on('deep-link:room-join', handler);
    return () => ipcRenderer.removeListener('deep-link:room-join', handler);
  },
});
