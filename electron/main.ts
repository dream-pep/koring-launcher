import electron from 'electron';
import path from 'path';
import fs from 'fs';
import { registerConfigHandlers } from './handlers/config';
import { registerAuthHandlers } from './handlers/auth';
import { registerInstallHandlers } from './handlers/install';
import { registerLaunchHandlers } from './handlers/launch';
import { registerModsHandlers } from './handlers/mods';
import { registerInstanceHandlers } from './handlers/instance';
import { registerInstanceModsHandlers } from './handlers/instance-mods';
import { registerInstanceAssetsHandlers } from './handlers/instance-assets';
import { registerCrashAnalysisHandlers } from './handlers/crash-analysis';
import { registerBackgroundHandlers } from './handlers/background';
import { registerTaskHandlers } from './handlers/task';
import { registerSystemHandlers } from './handlers/system';
import { registerWindowHandlers } from './handlers/window';
import { registerCrashHandlers, reportCrash, setupCrashListeners } from './handlers/crash-monitor';
import { registerKoringAuthHandlers } from './handlers/koring-auth';
import { registerLauncherApiHandlers } from './handlers/launcher-api';
import { startupCheck, startDeviceHeartbeat, stopDeviceHeartbeat } from './core/launcher-api';
import { isKoringDeviceServiceEnabled } from './core/koring-device';
import { migrateAccountStorage } from './core/account-migration';
import { registerJavaHandlers } from './handlers/java';
import { registerNewsHandlers } from './handlers/news';
import { registerUpdateHandlers } from './handlers/update';
import { registerForcedUpdateHandlers } from './handlers/forced-update';
import { registerTerracottaHandlers } from './handlers/terracotta';
import { registerStorageHandlers } from './handlers/storage';
import { registerImageProxyHandlers } from './handlers/image-proxy';
import { startImageCacheAutoSweep, stopImageCacheAutoSweep } from './core/image-proxy';
import { terracottaService } from './core/terracotta';
import { updateService } from './updater';
import { saveConfig, configExists, getConfig, flushConfig, configPath } from './config';
import { findCachedBackgroundRaw, optimizeBackgroundFile, recoverBackgroundFromDataUrl, screenMaxEdge } from './core/background-image';
import { registerResourceSchemePrivileges, registerResourceProtocol } from './resource-protocol';
import { installNavigationGuards } from './security';
import {
  DEEP_LINK_PROTOCOL,
  findDeepLink,
  handleDeepLink,
  registerDeepLinkHandlers,
} from './deep-link';import { createLogger, setDebugModeProvider, installIpcLogging, registerRendererLogBridge } from './core/logger';
import { loadEnv } from './core/env';
import { dataBasePath } from './core/paths';

const { app } = electron;

const isDev = !app.isPackaged;

// 环境变量（.env）最先加载：Account API 的地址与密钥、OIDC 端点等都从这里读取；
// 真实操作系统环境变量优先级更高（CI / 运维注入不会被文件覆盖）
loadEnv();

// 统一日志：debug 模式（config.advanced.debugMode）→ 控制台 + userData/koring.log；
// dev（未打包）运行下直接写进程 stdout/stderr，日志实时输出到启动它的终端；否则仅控制台
const log = createLogger('main');
setDebugModeProvider(() => {
  try {
    return getConfig()?.advanced?.debugMode === true;
  } catch {
    return false;
  }
});
// 全局包装 ipcMain.handle：所有 IPC 流程自动带 channel/耗时/成败日志（须在 handler 注册前调用）
installIpcLogging();

// GPU acceleration flags
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// 自定义资源协议（koring-res://）特权注册：必须在 app ready 之前完成
registerResourceSchemePrivileges();
installNavigationGuards(isDev);

// ---------- koring:// 深链协议 ----------
// 单实例锁：浏览器唤醒启动器时会再起一个进程，它必须把 argv 里的深链转交给已有实例后立刻退出
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  log.info('检测到启动器已在运行，本实例退出（深链转交给已有实例）');
  app.exit(0);
}

/** 启动参数里携带的深链（Windows 下由系统追加在 argv 末尾） */
const startupDeepLink = findDeepLink(process.argv);

const win: { mainWindow: electron.BrowserWindow | null; splashWindow: electron.BrowserWindow | null } = {
  mainWindow: null,
  splashWindow: null,
};

/**
 * 把 koring:// 注册为系统默认协议处理程序。
 * 打包后直接关联 app 本体；开发模式（electron .）需要把入口脚本一并传给系统，
 * 否则浏览器唤醒时只会拉起一个空的 electron 可执行文件。
 */
function registerDeepLinkProtocolClient(): void {
  try {
    if (process.defaultApp) {
      const entry = process.argv[1];
      if (!entry) return;
      app.setAsDefaultProtocolClient(DEEP_LINK_PROTOCOL, process.execPath, [path.resolve(entry)]);
    } else {
      app.setAsDefaultProtocolClient(DEEP_LINK_PROTOCOL);
    }
    log.info(`已注册 ${DEEP_LINK_PROTOCOL}:// 协议处理程序`);
  } catch (e) {
    log.warn(`注册 ${DEEP_LINK_PROTOCOL}:// 协议失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

registerDeepLinkProtocolClient();

// 第二个实例被拉起（浏览器点链接时）：把 argv 中的深链转交给本实例，然后它自己退出
app.on('second-instance', (_event, argv) => {
  const link = findDeepLink(argv);
  if (link) {
    handleDeepLink(link, win);
    return;
  }
  // 没有深链时只做窗口聚焦
  if (win.mainWindow && !win.mainWindow.isDestroyed()) {
    if (win.mainWindow.isMinimized()) win.mainWindow.restore();
    win.mainWindow.show();
    win.mainWindow.focus();
  }
});

// macOS 通过 open-url 事件投递深链（Windows/Linux 走 argv）
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url, win);
});

// 首次启动标记（由 runStartupChecks 决定）；窗口每次加载/刷新时随 config:preload 一起推送
let isFirstLaunchFlag = false;

// 迁移旧版「安装目录」存储 → userData（仅打包模式）。配置必须存 userData 才能跨重装/更新
// 存活：NSIS 每次重装/升级会经旧卸载器删除整个安装目录（RMDir /r），/KEEP_APP_DATA 只保护 %APPDATA%。
// 复制而非移动，避免破坏用户已有文件；userData 已有目标文件则跳过。
function migrateLegacyFiles(): void {
  if (!app.isPackaged) return;
  const exeDir = path.dirname(app.getPath('exe'));
  const src = path.join(exeDir, 'Koring.yml');
  if (!fs.existsSync(src)) return;
  const dest = path.join(app.getPath('userData'), 'Koring.yml');
  if (fs.existsSync(dest)) return;
  try {
    fs.copyFileSync(src, dest);
    log.info(`[migrate] 已复制 Koring.yml ${src} → ${dest}`);
  } catch (e) {
    log.error('[migrate] 复制 Koring.yml 失败:', e);
  }
}

// Startup checks: .minecraft dir + config file + first launch detection
function runStartupChecks(): { isFirstLaunch: boolean; config: ReturnType<typeof getConfig> } {
  // 数据基准：开发→项目根；Windows 打包→exe 目录；Linux/AppImage→userData（exe 目录是只读挂载）
  const dataPath = dataBasePath();

  // 1. Ensure .minecraft directory exists
  const minecraftDir = path.join(dataPath, '.minecraft');
  if (!fs.existsSync(minecraftDir)) {
    fs.mkdirSync(minecraftDir, { recursive: true });
  }

  // 2. Check if config exists, if not create with defaults
  const hasConfig = configExists();
  const isFirstLaunch = !hasConfig;

  // 3. Load (or create) config（getConfig 会缓存到主进程内存，成为唯一权威）
  const config = getConfig();
  if (isFirstLaunch) {
    // 首次启动：全量写入，确保配置文件在安装目录可见（稀疏保存下全默认不落盘）
    saveConfig(config, true);
  }

  return { isFirstLaunch, config };
}

// 迁移旧版「配置里存 BASE64 dataURL」→ 「存文件路径」：
// 优先使用 userData 里已有的原始缓存；没有缓存时直接把 dataURL 解码落盘，
// 保证任意旧配置都能改写成文件路径（显示内容与原 dataURL 完全一致）。
function migrateBackgroundDataUrlToPath(config: ReturnType<typeof getConfig>): void {
  const bg = config?.background;
  if (!bg || bg.bgType !== 'image' || typeof bg.image !== 'string' || !bg.image.startsWith('data:')) {
    return;
  }
  try {
    const userDataDir = app.getPath('userData');
    const raw = findCachedBackgroundRaw(userDataDir) ?? recoverBackgroundFromDataUrl(bg.image, userDataDir);
    if (!raw) return;
    const result = optimizeBackgroundFile(raw, screenMaxEdge());
    if (!result || !result.filePath) return;
    bg.image = result.filePath;
    saveConfig(config);
    log.info(`[background] 迁移：dataURL → 文件路径 ${result.filePath}`);
  } catch (e) {
    log.error('[background] 背景配置迁移失败:', e);
  }
}

// 根据调试/运行状态自动选择窗口图标：
// - 开发调试（未打包）：直接使用 public/icons/dev/ 下的 dev 图标
// - 打包运行：electron-builder 构建时 switch-icon 已把对应模式图标复制到 build/
function getWindowIconPath(): string | undefined {
  if (!app.isPackaged) {
    return path.join(__dirname, '../public/icons/dev/icon.ico');
  }
  const packagedIcon = path.join(__dirname, '../build/icon.ico');
  return fs.existsSync(packagedIcon) ? packagedIcon : undefined;
}

function createSplashWindow(): electron.BrowserWindow {
  const iconPath = getWindowIconPath();

  const splash = new electron.BrowserWindow({
    width: 480,
    height: 320,
    transparent: true,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (isDev) {
    splash.loadURL('http://localhost:1420/splash.html');
  } else {
    splash.loadFile(path.join(__dirname, '../dist/splash.html'));
  }

  return splash;
}

function createMainWindow(): electron.BrowserWindow {
  const iconPath = getWindowIconPath();

  const main = new electron.BrowserWindow({
    width: 1100,
    height: 700,
    minWidth: 800,
    minHeight: 600,
    frame: false,
    transparent: false,
    resizable: true,
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  if (isDev) {
    main.loadURL('http://localhost:1420');
  } else {
    main.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // 每次页面加载完成（含 Ctrl+R / F5 刷新、HMR 全量重载）都推送【最新权威配置】给渲染端：
  // - 用 getConfig()（主进程内存权威）而非启动时的快照，刷新后拿到的是当前值而不是过期快照
  // - 监听器挂在具体窗口实例上，后续重建的窗口（如 macOS activate）也能收到
  main.webContents.on('did-finish-load', () => {
    if (main.isDestroyed()) return;
    main.webContents.send('config:preload', { config: getConfig(), isFirstLaunch: isFirstLaunchFlag });
    // Linux 打包但并非以 AppImage 方式运行（无 APPIMAGE 环境变量）→ 提示影响更新组件
    if (app.isPackaged && process.platform === 'linux' && !process.env.APPIMAGE) {
      main.webContents.send('runtime:notice', {
        kind: 'linux-appimage-unpacked',
        message: '您并未解包安装，这可能会影响更新组件的运行',
      });
    }
  });

  main.on('maximize', () => {
    main.webContents.send('window:resized');
  });

  main.on('unmaximize', () => {
    main.webContents.send('window:resized');
  });

  return main;
}

function registerAllHandlers() {
  registerConfigHandlers(win);
  registerAuthHandlers();
  registerInstallHandlers(win);
  registerLaunchHandlers(win);
  registerModsHandlers();
  registerInstanceHandlers(win);
  registerBackgroundHandlers();
  registerInstanceModsHandlers();
  registerInstanceAssetsHandlers();
  registerCrashAnalysisHandlers();
  registerTaskHandlers(win);
  registerSystemHandlers();
  registerWindowHandlers(win);
  registerCrashHandlers();
  registerKoringAuthHandlers();
  registerLauncherApiHandlers();
  registerJavaHandlers();
  registerNewsHandlers();
  registerUpdateHandlers();
  registerForcedUpdateHandlers();
  registerTerracottaHandlers(win);
  registerStorageHandlers(win);
  registerImageProxyHandlers();
}

app.whenReady().then(async () => {
  log.info('应用就绪，开始初始化主进程');
  registerAllHandlers();
  registerResourceProtocol();
  registerRendererLogBridge();
  log.info('IPC handlers / 资源协议 / 渲染日志桥注册完成');

  // Migrate legacy install-dir config back to userData before anything reads them
  migrateLegacyFiles();

  // 账户数据迁移：旧 Koring 凭据 → 独立 koring-account.json；清理伪微软账户；旧明文 → 加密
  await migrateAccountStorage();

  // Run startup checks before creating windows
  const { isFirstLaunch, config } = runStartupChecks();
  isFirstLaunchFlag = isFirstLaunch;
  log.info(`启动检查完成 isFirstLaunch=${isFirstLaunch} 配置路径=${configPath()}`);

  // 旧配置中 background.image 若是 BASE64 dataURL → 落盘优化并改写为文件路径
  migrateBackgroundDataUrlToPath(config);

  // 1. Show splash immediately（先于设备校验/联机组件等后台任务创建，启动画面尽早出现）
  win.splashWindow = createSplashWindow();
  log.info('Splash 窗口已创建');

  // 进程启动即做一次「设备 + 版本」校验（Account API）：结果进 30s 缓存，
  // 渲染端挂载 ActivationGate 时立即拿到，黑名单/禁激活的阻断画面无需等待网络往返；
  // 同时让日志在窗口出现前就留下这次校验的记录（失败不影响启动，交由渲染端提示）
  void startupCheck()
    .then((r) =>
      log.info(
        `[launcher-api] 启动校验：block=${r.block ?? 'none'} 设备=${r.device.ok ? '查询成功' : `失败(${r.device.error})`} ` +
          `版本=${r.policy.ok ? '查询成功' : `失败(${r.policy.error})`} ` +
          `开发者模式=${r.device.data?.developer_mode ? '开' : '关'}`,
      ),
    )
    .catch((e) => log.warn(`[launcher-api] 启动校验异常：${String(e)}`));

  // 设备心跳：进程存活期间每 2 分钟 POST /device/report 上报一次本机信息
  // （保持 last_seen_at/report_count 新鲜；结果会广播给渲染端同步设备状态）
  startDeviceHeartbeat();

  // 图片缓存自动清理（无开关）：启动 5 秒后删一次超过 7 天未使用的缓存，之后每 12 小时一次
  startImageCacheAutoSweep();

  // 陶瓦联机：仅在 KoringDevice 服务开启时登记按需启动（不在此处安装/拉起本地服务，
  // 首次打开联机相关页面时再启动；未安装时 30 秒后后台预下载组件）
  // （关闭服务后 Koring Link 不可用；失败只记日志，不影响启动器启动）
  if (isKoringDeviceServiceEnabled()) {
    void terracottaService.ensureReady().catch((e) => {
      log.warn(`[terracotta] 启动检查失败：${e instanceof Error ? e.message : String(e)}`);
    });
  } else {
    log.info('[terracotta] KoringDevice 服务未启用，跳过联机组件自启');
  }

  // 2. Create main window in background
  //    （config:preload 推送已内置于 createMainWindow 的 did-finish-load 监听，
  //     每次加载/刷新都推送 getConfig() 的最新内存配置）
  win.mainWindow = createMainWindow();
  log.info('主窗口已创建（后台加载）');

  // 深链：注册 IPC 消费通道 + 加载完成后补投递排队中的链接
  registerDeepLinkHandlers(win);
  if (startupDeepLink) {
    handleDeepLink(startupDeepLink, win);
  }

  // 3. When main window finishes loading, wait a minimum time then transition
  let mainReady = false;
  let splashMinTimeDone = false;

  const closeSplash = () => {
    if (win.splashWindow && !win.splashWindow.isDestroyed()) {
      win.splashWindow.close();
      win.splashWindow = null;
      log.info('Splash 窗口已关闭');
    }
  };

  const tryTransition = () => {
    if (mainReady && splashMinTimeDone) {
      if (win.mainWindow && !win.mainWindow.isDestroyed()) {
        win.mainWindow.show();
        win.mainWindow.focus();
        log.info('主窗口已显示，切换完成');
      }
      closeSplash();
    }
  };

  win.mainWindow.once('ready-to-show', () => {
    mainReady = true;
    tryTransition();
  });

  // 主界面加载失败 / 渲染进程崩溃时 ready-to-show 不会来：先关掉置顶的 splash，
  // 崩溃窗口由 setupCrashListeners 弹出
  win.mainWindow.webContents.on('did-fail-load', (_event, errorCode, _desc, _url, isMainFrame) => {
    if (isMainFrame && errorCode !== -3 && !mainReady) closeSplash();
  });
  win.mainWindow.webContents.on('render-process-gone', () => {
    if (!mainReady) closeSplash();
  });

  // 兜底：60 秒还没准备好（卡在加载中），关掉 splash 并弹崩溃窗口给出重启 / 退出的出口
  setTimeout(() => {
    if (mainReady || !win.splashWindow || win.splashWindow.isDestroyed()) return;
    log.warn('[startup] 主窗口 60 秒内没有准备好，关闭 splash');
    closeSplash();
    reportCrash({
      timestamp: new Date().toISOString(),
      type: 'load-failed',
      message: '主界面 60 秒内没有加载完成',
    });
  }, 60_000);

  // Setup crash listeners on main window
  setupCrashListeners(win.mainWindow);

  // Minimum splash display time (1.5s)
  setTimeout(() => {
    splashMinTimeDone = true;
    tryTransition();
  }, 1500);

  // 延迟静默检查更新（避开启动加载，不抢带宽；开发模式在 updater.init 内自动跳过）
  setTimeout(() => {
    log.info('触发启动静默更新检查');
    updateService.check(false).catch((e) => {
      log.error('[updater] 启动静默检查失败:', e);
    });
  }, 12000);
});

// 陶瓦联机服务在退出前优雅关闭（/panic?peaceful=true），否则后台 worker 会残留
let terracottaQuitHandled = false;

app.on('before-quit', (event) => {
  stopDeviceHeartbeat();
  stopImageCacheAutoSweep();

  if (terracottaQuitHandled) return;

  terracottaQuitHandled = true;
  event.preventDefault();
  void terracottaService
    .stop()
    .catch((e) => {
      log.warn(`[terracotta] 退出前停止服务失败：${e instanceof Error ? e.message : String(e)}`);
    })
    .finally(() => {
      flushConfig();
      app.quit();
    });
});

app.on('window-all-closed', () => {
  log.info('所有窗口已关闭，flush 配置并退出');
  flushConfig();
  app.quit();
});

app.on('activate', () => {
  if (electron.BrowserWindow.getAllWindows().length === 0) {
    log.info('activate：重建主窗口');
    win.mainWindow = createMainWindow();
  }
});
