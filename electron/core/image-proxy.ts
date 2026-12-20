/**
 * 远端图片代理（主进程）。
 *
 * 为什么需要：渲染进程直连第三方图站（新闻封面 / 商店图）会被 CORS 拦，
 * 即便能显示，原图也会按原始分辨率长期占据解码内存。这里在主进程完成
 * 「抓取 → 降采样 → 重编码 → 落盘」，只把内部地址 `koring-res://cache/<hash>.<ext>`
 * 交给渲染端：既绕开跨域，渲染端也只解码屏幕实际需要的尺寸。
 *
 * 安全约束（对外部 URL 一律不信任）：
 * - 只允许 http / https；
 * - 拒绝环回 / 内网 / 链路本地地址（含 DNS 解析后的每个地址，防 SSRF）；
 * - 只接受 image/* 响应，源文件上限 12MB，超时 10s；
 * - 落盘文件名固定为 `sha1(url|maxEdge)`，协议层用白名单正则二次校验，
 *   因此渲染端无法通过这个 host 读到缓存目录之外的任何文件。
 */

import electron from 'electron';
import * as crypto from 'crypto';
import * as dns from 'dns/promises';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { createLogger } from './logger';
import type { ImageCacheInfo, ProxiedImage } from '../shared/image';
export type { ImageCacheInfo, ProxiedImage } from '../shared/image';

const { app, nativeImage } = electron;

const log = createLogger('image-proxy');

const CACHE_DIR_NAME = 'image-cache';
const FETCH_TIMEOUT_MS = 10_000;
/** 源文件体积上限：超过直接放弃（正常封面远小于这个值） */
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
/** 缓存新鲜期：过期后重新抓取（图片基本不变，7 天足够） */
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MAX_FILES = 400;
const CACHE_MAX_BYTES = 96 * 1024 * 1024;
/** 命中缓存时刷新 mtime 的最小间隔（避免每次读取都写盘） */
const TOUCH_THROTTLE_MS = 60 * 60 * 1000;
/** 自动清理间隔（进程存活期间定期执行） */
const AUTO_SWEEP_INTERVAL_MS = 12 * 60 * 60 * 1000;
/** 启动后首次自动清理的延迟：避开首屏加载高峰 */
const AUTO_SWEEP_START_DELAY_MS = 5_000;
/** 写入中途残留的临时文件最长保留时间 */
const TMP_MAX_AGE_MS = 60 * 60 * 1000;
const USER_AGENT = 'koring-launcher-image-proxy';

/** 受管缓存文件名：40 位 sha1 + 编码后缀 */
const MANAGED_FILE_RE = /^[0-9a-f]{40}\.(jpg|png)$/;
/** 写入中途残留的临时文件（进程被杀时可能留下） */
const TMP_FILE_RE = /^[0-9a-f]{40}\.(jpg|png)\.\d+\.tmp$/;

/** 图片缓存目录（userData/image-cache） */
export function imageCacheDir(): string {
  return path.join(app.getPath('userData'), CACHE_DIR_NAME);
}

/** 协议白名单：只允许服务本模块生成的哈希文件 */
export function isManagedImageCacheFile(fileName: string): boolean {
  return MANAGED_FILE_RE.test(fileName);
}

/** 生成缓存文件的内部地址 */
export function imageCacheUrl(fileName: string): string {
  return `koring-res://cache/${fileName}`;
}

// ---------------------------------------------------------------------------
// SSRF 防护
// ---------------------------------------------------------------------------

/** 环回 / 内网 / 链路本地 / 保留地址一律视为不安全 */
function isPrivateAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    // 运营商级 NAT（100.64/10）
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(lower)) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPrivateAddress(mapped[1]);
    return false;
  }
  // 既不是 IPv4 也不是 IPv6：按不安全处理
  return true;
}

/** 校验目标主机是公网地址（域名会先解析，逐个地址检查） */
async function assertPublicHost(url: URL): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('只支持 http / https 地址');
  }
  const host = url.hostname;
  if (!host) throw new Error('地址缺少主机名');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('拒绝内网地址');
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error('拒绝内网地址');
    return;
  }
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) throw new Error('域名解析失败');
  for (const record of records) {
    if (isPrivateAddress(record.address)) throw new Error('拒绝内网地址');
  }
}

// ---------------------------------------------------------------------------
// 缓存维护
// ---------------------------------------------------------------------------

function cacheKeyFor(url: string, maxEdge: number): string {
  return crypto.createHash('sha1').update(`${url}|${maxEdge}`).digest('hex');
}

function findCachedFile(dir: string, key: string): { fileName: string; bytes: number } | null {
  for (const ext of ['jpg', 'png']) {
    const fileName = `${key}.${ext}`;
    const full = path.join(dir, fileName);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      if (Date.now() - stat.mtimeMs > CACHE_TTL_MS) continue;
      // 命中即刷新 mtime（节流：一小时内不重复写），让「7 天未使用」中的
      // 「使用」指真正被页面取用过，而不只是文件被创建过。
      if (Date.now() - stat.mtimeMs > TOUCH_THROTTLE_MS) {
        try {
          const now = new Date();
          fs.utimesSync(full, now, now);
          touchCacheIndex(fileName, now.getTime());
        } catch {
          // 时间戳写失败不影响读取
        }
      }
      return { fileName, bytes: stat.size };
    } catch {
      // 不存在 / 不可读：继续试下一个后缀
    }
  }
  return null;
}

/** 两次全量目录扫描的最小间隔 */
const PRUNE_RESCAN_MS = 5 * 60 * 1000;

/**
 * 缓存目录的内存索引（文件名 → 大小 / mtime），null = 未知需重新扫描。
 *
 * 原来每写入一张新图都要列目录并 stat 全部（最多 400 个）文件；现在全量扫描至多 5 分钟一次，
 * 其间写入 / 命中续期都同步更新索引，超限时按索引里的 mtime 淘汰最久未用的文件。
 * 淘汰规则与上限（400 个 / 96MB）不变；清空 / 自动清理后索引作废，下次写入重新扫描。
 */
let cacheIndex: Map<string, { size: number; mtime: number }> | null = null;
let cacheIndexScannedAt = 0;

/** 按索引淘汰最久未使用的文件，直到文件数与总字节数都在上限内 */
function evictByIndex(dir: string, index: Map<string, { size: number; mtime: number }>): void {
  let total = 0;
  for (const entry of index.values()) total += entry.size;
  let count = index.size;
  if (count <= CACHE_MAX_FILES && total <= CACHE_MAX_BYTES) return;
  const ordered = [...index.entries()].sort((a, b) => a[1].mtime - b[1].mtime);
  for (const [file, entry] of ordered) {
    if (count <= CACHE_MAX_FILES && total <= CACHE_MAX_BYTES) break;
    try {
      fs.unlinkSync(path.join(dir, file));
    } catch (error) {
      // 已不存在（被别处删掉）等同删除成功；其他删除失败忽略
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') continue;
    }
    index.delete(file);
    total -= entry.size;
    count -= 1;
  }
}

/** 按文件数与总字节数清理最久未使用的缓存（全量扫描目录；失败不影响主流程） */
function pruneCache(dir: string): void {
  let entries: { file: string; size: number; mtime: number }[];
  try {
    entries = fs
      .readdirSync(dir)
      .filter((name) => isManagedImageCacheFile(name))
      .map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        return { file: name, size: stat.size, mtime: stat.mtimeMs };
      });
  } catch {
    cacheIndex = null;
    return;
  }
  const index = new Map(entries.map((entry) => [entry.file, { size: entry.size, mtime: entry.mtime }]));
  evictByIndex(dir, index);
  cacheIndex = index;
  cacheIndexScannedAt = Date.now();
}

/** 新写入一张缓存图后调用：索引可用时只按索引淘汰，否则全量扫描 */
function pruneCacheAfterWrite(dir: string, fileName: string, writtenBytes: number): void {
  if (!cacheIndex || Date.now() - cacheIndexScannedAt > PRUNE_RESCAN_MS) {
    pruneCache(dir);
    return;
  }
  cacheIndex.set(fileName, { size: writtenBytes, mtime: Date.now() });
  evictByIndex(dir, cacheIndex);
}

/** 命中缓存续期 mtime 后同步索引，保证淘汰顺序与磁盘一致 */
function touchCacheIndex(fileName: string, mtime: number): void {
  const entry = cacheIndex?.get(fileName);
  if (entry) entry.mtime = mtime;
}

// ---------------------------------------------------------------------------
// 抓取 / 降采样
// ---------------------------------------------------------------------------

function statOf(filePath: string): number {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

/**
 * 需要保留透明通道的来源用 PNG 编码（图标/Logo）；
 * 照片类（jpeg / webp / avif）统一转 JPEG，体积远小于 PNG。
 */
function prefersPng(mime: string): boolean {
  return /^image\/(png|gif)/i.test(mime);
}

/**
 * 抓取源图。
 * 重定向手动跟随：每一跳都要重新做公网地址校验，
 * 否则一个公网 URL 302 到 127.0.0.1 就能绕过 SSRF 防护。
 */
async function fetchSource(url: URL): Promise<{ buffer: Buffer; mime: string }> {
  let current = url;
  for (let hop = 0; hop <= 5; hop += 1) {
    await assertPublicHost(current);
    const res = await fetch(current.toString(), {
      headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`重定向缺少 Location（HTTP ${res.status}）`);
      current = new URL(location, current);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const mime = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!mime.startsWith('image/')) throw new Error(`响应不是图片（${mime || '未知类型'}）`);
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (Number.isFinite(declared) && declared > MAX_SOURCE_BYTES) throw new Error('图片体积超过限制');

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0) throw new Error('响应内容为空');
    if (buffer.length > MAX_SOURCE_BYTES) throw new Error('图片体积超过限制');
    return { buffer, mime };
  }
  throw new Error('重定向次数过多');
}

/**
 * 把远端图片转为内部地址。
 * @param rawUrl 远端图片地址
 * @param maxEdge 目标长边（超过则降采样）
 */
export async function proxyRemoteImage(rawUrl: string, maxEdge = 640): Promise<ProxiedImage> {
  const empty = (error: string): ProxiedImage => ({ url: null, width: 0, height: 0, bytes: 0, cached: false, error });

  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return empty('图片地址无效');
  }

  const edge = Math.min(2048, Math.max(96, Math.round(maxEdge) || 640));
  const key = cacheKeyFor(url.toString(), edge);
  const dir = imageCacheDir();

  try {
    const cached = findCachedFile(dir, key);
    if (cached) {
      return {
        url: imageCacheUrl(cached.fileName),
        width: 0,
        height: 0,
        bytes: cached.bytes,
        cached: true,
      };
    }
  } catch {
    // 缓存目录不可读：继续走网络
  }

  try {
    const { buffer, mime } = await fetchSource(url);
    const image = nativeImage.createFromBuffer(buffer);
    if (image.isEmpty()) return empty('图片无法解码');

    const size = image.getSize();
    if (!size.width || !size.height) return empty('图片尺寸无效');

    const longEdge = Math.max(size.width, size.height);
    const output =
      longEdge > edge
        ? image.resize(
            size.width >= size.height
              ? { width: edge, quality: 'good' }
              : { height: edge, quality: 'good' },
          )
        : image;
    if (output.isEmpty()) return empty('图片缩放失败');

    const outSize = output.getSize();
    const asPng = prefersPng(mime);
    const encoded = asPng ? output.toPNG() : output.toJPEG(85);
    if (!encoded || encoded.length === 0) return empty('图片编码失败');

    const fileName = `${key}.${asPng ? 'png' : 'jpg'}`;
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, fileName);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, encoded);
    try {
      fs.renameSync(tmp, target);
    } catch {
      // 跨设备 / 占用等：退化为直接覆盖
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* ignore */
      }
      fs.writeFileSync(target, encoded);
    }
    pruneCacheAfterWrite(dir, fileName, encoded.length);

    log.debug(`代理图片 ${url.host}${url.pathname} → ${fileName} (${outSize.width}x${outSize.height}, ${encoded.length}B)`);
    return {
      url: imageCacheUrl(fileName),
      width: outSize.width,
      height: outSize.height,
      bytes: statOf(target),
      cached: false,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.warn(`代理图片失败 ${url.toString()}：${message}`);
    return empty(message);
  }
}

/** 同一 key 的并发请求合并，避免列表里 20 张图同时抓同一地址 */
const inFlight = new Map<string, Promise<ProxiedImage>>();

export function resolveRemoteImage(rawUrl: string, maxEdge = 640): Promise<ProxiedImage> {
  const key = `${cacheKeyFor(rawUrl.trim(), Math.round(maxEdge) || 640)}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const task = proxyRemoteImage(rawUrl, maxEdge).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

// ---------------------------------------------------------------------------
// 缓存统计 / 清理（设置 → 存储）
// ---------------------------------------------------------------------------

/** 统计图片缓存占用（目录不存在按 0 处理） */
export function getImageCacheInfo(): ImageCacheInfo {
  const dir = imageCacheDir();
  let bytes = 0;
  let files = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!MANAGED_FILE_RE.test(name)) continue;
      try {
        const stat = fs.statSync(path.join(dir, name));
        if (!stat.isFile()) continue;
        bytes += stat.size;
        files += 1;
      } catch {
        // 单个文件读取失败忽略
      }
    }
  } catch {
    // 目录不存在：按空缓存处理
  }
  return { dir, bytes, files };
}

/**
 * 清空图片缓存（只删本模块生成的哈希文件与残留临时文件）。
 * 返回释放量，供界面提示。
 */
export function clearImageCache(): { removed: number; freedBytes: number } {
  const dir = imageCacheDir();
  let removed = 0;
  let freedBytes = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!MANAGED_FILE_RE.test(name) && !TMP_FILE_RE.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile()) {
          fs.unlinkSync(full);
          removed += 1;
          if (MANAGED_FILE_RE.test(name)) freedBytes += stat.size;
        }
      } catch {
        // 占用/权限等原因删除失败：跳过
      }
    }
  } catch {
    // 目录不存在
  }
  // 清空后索引作废（可能有删不掉的文件），下次写入时重新扫描
  cacheIndex = null;
  log.info(`清空图片缓存：${removed} 个文件，释放 ${freedBytes} 字节`);
  return { removed, freedBytes };
}

// ---------------------------------------------------------------------------
// 自动清理（无开关，始终启用）
// ---------------------------------------------------------------------------

/**
 * 删除超过 7 天未被使用的缓存文件。
 *
 * 「未被使用」由 mtime 表达：命中缓存时会刷新 mtime（见 findCachedFile），
 * 所以长期没人访问的图片才会到期消失；常看的封面会一直被续期。
 * 顺带清掉写入中断残留的临时文件（超过 1 小时）。
 */
export function sweepImageCache(): { removed: number; freedBytes: number } {
  const dir = imageCacheDir();
  let removed = 0;
  let freedBytes = 0;
  const now = Date.now();

  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    // 目录还没建立：没有可清理的内容
    return { removed, freedBytes };
  }

  for (const name of names) {
    const managed = MANAGED_FILE_RE.test(name);
    if (!managed && !TMP_FILE_RE.test(name)) continue;
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      const maxAge = managed ? CACHE_TTL_MS : TMP_MAX_AGE_MS;
      if (now - stat.mtimeMs < maxAge) continue;
      fs.unlinkSync(full);
      removed += 1;
      if (managed) freedBytes += stat.size;
    } catch {
      // 占用/权限问题：下次再试
    }
  }

  if (removed > 0) cacheIndex = null;
  if (removed > 0) log.info(`自动清理图片缓存：${removed} 个文件，释放 ${freedBytes} 字节`);
  return { removed, freedBytes };
}

let sweepKickoff: ReturnType<typeof setTimeout> | null = null;
let sweepTimer: ReturnType<typeof setInterval> | null = null;

/** 定时器不阻止进程退出（DOM 与 Node 的返回值类型不同，这里统一按结构处理） */
function unrefTimer(handle: unknown): void {
  (handle as { unref?: () => void } | null)?.unref?.();
}

/** 启动自动清理：启动 5 秒后跑一次，之后每 12 小时一次 */
export function startImageCacheAutoSweep(): void {
  if (sweepKickoff || sweepTimer) return;

  sweepKickoff = setTimeout(() => {
    sweepKickoff = null;
    try {
      sweepImageCache();
    } catch (e) {
      log.warn('图片缓存自动清理失败', e);
    }
  }, AUTO_SWEEP_START_DELAY_MS);
  unrefTimer(sweepKickoff);

  sweepTimer = setInterval(() => {
    try {
      sweepImageCache();
    } catch (e) {
      log.warn('图片缓存自动清理失败', e);
    }
  }, AUTO_SWEEP_INTERVAL_MS);
  unrefTimer(sweepTimer);

  log.info(
    `图片缓存自动清理已启用：${Math.round(CACHE_TTL_MS / 86_400_000)} 天未使用即删除，每 ${Math.round(
      AUTO_SWEEP_INTERVAL_MS / 3_600_000,
    )} 小时检查一次`,
  );
}

/** 退出前清理定时器 */
export function stopImageCacheAutoSweep(): void {
  if (sweepKickoff) {
    clearTimeout(sweepKickoff);
    sweepKickoff = null;
  }
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
}
