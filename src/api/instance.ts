import { ipcInvoke, onIpcEvent } from './ipc';
import { CACHE_TTL, cacheKey, cached, invalidate } from '../lib/data-cache';
import type {
  ImportMode, InstallLocation, InstallProgress, InstanceConfig, InstanceDependencyInfo,
  InstanceIconInfo, InstanceIntegrityInfo, InstanceNameCheck, InstanceRuntime, LoaderOption,
} from '@shared/instance';
import type {
  DiscoveryResult, GameFolderKind, LauncherKind, VersionSummary,
} from '@shared/game-folder';
import type { ScannedVersion } from '@shared/version-scan';
export type { ScannedVersion } from '@shared/version-scan';
export type {
  DiscoveryResult, GameFolderCandidate, GameFolderKind, LauncherKind, VersionSummary,
} from '@shared/game-folder';
export type {
  ImportMode, InstallLocation, InstallProgress, InstanceConfig, InstanceDependencyInfo,
  InstanceIconInfo, InstanceIntegrityInfo, InstanceNameCheck, InstanceNameProblemCode,
  InstanceRuntime, LoaderOption, LoaderType,
} from '@shared/instance';

/** 启动环境解析结果（实际会用哪个版本、资源从哪读） */
export interface InstanceLaunchInfo {
  versionId: string;
  via: 'configured' | 'base' | 'loader' | 'fallback' | 'unknown';
  resourceRoot: string;
  gameRoot: string;
  rootSource: 'instance-custom' | 'instance' | 'shared';
  loaderLabels: string[];
  warnings: string[];
}

export interface InstanceInfo {
  name: string;
  path: string;
  config: InstanceConfig;
  modCount: number;
  resourcePackCount: number;
  screenshotCount: number;
  saveCount: number;
  healthy: boolean;
  issues: string[];
  launch: InstanceLaunchInfo;
  dependency: InstanceDependencyInfo;
}

export async function createInstance(
  name: string,
  gamePath: string,
  runtime: InstanceRuntime,
  options?: {
    author?: string;
    description?: string;
    java?: string;
    minMemory?: number;
    maxMemory?: number;
    vmOptions?: string[];
    mcOptions?: string[];
    launchVersion?: string;
    resourcePath?: string;
    importMode?: ImportMode;
  }
): Promise<InstanceInfo> {
  const result = await ipcInvoke<InstanceInfo>('instance:create', {
    name,
    gamePath,
    runtime,
    ...options,
  });
  invalidate('instances:');
  return result;
}

/** 实例列表缓存 key（页面初始 state 可用 peek 同步取用） */
export function instanceListCacheKey(gamePath: string): string {
  return cacheKey('instances:list', gamePath);
}

export async function listInstances(gamePath: string): Promise<InstanceInfo[]> {
  return cached(instanceListCacheKey(gamePath), CACHE_TTL.short, () =>
    ipcInvoke<InstanceInfo[]>('instance:list', { gamePath }),
  );
}

export async function getInstanceInfo(name: string, gamePath: string): Promise<InstanceInfo> {
  return ipcInvoke<InstanceInfo>('instance:info', { name, gamePath });
}

export async function deleteInstance(name: string, gamePath: string): Promise<{ deleted: string }> {
  const result = await ipcInvoke<{ deleted: string }>('instance:delete', { name, gamePath });
  invalidate('instances:');
  return result;
}

export async function updateInstance(
  name: string,
  gamePath: string,
  patch: Partial<Omit<InstanceConfig, 'name' | 'creationDate'>>
): Promise<InstanceInfo> {
  const result = await ipcInvoke<InstanceInfo>('instance:update', { name, gamePath, patch });
  invalidate('instances:');
  return result;
}

/** 读取实例图标：实例目录下的 logo.png 等候选文件，其次 instance.json 的 icon 字段 */
export async function getInstanceIcon(name: string, gamePath: string): Promise<InstanceIconInfo> {
  return cached(cacheKey('instances:icon', gamePath, name), CACHE_TTL.short, () =>
    ipcInvoke<InstanceIconInfo>('instance:icon', { name, gamePath }),
  );
}

/** 从本地图片设置实例图标（写入实例目录 logo.<ext>，上限 2 MB） */
export async function setInstanceIcon(
  name: string,
  gamePath: string,
  sourcePath: string
): Promise<InstanceIconInfo> {
  const result = await ipcInvoke<InstanceIconInfo>('instance:set-icon', {
    name,
    gamePath,
    sourcePath,
  });
  invalidate('instances:');
  return result;
}

/** 清除实例图标（删除候选图标文件并清空 instance.json 的 icon） */
export async function resetInstanceIcon(name: string, gamePath: string): Promise<InstanceIconInfo> {
  const result = await ipcInvoke<InstanceIconInfo>('instance:reset-icon', { name, gamePath });
  invalidate('instances:');
  return result;
}

export async function installInstance(
  name: string,
  gamePath: string
): Promise<{ requestId: string }> {
  const result = await ipcInvoke<{ requestId: string }>('instance:install', { name, gamePath });
  invalidate('instances:');
  return result;
}

/**
 * 修复实例：按缺失内容补齐原版文件 / 加载器 / 依赖库。
 * 与安装一样返回 requestId，进度与结果走 instance:progress / instance:install-complete。
 */
export async function repairInstance(
  name: string,
  gamePath: string
): Promise<{ requestId: string }> {
  const result = await ipcInvoke<{ requestId: string }>('instance:repair', { name, gamePath });
  invalidate('instances:');
  return result;
}

/**
 * 修复（同步等待版）：进度事件与 repairInstance 相同，但会等到修复结束并返回实例信息。
 * 供启动流水线「核验 → 补全 → 启动」串行使用（同一时刻只允许一个修复任务）。
 */
export async function repairInstanceAndWait(
  name: string,
  gamePath: string,
  onProgress?: (progress: InstallProgress) => void
): Promise<InstanceInfo> {
  const unlisten = onInstallProgress((data) => {
    if (data.channel !== 'repair') return;
    onProgress?.(data);
  });
  try {
    const result = await ipcInvoke<InstanceInfo>('instance:repair-wait', { name, gamePath });
    invalidate('instances:');
    return result;
  } finally {
    unlisten();
  }
}

export async function diagnoseInstance(
  name: string,
  gamePath: string
): Promise<{
  healthy: boolean;
  issues: string[];
  launch: InstanceLaunchInfo;
  dependency: InstanceDependencyInfo;
}> {
  return ipcInvoke('instance:diagnose', { name, gamePath });
}

/**
 * 深度校验实例文件（只读）：发现「文件存在但已损坏」的客户端 JAR / 依赖库。
 * 供启动流水线在「补全」前判断是否真的需要重新下载。
 */
export async function verifyInstance(name: string, gamePath: string): Promise<InstanceIntegrityInfo> {
  return ipcInvoke<InstanceIntegrityInfo>('instance:verify', { name, gamePath });
}

/** 启动环境体检：不抛错，缺版本时返回 problem 供 UI 展示并引导修复 */
export async function getInstanceLaunchInfo(
  name: string,
  gamePath: string
): Promise<{
  launch: InstanceLaunchInfo | null;
  dependency: InstanceDependencyInfo | null;
  plan: unknown;
  problem?: { code: string; message: string };
}> {
  return ipcInvoke('instance:launch-info', { name, gamePath });
}

/** 读取某个版本 JSON 里实际声明的加载器（用于识别当前实例装了哪些加载器） */
export async function getVersionLoaders(gamePath: string, versionId: string): Promise<string[]> {
  return cached(cacheKey('versions:loaders', gamePath, versionId), CACHE_TTL.medium, () =>
    ipcInvoke<string[]>('instance:version-loaders', { gamePath, versionId }),
  );
}

// 版本信息（含发布时间和类型）
export interface VersionEntry {
  id: string;
  type: string;
  url: string;
  releaseTime: string;
}

export interface VersionListResult {
  versions: VersionEntry[];
  latest: { release: string; snapshot: string };
}

/** 版本清单缓存 key（页面初始 state 可用 peek 同步取用） */
export function versionManifestCacheKey(type?: string): string {
  return cacheKey('versions:list', type ?? 'all');
}

export async function getMinecraftVersionList(type?: string): Promise<VersionListResult> {
  return cached(versionManifestCacheKey(type), CACHE_TTL.long, () =>
    ipcInvoke<VersionListResult>('instance:version-list', { type }),
  );
}

export interface GameFolderInfo {
  /** 用户选择的原始路径 */
  inputPath: string;
  /** 归一化后的游戏根目录（含 versions/） */
  rootPath: string;
  kind: GameFolderKind;
  launcher: LauncherKind;
  launcherHints: string[];
  hasVersions: boolean;
  hasLibraries: boolean;
  hasAssets: boolean;
  versionCount: number;
  healthyCount: number;
  versions: ScannedVersion[];
  summary: VersionSummary;
  warnings: string[];
}

/** 扫描某个游戏目录（只读） */
export async function scanGameDir(
  gamePath: string
): Promise<{ versions: ScannedVersion[]; folder: GameFolderInfo | null }> {
  return ipcInvoke<{ versions: ScannedVersion[]; folder: GameFolderInfo | null }>('instance:scan-dir', {
    gamePath,
  });
}

/** 识别任意用户选择的文件夹：自动上溯到游戏根并汇总版本/启动器信息 */
export async function inspectGameFolder(
  folderPath: string
): Promise<{ normalized: { rootPath: string; kind: GameFolderKind; warnings: string[] }; info: GameFolderInfo }> {
  return ipcInvoke('instance:inspect-dir', { folderPath });
}

/** 自动发现本机常见位置的游戏目录（官方 / PCL2 / HMCL / 当前配置） */
export async function discoverGameFolders(extraPaths?: string[]): Promise<DiscoveryResult> {
  return ipcInvoke<DiscoveryResult>('instance:discover-dirs', { extraPaths });
}

// 从已安装版本导入实例
export async function importExistingInstance(
  name: string,
  gamePath: string,
  versionId: string,
  options?: {
    description?: string;
    java?: string;
    minMemory?: number;
    maxMemory?: number;
    /** 版本文件来源目录（默认 = gamePath） */
    sourceGamePath?: string;
    /** 导入方式：reference 引用原目录（默认，秒级） / copy 复制版本文件到实例目录 */
    mode?: ImportMode;
  }
): Promise<InstanceInfo> {
  const result = await ipcInvoke<InstanceInfo>('instance:import', {
    name,
    gamePath,
    versionId,
    ...options,
  });
  invalidate('instances:');
  return result;
}

// 通过系统对话框选择文件夹
export async function selectFolder(): Promise<{ folderPath: string } | null> {
  return ipcInvoke<{ folderPath: string } | null>('dialog:openFolder');
}

/** 在系统资源管理器中打开路径（error 为空字符串表示成功） */
export async function openPath(target: string): Promise<{ error: string }> {
  return ipcInvoke<{ error: string }>('system:open-path', { path: target });
}

export async function getForgeVersionList(mcVersion?: string): Promise<string[]> {
  return cached(cacheKey('versions:forge', mcVersion ?? 'all'), CACHE_TTL.long, () =>
    ipcInvoke<string[]>('instance:forge-version-list', { mcVersion }),
  );
}

export async function getFabricVersionList(mcVersion?: string): Promise<string[]> {
  return cached(cacheKey('versions:fabric', mcVersion ?? 'all'), CACHE_TTL.long, () =>
    ipcInvoke<string[]>('instance:fabric-version-list', { mcVersion }),
  );
}

export async function getQuiltVersionList(mcVersion?: string): Promise<string[]> {
  return cached(cacheKey('versions:quilt', mcVersion ?? 'all'), CACHE_TTL.long, () =>
    ipcInvoke<string[]>('instance:quilt-version-list', { mcVersion }),
  );
}

export async function getNeoForgeVersionList(mcVersion?: string): Promise<string[]> {
  return cached(cacheKey('versions:neoforge', mcVersion ?? 'all'), CACHE_TTL.long, () =>
    ipcInvoke<string[]>('instance:neoforge-version-list', { mcVersion }),
  );
}

// ==================== 安装表单所需的元数据接口 ====================

/** 实例名预检（格式 + 目录占用） */
export async function checkInstanceName(name: string, gamePath: string): Promise<InstanceNameCheck> {
  return ipcInvoke<InstanceNameCheck>('instance:check', { name, gamePath });
}

/** 列出所有可用安装位置（默认目录在首位） */
export async function getInstallLocations(): Promise<InstallLocation[]> {
  return cached('instances:locations', CACHE_TTL.short, () =>
    ipcInvoke<InstallLocation[]>('instance:locations'),
  );
}

/** 带归属信息的实例（多安装位置聚合后的条目） */
export interface InstanceWithLocation extends InstanceInfo {
  /** 实例所属游戏根目录（绝对路径） */
  gamePath: string;
  /** 所属安装位置的展示名 */
  locationLabel: string;
  isDefaultLocation: boolean;
}

/** 跨安装位置聚合实例列表（按最近游玩时间倒序） */
export async function listAllInstances(): Promise<{
  locations: InstallLocation[];
  instances: InstanceWithLocation[];
}> {
  return cached('instances:all', CACHE_TTL.short, () =>
    ipcInvoke('instance:list-all'),
  );
}

/** 加载器目录：一次拿到所有加载器类型、可用性与版本列表 */
export async function getLoaderCatalog(mcVersion?: string): Promise<LoaderOption[]> {
  return cached(cacheKey('versions:loader-catalog', mcVersion ?? 'all'), CACHE_TTL.long, () =>
    ipcInvoke<LoaderOption[]>('instance:loader-catalog', { mcVersion }),
  );
}

// Event listeners
export type InstallChannel = 'install' | 'repair';

export function onInstallProgress(
  callback: (data: { requestId: string; channel?: InstallChannel } & InstallProgress) => void
) {
  return onIpcEvent('instance:progress', callback);
}

export function onInstallComplete(
  callback: (data: {
    requestId: string;
    channel?: InstallChannel;
    data: InstanceInfo;
  }) => void
) {
  return onIpcEvent('instance:install-complete', callback);
}

export function onInstallError(
  callback: (data: { requestId: string; channel?: InstallChannel; error: string }) => void
) {
  return onIpcEvent('instance:install-error', callback);
}
