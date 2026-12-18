/**
 * `koring-res://` 自定义协议：让渲染进程以「资源引用」方式使用本地文件
 * （不再把图片以 BASE64 dataURL 传入渲染进程 / 写入配置文件）。
 *
 * 权限/安全约束：
 * - 只允许 host 为 `userdata`，即仅服务 app.getPath('userData') 目录；
 * - 只允许文件名以 `background-custom` 开头的受管壁纸文件（白名单）；
 * - realpath 二次校验目标必须位于 userData 之内（防目录穿越 / 符号链接）；
 * - 以流方式返回文件（stream），渲染进程按需解码，主进程不产生 base64 副本。
 */

import electron from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { isManagedBackgroundFile, isPathInside, mimeForFile } from './core/background-image';
import { imageCacheDir, isManagedImageCacheFile } from './core/image-proxy';
import { createLogger } from './core/logger';

const { protocol, app } = electron;

const log = createLogger('resource-protocol');

export const RESOURCE_SCHEME = 'koring-res';

/**
 * 可用主机：
 * - `userdata`：userData 下的受管壁纸文件（白名单 background-custom*）；
 * - `cache`：远端图片代理落盘的降采样缓存（白名单 40 位 sha1 + jpg/png）。
 */
const HOST_USERDATA = 'userdata';
const HOST_CACHE = 'cache';

/** 必须在 app ready 之前调用（privileged scheme 注册） */
export function registerResourceSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: RESOURCE_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

/** 把请求 URL 解析为「允许访问的绝对路径」，任何越权/不合法一律返回 null */
function resolveTarget(url: URL): string | null {
  let relative: string;
  try {
    relative = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '');
  } catch {
    return null;
  }

  // 路径穿越 / 绝对路径直接拒绝；只接受单层文件名
  if (!relative || relative.includes('..') || path.isAbsolute(relative)) {
    log.warn(`拒绝非法路径: ${relative}`);
    return null;
  }
  const fileName = path.basename(relative);
  if (fileName !== relative) {
    log.warn(`拒绝多层级路径: ${relative}`);
    return null;
  }

  if (url.host === HOST_USERDATA) {
    if (!isManagedBackgroundFile(fileName)) {
      log.warn(`拒绝白名单外壁纸文件: ${fileName}`);
      return null;
    }
    const userDataDir = app.getPath('userData');
    const target = path.join(userDataDir, fileName);
    if (!isPathInside(userDataDir, target)) {
      log.warn(`拒绝越权文件: ${target}`);
      return null;
    }
    return target;
  }

  if (url.host === HOST_CACHE) {
    if (!isManagedImageCacheFile(fileName)) {
      log.warn(`拒绝白名单外缓存文件: ${fileName}`);
      return null;
    }
    const cacheDir = imageCacheDir();
    const target = path.join(cacheDir, fileName);
    if (!isPathInside(cacheDir, target)) {
      log.warn(`拒绝越权缓存文件: ${target}`);
      return null;
    }
    return target;
  }

  log.warn(`拒绝未知主机: ${url.host}`);
  return null;
}

/** 只用到请求头里的 range，按结构最小化声明，避免依赖具体运行时类型 */
interface ResourceRequestLike {
  headers: { get(name: string): string | null };
}

/** 以流方式返回本地文件（支持 Range，视频背景靠它 seek） */
async function serveLocalFile(target: string, request: ResourceRequestLike): Promise<Response> {
  const stat = await fs.promises.stat(target);
  if (!stat.isFile()) {
    log.warn(`文件不存在: ${target}`);
    return new Response('Not Found', { status: 404 });
  }

  const mime = mimeForFile(target);
  const baseHeaders = {
    'content-type': mime,
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
  };

  // Range 支持：视频背景靠 seek/分段请求播放，<video> 会带 Range 头；
  // 图片同样受益（无害）。单个区间足够（Chromium 不会请求多区间）。
  const rangeHeader = request.headers.get('range');
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (match) {
      let start = match[1] ? Number.parseInt(match[1], 10) : 0;
      let end = match[2] ? Number.parseInt(match[2], 10) : stat.size - 1;
      // 后缀区间：bytes=-N（最后 N 字节）
      if (!match[1] && match[2]) {
        const suffix = Number.parseInt(match[2], 10);
        start = Math.max(0, stat.size - suffix);
        end = stat.size - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || end < start || start >= stat.size) {
        return new Response(null, {
          status: 416,
          headers: { 'content-range': `bytes */${stat.size}` },
        });
      }
      end = Math.min(end, stat.size - 1);
      const partial = Readable.toWeb(fs.createReadStream(target, { start, end })) as unknown as BodyInit;
      log.debug(`服务资源(分段) ${path.basename(target)} [${start}-${end}]/${stat.size}B, ${mime}`);
      return new Response(partial, {
        status: 206,
        headers: {
          ...baseHeaders,
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'content-length': String(end - start + 1),
        },
      });
    }
  }

  const body = Readable.toWeb(fs.createReadStream(target)) as unknown as BodyInit;
  log.debug(`服务资源 ${path.basename(target)} (${stat.size}B, ${mime})`);
  return new Response(body, {
    status: 200,
    headers: {
      ...baseHeaders,
      'content-length': String(stat.size),
    },
  });
}

/** app ready 之后调用：注册协议处理器 */
export function registerResourceProtocol(): void {
  protocol.handle(RESOURCE_SCHEME, async (request) => {
    try {
      const target = resolveTarget(new URL(request.url));
      if (!target) return new Response('Forbidden', { status: 403 });
      return await serveLocalFile(target, request);
    } catch (e) {
      log.error(`协议请求处理失败: ${request.url}`, e);
      return new Response('Not Found', { status: 404 });
    }
  });
}

/** 生成 userData 壁纸文件的协议 URL（fileName 需已通过白名单校验） */
export function backgroundResourceUrl(fileName: string): string {
  return `${RESOURCE_SCHEME}://userdata/${encodeURIComponent(fileName)}`;
}
