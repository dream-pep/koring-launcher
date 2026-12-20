import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';

import { getConfig } from '../config';
import { getModVersions, type ModVersionResult } from './modrinth';
import { downloadFileWithRetry, fileMatches } from './content-install';
import { sanitizeThreads } from './download-options';
import {
  createInstance,
  getInstanceInfo,
  installInstanceGame,
  resolveInstanceDataDir,
  type InstanceInfo,
  type InstanceRuntime,
} from './instance';

interface MrpackFile {
  path: string;
  hashes?: { sha1?: string; sha512?: string };
  env?: { client?: string; server?: string };
  downloads?: string[];
  fileSize?: number;
}

interface MrpackIndex {
  formatVersion?: number;
  game?: string;
  versionId?: string;
  name?: string;
  dependencies?: Record<string, string>;
  files?: MrpackFile[];
}

export interface ModpackInstallProgress {
  stage: string;
  current: number;
  total: number;
  message?: string;
}

export interface ModpackInstallCallbacks {
  signal?: AbortSignal;
  onProgress?: (progress: ModpackInstallProgress) => void;
  /** 内容文件同时下载数；缺省取下载设置 maxConcurrentDownloads（默认 10） */
  concurrency?: number;
}

export interface ModpackInstallResult {
  instance: InstanceInfo;
  projectId: string;
  versionId: string;
  name: string;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('已取消');
    error.name = 'AbortError';
    throw error;
  }
}

function safeJoin(root: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error('整合包包含不安全的文件路径');
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.' || segment === '')) {
    throw new Error('整合包包含不安全的文件路径');
  }
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...segments);
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
    throw new Error('整合包包含不安全的文件路径');
  }
  return target;
}

function runtimeFromDependencies(dependencies: Record<string, string>): InstanceRuntime {
  const minecraft = dependencies.minecraft;
  if (!minecraft) throw new Error('整合包没有声明 Minecraft 版本');
  const runtime: InstanceRuntime = { minecraft };
  if (dependencies['fabric-loader']) runtime.fabricLoader = dependencies['fabric-loader'];
  if (dependencies.forge) runtime.forge = dependencies.forge;
  if (dependencies.neoforge) runtime.neoForged = dependencies.neoforge;
  if (dependencies['quilt-loader']) runtime.quiltLoader = dependencies['quilt-loader'];
  return runtime;
}

/** 单批解压的未压缩字节上限：每批同步解压的耗时有限，批与批之间让出事件循环 */
const OVERRIDE_BATCH_BYTES = 4 * 1024 * 1024;

/** 只解压 zip 里指定的单个条目（不存在返回 undefined） */
function readZipEntry(zipData: Uint8Array, entryName: string): Uint8Array | undefined {
  return unzipSync(zipData, { filter: (file) => file.name === entryName })[entryName];
}

/**
 * 应用 overrides：按前缀顺序、zip 内条目顺序写出（后写覆盖先写，与整包解压后逐个写入一致）。
 * 不再一次性解压整包：先只读目录拿到条目清单，再按约 4MB 一批解压并异步写盘，
 * 避免大整合包解压时长时间卡住主进程，也不用同时在内存里放下全部解压结果。
 */
async function extractOverrides(
  zipData: Uint8Array,
  dataDir: string,
  prefixes: string[]
): Promise<void> {
  // 只收集条目名与大小，不解压
  const listed: { name: string; size: number }[] = [];
  unzipSync(zipData, {
    filter: (file) => {
      listed.push({ name: file.name, size: file.originalSize });
      return false;
    },
  });

  // 说明：每批调用 unzipSync 只会遍历中央目录做过滤，真正解压的只有本批条目，
  // 所以额外开销是「批数 × 条目数」次名字比较，不是重复解压整个包。
  // 批大小按条目头里声明的解压后大小估算；声明值不可信时单批可能超出预算，
  // 但不会比旧实现（一次解压整个包）占用更多内存。
  for (const prefix of prefixes) {
    // 同名条目只处理一次：与旧实现一致，按首次出现的位置写出、内容取最后一个同名条目
    const seen = new Set<string>();
    const wanted = listed.filter((entry) => {
      if (!entry.name.startsWith(prefix) || entry.name.endsWith('/') || seen.has(entry.name)) return false;
      seen.add(entry.name);
      return true;
    });
    let index = 0;
    while (index < wanted.length) {
      const batch = new Set<string>();
      const order: string[] = [];
      let bytes = 0;
      while (index < wanted.length && (order.length === 0 || bytes + wanted[index].size <= OVERRIDE_BATCH_BYTES)) {
        const entry = wanted[index];
        index += 1;
        bytes += entry.size;
        order.push(entry.name);
        batch.add(entry.name);
      }
      const files = unzipSync(zipData, { filter: (file) => batch.has(file.name) });
      for (const entryName of order) {
        const bytesOfEntry = files[entryName];
        if (!bytesOfEntry) continue;
        const relativePath = entryName.slice(prefix.length);
        const target = safeJoin(dataDir, relativePath);
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await fs.promises.writeFile(target, bytesOfEntry);
      }
    }
  }
}

/** 一个下载单元：同一目标路径的文件归为一组按原顺序串行处理，其余组并发 */
interface ContentJob {
  target: string;
  files: { file: MrpackFile; urls: string[] }[];
}

/**
 * 从 Modrinth 整合包版本安装到一个新实例：
 * 解析 mrpack -> 创建实例 -> 安装游戏版本与加载器 -> 下载内容文件 -> 应用 overrides。
 */
export async function installModpack(
  input: {
    projectId: string;
    versionId?: string;
    gamePath: string;
    name: string;
  },
  options: ModpackInstallCallbacks = {}
): Promise<ModpackInstallResult> {
  const { projectId, versionId, gamePath, name } = input;
  checkAborted(options.signal);
  options.onProgress?.({ stage: 'resolving', current: 0, total: 0, message: '正在读取整合包信息…' });

  const versions = await getModVersions(projectId, undefined, undefined, 'modrinth');
  const version: ModVersionResult | undefined = versionId
    ? versions.find((item) => item.id === versionId)
    : versions[0];
  if (!version) throw new Error('未找到可用的整合包版本');
  const primary = version.files.find((file) => file.primary) ?? version.files[0];
  if (!primary) throw new Error('整合包版本没有可下载文件');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'koring-mrpack-'));
  try {
    await downloadFileWithRetry(
      primary.url,
      tempDir,
      'pack.mrpack',
      primary,
      options.signal
    );

    checkAborted(options.signal);
    options.onProgress?.({ stage: 'resolving', current: 0, total: 0, message: '正在解析整合包…' });
    const zipData = new Uint8Array(await fs.promises.readFile(path.join(tempDir, 'pack.mrpack')));
    const indexEntry = readZipEntry(zipData, 'modrinth.index.json');
    if (!indexEntry) throw new Error('不是有效的 mrpack 整合包');
    const index = JSON.parse(strFromU8(indexEntry)) as MrpackIndex;
    const runtime = runtimeFromDependencies(index.dependencies ?? {});

    try {
      createInstance(name, gamePath, runtime, {
        description: index.name ?? undefined,
      });
    } catch (error) {
      // 重试已中断的整合包任务时，沿用它已经创建好的实例继续补齐内容。
      try {
        getInstanceInfo(name, gamePath);
      } catch {
        throw error;
      }
    }

    await installInstanceGame(name, gamePath, {
      onProgress: (progress) => {
        checkAborted(options.signal);
        options.onProgress?.({
          stage: progress.stage,
          current: progress.current,
          total: progress.total,
          message: progress.message,
        });
      },
    });

    const instance = getInstanceInfo(name, gamePath);
    const dataDir = resolveInstanceDataDir(instance.path);

    const files = (index.files ?? []).filter((file) => file.env?.client !== 'unsupported');
    const totalBytes = files.reduce((sum, file) => sum + (file.fileSize ?? 0), 0);
    let currentBytes = 0;
    options.onProgress?.({
      stage: 'downloading-content',
      current: 0,
      total: totalBytes,
      message: '正在下载整合包内容…',
    });

    // 先整体校验路径与下载地址（任一不合法直接报错，不先下载一部分）
    const jobsByTarget = new Map<string, ContentJob>();
    for (const file of files) {
      const target = safeJoin(dataDir, file.path);
      const urls = file.downloads?.filter(Boolean) ?? [];
      if (urls.length === 0) throw new Error(`整合包文件缺少下载地址：${file.path}`);
      const job = jobsByTarget.get(target) ?? { target, files: [] };
      job.files.push({ file, urls });
      jobsByTarget.set(target, job);
    }
    const jobs = [...jobsByTarget.values()];

    // 按下载设置的并发数同时下载；任一文件最终失败即停止派发并中断其余下载
    const concurrency = sanitizeThreads(options.concurrency ?? getConfig().download?.maxConcurrentDownloads);
    const internal = new AbortController();
    const forwardAbort = () => internal.abort();
    if (options.signal?.aborted) internal.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });

    let failed = false;
    let firstError: unknown;
    let nextJob = 0;

    const downloadOne = async (target: string, file: MrpackFile, urls: string[]) => {
      const filename = path.basename(target);
      const destDir = path.dirname(target);
      const spec = {
        filename,
        url: urls[0],
        size: file.fileSize ?? 0,
        primary: true,
        hashes: file.hashes,
      };
      if (await fileMatches(target, spec)) return;
      let lastError: unknown;
      for (const url of urls) {
        try {
          await downloadFileWithRetry(url, destDir, filename, { ...spec, url }, internal.signal);
          return;
        } catch (error) {
          lastError = error;
          if (internal.signal.aborted) throw error;
        }
      }
      throw lastError;
    };

    const worker = async () => {
      while (!failed && nextJob < jobs.length) {
        const job = jobs[nextJob];
        nextJob += 1;
        try {
          for (const { file, urls } of job.files) {
            checkAborted(options.signal);
            if (failed) return;
            await downloadOne(job.target, file, urls);
            currentBytes += file.fileSize ?? 0;
            options.onProgress?.({
              stage: 'downloading-content',
              current: currentBytes,
              total: totalBytes,
              message: '正在下载整合包内容…',
            });
          }
        } catch (error) {
          if (!failed) {
            failed = true;
            firstError = error;
            internal.abort();
          }
          return;
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()));
    } finally {
      options.signal?.removeEventListener('abort', forwardAbort);
    }
    if (failed) throw firstError;

    checkAborted(options.signal);
    options.onProgress?.({
      stage: 'applying-overrides',
      current: 0,
      total: 0,
      message: '正在应用整合包配置…',
    });
    await extractOverrides(zipData, dataDir, ['overrides/', 'client-overrides/']);

    return {
      instance: getInstanceInfo(name, gamePath),
      projectId,
      versionId: version.id,
      name,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
