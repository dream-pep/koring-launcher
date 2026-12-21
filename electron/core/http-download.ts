import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

export interface HttpDownloadOptions {
  userAgent: string;
  /** 预期大小（字节）；> 0 时下载完校验，也作为没有 content-length 时的总量 */
  expectedSize: number;
  onProgress: (transferred: number, total: number) => void;
  /** 错误文案前缀：'下载' → 「下载重定向次数过多」「下载失败：HTTP 404」；留空 → 「重定向次数过多」「HTTP 404」 */
  label?: string;
  /** socket 空闲超时（数据流动时自动重置），默认 30 秒 */
  timeoutMs?: number;
}

/** 下载到文件：跟随最多 5 次重定向，按 content-length 回报进度，完成后校验大小 */
export function downloadToFile(url: string, dest: string, options: HttpDownloadOptions): Promise<void> {
  const { userAgent, expectedSize, onProgress, label = '', timeoutMs = 30_000 } = options;
  return new Promise<void>((resolve, reject) => {
    const request = (target: string, redirects: number): void => {
      const lib = target.startsWith('https:') ? https : http;
      const req = lib.get(target, { headers: { 'User-Agent': userAgent, Accept: '*/*' } }, (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirects >= 5) {
            reject(new Error(`${label}重定向次数过多`));
            return;
          }
          request(new URL(res.headers.location, target).toString(), redirects + 1);
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(label ? `${label}失败：HTTP ${status}` : `HTTP ${status}`));
          return;
        }
        const total = Number(res.headers['content-length'] ?? expectedSize) || expectedSize;
        let transferred = 0;
        const stream = fs.createWriteStream(dest);
        res.on('data', (chunk: Buffer) => {
          transferred += chunk.length;
          onProgress(transferred, total);
        });
        res.on('error', reject);
        stream.on('error', reject);
        stream.on('finish', () => {
          stream.close(() => {
            if (expectedSize > 0 && transferred !== expectedSize) {
              reject(new Error(`安装包大小不符（${transferred}/${expectedSize}）`));
              return;
            }
            resolve();
          });
        });
        res.pipe(stream);
      });
      req.on('error', reject);
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error('下载超时'));
      });
    };
    request(url, 0);
  });
}
