import { clearImageCache, getImageCacheInfo, resolveRemoteImage } from '../core/image-proxy';
import { handleResult } from './ipc-result';

/**
 * 远端图片代理 IPC。
 * 渲染端把第三方图片地址交给主进程，拿回 `koring-res://cache/...` 内部地址：
 * 既绕开跨域，也避免原图按原始分辨率常驻解码内存。
 */
export function registerImageProxyHandlers() {
  handleResult('image:resolve', async (payload?: { url?: string; maxEdge?: number }) => {
    const url = typeof payload?.url === 'string' ? payload.url.trim() : '';
    if (!url) return null;
    // 本地可直接使用的地址不需要代理
    if (!/^https?:/i.test(url)) return { url, width: 0, height: 0, bytes: 0, cached: true };
    const maxEdge = typeof payload?.maxEdge === 'number' ? payload.maxEdge : 640;
    return resolveRemoteImage(url, maxEdge);
  }, String);

  // 缓存占用统计（设置 → 存储 → 图片缓存）
  handleResult('image:cache-info', () => getImageCacheInfo(), String);

  // 清空图片缓存：只删代理生成的哈希文件，返回释放的文件数与字节数
  handleResult('image:cache-clear', () => clearImageCache(), String);
}
