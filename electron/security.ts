import electron from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { createLogger } from './core/logger';

const { app, shell } = electron;
const log = createLogger('security');

/** 开发模式下页面来自 Vite 服务 */
const DEV_ORIGIN = 'http://localhost:1420';
/** 打包后页面来自 dist 目录（与 main.ts 的 loadFile 路径一致） */
const DIST_DIR = path.resolve(__dirname, '../dist');

/** 只允许交给系统浏览器打开 https 链接（不带账号密码） */
export function isSafeExternalUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** 用系统浏览器打开外部链接；非 https 一律拒绝并记日志 */
export async function openExternalSafely(raw: unknown): Promise<boolean> {
  if (!isSafeExternalUrl(raw)) {
    log.warn(`已拒绝打开外部链接：${String(raw).slice(0, 200)}`);
    return false;
  }
  await shell.openExternal(raw);
  return true;
}

/** 是否是启动器自己的页面（开发：Vite 服务；打包：dist 目录下的本地文件） */
export function isAppPageUrl(raw: string, isDev: boolean, distDir = DIST_DIR): boolean {
  try {
    const url = new URL(raw);
    if (isDev && url.origin === DEV_ORIGIN) return true;
    if (url.protocol !== 'file:') return false;
    // Windows 路径不区分大小写（盘符大小写可能不一致）
    const normalize = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
    const file = normalize(path.resolve(fileURLToPath(url)));
    const root = normalize(path.resolve(distDir));
    return file === root || file.startsWith(root + path.sep);
  } catch {
    return false;
  }
}

/**
 * 所有窗口统一的导航限制（在 app ready 之前调用一次）：
 * - window.open / target=_blank：不开新窗口，https 链接交给系统浏览器；
 * - 页面跳转：只能留在启动器自己的页面，外部 https 链接改由系统浏览器打开；
 * - 不允许挂 <webview>。
 */
export function installNavigationGuards(isDev: boolean): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      void openExternalSafely(url);
      return { action: 'deny' };
    });

    contents.on('will-navigate', (event, url) => {
      if (isAppPageUrl(url, isDev)) return;
      event.preventDefault();
      void openExternalSafely(url);
    });

    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
  });
}
