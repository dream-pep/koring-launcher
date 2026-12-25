import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';

/**
 * 文件 SHA1 计算 + 持久化「已校验」缓存（纯 node，不 import electron / @xmcl）。
 *
 * - 计算走 `fs.createReadStream` 流式读取，不再把整个 jar 读进内存，也不阻塞主进程；
 * - 结果按 (绝对路径, size, mtimeMs) 记账：文件没变就直接复用上次的 sha1，
 *   启动 / 修复前的深度校验在第二次起几乎不再读盘；
 * - 缓存文件由调用方通过 `configureHashCacheFile()` 指定（一般放在 userData 下），
 *   未指定时只做进程内缓存。读取延迟到第一次用到时，写入做防抖合并。
 *
 * 注意：这个缓存只用于发现「下载损坏 / 被意外改动」的文件，不防篡改。
 * 缓存是 userData 下的明文 JSON，按 (路径, 大小, 修改时间) 认账；能改它的本地进程
 * 本来也能直接替换 jar，所以不要把它当成完整性安全校验来用。
 */

/** 缓存条目上限（超出按最早写入的顺序丢弃） */
const MAX_ENTRIES = 50_000;
/** 写盘防抖（毫秒） */
const SAVE_DEBOUNCE_MS = 2_000;
/** 流式读取块大小 */
const READ_CHUNK_BYTES = 1024 * 1024;
const CACHE_FORMAT_VERSION = 1;

interface HashEntry {
  size: number;
  mtimeMs: number;
  sha1: string;
}

let cacheFile: string | null = null;
let loaded = false;
let dirty = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let exitHookInstalled = false;
const entries = new Map<string, HashEntry>();
const inFlight = new Map<string, Promise<string | null>>();

/** 指定持久化缓存文件；重复设置为同一路径不会重新加载 */
export function configureHashCacheFile(file: string | null): void {
  const next = file ? path.resolve(file) : null;
  if (next === cacheFile) return;
  if (dirty) flushHashCacheSync();
  cacheFile = next;
  loaded = false;
  entries.clear();
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  if (!cacheFile) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as {
      version?: number;
      entries?: Record<string, [number, number, string]>;
    };
    if (parsed?.version !== CACHE_FORMAT_VERSION || !parsed.entries || typeof parsed.entries !== 'object') return;
    for (const [file, value] of Object.entries(parsed.entries)) {
      if (!Array.isArray(value) || value.length !== 3) continue;
      const [size, mtimeMs, sha1] = value;
      if (typeof size !== 'number' || typeof mtimeMs !== 'number' || typeof sha1 !== 'string') continue;
      if (!/^[0-9a-f]{40}$/.test(sha1)) continue;
      entries.set(file, { size, mtimeMs, sha1 });
    }
  } catch {
    // 缓存不存在 / 损坏：当作空缓存，后续会重新写出
  }
}

function serialize(): string {
  // 超出上限时丢弃最早写入的条目（Map 保持插入顺序，命中写回时会移到末尾）
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  const out: Record<string, [number, number, string]> = {};
  for (const [file, entry] of entries) out[file] = [entry.size, entry.mtimeMs, entry.sha1];
  return JSON.stringify({ version: CACHE_FORMAT_VERSION, entries: out });
}

/** 立即同步写盘（进程退出时用；平时走防抖的异步写） */
export function flushHashCacheSync(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!dirty || !cacheFile) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, serialize(), 'utf-8');
  } catch {
    // 写失败只影响下次是否要重新计算
  }
}

/** 正在进行的异步写盘；同一时刻只允许一次，避免两次写入交错写同一个临时文件 */
let saving: Promise<void> | null = null;

async function saveNow(): Promise<void> {
  saveTimer = null;
  if (saving) {
    // 上一次还没写完：等它结束后再走一遍（期间的新条目已标记 dirty）
    await saving.catch(() => undefined);
    return saveNow();
  }
  if (!dirty || !cacheFile) return;
  dirty = false;
  const target = cacheFile;
  const tmp = `${target}.${process.pid}.tmp`;
  const run = (async () => {
    try {
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.writeFile(tmp, serialize(), 'utf-8');
      await fs.promises.rename(tmp, target);
    } catch {
      dirty = true; // 写失败：保留脏标记，下次再写
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
    }
  })();
  saving = run;
  try {
    await run;
  } finally {
    if (saving === run) saving = null;
  }
}

function scheduleSave(): void {
  if (!cacheFile) return;
  dirty = true;
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.once('exit', () => flushHashCacheSync());
  }
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    void saveNow();
  }, SAVE_DEBOUNCE_MS);
  (saveTimer as { unref?: () => void }).unref?.();
}

/** 流式计算文件摘要（小写十六进制，不走缓存）；读失败时 reject */
export function hashFile(target: string, algorithm: 'sha1' | 'sha512' = 'sha1'): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash(algorithm);
    const stream = fs.createReadStream(target, { highWaterMark: READ_CHUNK_BYTES });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.once('error', reject);
    stream.once('end', () => resolve(hash.digest('hex')));
  });
}

async function computeSha1(key: string): Promise<string | null> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(key);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  ensureLoaded();
  const cached = entries.get(key);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.sha1;

  let sha1: string;
  try {
    sha1 = await hashFile(key);
  } catch {
    return null;
  }
  // 以计算前的 stat 记账：计算期间文件若被改写，下次 mtime/size 对不上会自动重算
  entries.delete(key);
  entries.set(key, { size: stat.size, mtimeMs: stat.mtimeMs, sha1 });
  scheduleSave();
  return sha1;
}

/**
 * 文件 SHA1（小写十六进制）；文件不存在 / 不是文件 / 读失败返回 null。
 * 同一路径的并发请求合并为一次计算。
 */
export function sha1OfFile(target: string): Promise<string | null> {
  const key = path.resolve(target);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const task = computeSha1(key).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

/** 有上限的并发 map：结果顺序与输入一致 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}
