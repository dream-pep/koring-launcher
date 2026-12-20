import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';

import { getModVersions, type ModVersionResult } from './modrinth';
import { downloadFileWithRetry, fileMatches } from './content-install';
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

function extractOverrides(
  zip: Record<string, Uint8Array>,
  dataDir: string,
  prefixes: string[]
): void {
  for (const prefix of prefixes) {
    for (const [entryName, bytes] of Object.entries(zip)) {
      if (!entryName.startsWith(prefix) || entryName.endsWith('/')) continue;
      const relativePath = entryName.slice(prefix.length);
      const target = safeJoin(dataDir, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(bytes));
    }
  }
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
    const zip = unzipSync(new Uint8Array(fs.readFileSync(path.join(tempDir, 'pack.mrpack'))));
    const indexEntry = zip['modrinth.index.json'];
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

    for (const file of files) {
      checkAborted(options.signal);
      const target = safeJoin(dataDir, file.path);
      const filename = path.basename(target);
      const destDir = path.dirname(target);
      const urls = file.downloads?.filter(Boolean) ?? [];
      if (urls.length === 0) throw new Error(`整合包文件缺少下载地址：${file.path}`);

      const spec = {
        filename,
        url: urls[0],
        size: file.fileSize ?? 0,
        primary: true,
        hashes: file.hashes,
      };
      if (!(await fileMatches(target, spec))) {
        let lastError: unknown;
        let downloaded = false;
        for (const url of urls) {
          try {
            await downloadFileWithRetry(url, destDir, filename, { ...spec, url }, options.signal);
            downloaded = true;
            break;
          } catch (error) {
            lastError = error;
            if (options.signal?.aborted) throw error;
          }
        }
        if (!downloaded) throw lastError;
      }
      currentBytes += file.fileSize ?? 0;
      options.onProgress?.({
        stage: 'downloading-content',
        current: currentBytes,
        total: totalBytes,
        message: '正在下载整合包内容…',
      });
    }

    checkAborted(options.signal);
    options.onProgress?.({
      stage: 'applying-overrides',
      current: 0,
      total: 0,
      message: '正在应用整合包配置…',
    });
    extractOverrides(zip, dataDir, ['overrides/', 'client-overrides/']);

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
