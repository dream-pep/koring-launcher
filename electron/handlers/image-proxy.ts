import electron from 'electron';
import { clearImageCache, getImageCacheInfo, resolveRemoteImage } from '../core/image-proxy';

const { ipcMain } = electron;

/**
 * 远端图片代理 IPC。
 * 渲染端把第三方图片地址交给主进程，拿回 `koring-res://cache/...` 内部地址：
 * 既绕开跨域，也避免原图按原始分辨率常驻解码内存。
 */
export function registerImageProxyHandlers() {
  ipcMain.handle('image:resolve', async (_event, payload?: { url?: string; maxEdge?: number }) => {
    try {
      const url = typeof payload?.url === 'string' ? payload.url.trim() : '';
      if (!url) return { success: true, data: null, error: null };
      // 本地可直接使用的地址不需要代理
      if (!/^https?:/i.test(url)) {
        return { success: true, data: { url, width: 0, height: 0, bytes: 0, cached: true }, error: null };
      }
      const maxEdge = typeof payload?.maxEdge === 'number' ? payload.maxEdge : 640;
      const data = await resolveRemoteImage(url, maxEdge);
      return { success: true, data, error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });

  // 缓存占用统计（设置 → 存储 → 图片缓存）
  ipcMain.handle('image:cache-info', () => {
    try {
      return { success: true, data: getImageCacheInfo(), error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });

  // 清空图片缓存：只删代理生成的哈希文件，返回释放的文件数与字节数
  ipcMain.handle('image:cache-clear', () => {
    try {
      return { success: true, data: clearImageCache(), error: null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });
}
