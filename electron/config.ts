import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import electron from 'electron';
import { createLogger } from './core/logger';
import { writeFileAtomicSync } from './core/fs-atomic';
import type {
  AppConfig, BackgroundMode, WidgetPermission, WidgetPlacement, WidgetSize, WidgetsConfig,
} from './shared/config';
export type {
  A11yConfig, ActivationConfig, AdvancedConfig, AppConfig, AppInfoConfig, BackgroundConfig,
  BackgroundMode, DownloadConfig, GameConfig, GameIsolation, InstanceMeta, JavaConfig,
  KoringDeviceConfig, NetworkConfig, SecurityIdConfig, ServerConfig, TerracottaConfig,
  ThemeConfig, UiConfig, UpdateConfig, WidgetPermission, WidgetPlacement, WidgetSize,
  WidgetsConfig,
} from './shared/config';
const { app } = electron;

const log = createLogger('config');

const CONFIG_FILE = 'Koring.yml';
const CURRENT_VERSION = 3;

/**
 * 配置文件路径：
 * - 打包后 → 系统用户数据目录（userData）。
 *   ⚠️ 不能放安装目录：NSIS 每次重装/升级都会经旧卸载器 RMDir /r 删除整个安装目录，
 *   /KEEP_APP_DATA 只保护 %APPDATA%（userData），安装目录内的配置文件会被清空
 * - 开发模式 → 项目根目录（与旧行为一致，方便调试）
 */
export function configPath(): string {
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), CONFIG_FILE);
  }
  return path.join(__dirname, '..', CONFIG_FILE);
}

/**
 * 内置预置公共节点（始终启用，不写入用户配置）。
 *
 * TerracottaService.resolvePublicNodes() 会把它们排在最前面传给 EasyTier，即使用户配置里
 * 一个节点都没填，启动联机服务时也会直接用这些节点撮合。
 *
 * 上游 v0.4.2 内置的 4 个节点里，`public.easytier.top` / `public2.easytier.cn` 两个域名
 * 已经 NXDOMAIN，两个 zkitfly 节点又会按地区 / HTTP 版本返回不同内容，国内直连经常拿不到
 * 真实地址，所以这里预置自建共享节点（只做打洞撮合，不转发流量）。
 *
 * ⚠️ 渲染端 `src/api/terracotta.ts` 的 `TERRACOTTA_DEFAULT_PUBLIC_NODES` 需要同步修改。
 */
export const TERRACOTTA_DEFAULT_PUBLIC_NODES: string[] = [
  'tcp://3.24.48.198:11010',
  'udp://3.24.48.198:11010',
];

const DEFAULTS: AppConfig = {
  version: CURRENT_VERSION,
  appVersion: '',
  oobe: true,
  app: { language: 'zh-CN' },
  theme: { darkMode: 'dark', parallax: true },/** 这里默认是auto,现在为了显示效果则选择dark */
  a11y: { reduceMotion: false, reduceTransparency: false, highContrast: false, contentBlurOpacity: 50 },
  koringDevice: { enabled: true },
  background: { bgType: 'image', image: '/background.png', images: [], video: '', intervalSec: 30, blur: 0, opacity: 100 },
  game: { gameDir: '.minecraft', resourceDir: '', isolation: 'instance', gameDirs: [], gameDirOrder: [], selectedInstance: '', dirAliases: {} },
  java: {
    javaPath: '',
    autoJavaPath: true,
    memMode: 'auto',
    memGB: 4,
    initialMemGB: 0,
    lockMemory: false,
    preferredIpStack: 'default',
    useJavaExe: false,
    gc: 'auto',
    jvmArgs: '',
    envVars: '',
  },
  advanced: { afterLaunch: 'minimize', winMode: 'default', customWidth: 854, customHeight: 480, gameArgs: '', preLaunchCmd: '', wrapperCmd: '', postExitCmd: '', refocusOnGameClose: false, alwaysShowInstallDetails: false, debugMode: false, server: { ip: '', port: 25565 } },
  download: { source: 'bmclapi', maxConcurrentDownloads: 10, maxConcurrentWrites: 10, customVersionManifest: '', customMavenHost: '', customAssetsHost: '' },
  network: {
    securityId: { enabled: false, authUrl: '' },
    terracotta: { publicNodes: [], binaryPath: '' },
  },
  ui: { showInstanceTitle: true, showHomeAccount: true, showTaskButton: true, homeTitleDetail: 'version', showQuickActions: true, defaultPage: 'home', compactInstanceCards: false, showPlayTime: true, showInstanceSavesTab: true, showInstanceScreenshotsTab: true, skipNonEssentialWarnings: false },
  activation: { versionOk: false, deviceOk: false, checkedAt: 0, version: '', reason: '', upgradeTarget: '' },
  update: { state: 'idle', version: '', percent: 0, transferred: 0, total: 0, source: 'github', channel: 'woker', sourcePreference: 'account', autoDownload: false, notifyNewVersion: true, error: '' },
  widgets: { items: [], permissions: {} },
  instances: [],
};

const WIDGET_SIZE_DIMENSIONS: Record<WidgetSize, { columns: number; rows: number }> = {
  '1x1': { columns: 1, rows: 1 },
  '2x1': { columns: 2, rows: 1 },
  '2x2': { columns: 2, rows: 2 },
};

function normalizeWidgets(value: unknown): WidgetsConfig {
  const source = (value && typeof value === 'object' ? value : {}) as {
    items?: unknown;
    permissions?: unknown;
  };
  const placed: WidgetPlacement[] = [];
  const seenIds = new Set<string>();
  const rawItems = Array.isArray(source.items) ? source.items : [];

  const overlaps = (candidate: WidgetPlacement): boolean =>
    placed.some((item) => {
      const a = WIDGET_SIZE_DIMENSIONS[item.size as WidgetSize] ?? WIDGET_SIZE_DIMENSIONS['1x1'];
      const b = WIDGET_SIZE_DIMENSIONS[candidate.size];
      return (
        candidate.column < item.column + a.columns &&
        item.column < candidate.column + b.columns &&
        candidate.row < item.row + a.rows &&
        item.row < candidate.row + b.rows
      );
    });

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const widgetId = typeof item.widgetId === 'string' ? item.widgetId.trim() : '';
    if (!widgetId) continue;
    const size: WidgetSize =
      item.size === '2x1' || item.size === '2x2' || item.size === '1x1' ? item.size : '1x1';
    const columns = WIDGET_SIZE_DIMENSIONS[size].columns;
    const rawColumn = item.column === 1 ? 1 : 0;
    const column = (columns === 2 ? 0 : rawColumn) as 0 | 1;
    const rawRow = Number(item.row);
    const row = Number.isFinite(rawRow) && rawRow >= 0 ? Math.floor(rawRow) : 0;
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    if (!id || seenIds.has(id)) {
      id = `widget-${Date.now()}-${placed.length}-${Math.random().toString(36).slice(2, 8)}`;
    }
    seenIds.add(id);

    let placement: WidgetPlacement = {
      id,
      widgetId,
      size,
      column,
      row,
      createdAt: Number(item.createdAt) || Date.now(),
    };

    // 修复旧配置里的重叠：从第一行起找第一个完整可放下的位置。
    if (overlaps(placement)) {
      let candidateRow = 0;
      let found = false;
      while (!found && candidateRow < 10000) {
        const candidate = { ...placement, row: candidateRow };
        if (!overlaps(candidate)) {
          placement = candidate;
          found = true;
        } else {
          candidateRow += 1;
        }
      }
    }
    placed.push(placement);
  }

  const allowedIds = new Set(placed.map((item) => item.id));
  const permissions: Record<string, WidgetPermission> = {};
  const rawPermissions =
    source.permissions && typeof source.permissions === 'object'
      ? (source.permissions as Record<string, unknown>)
      : {};
  for (const [id, rawPermission] of Object.entries(rawPermissions)) {
    if (!allowedIds.has(id) || !rawPermission || typeof rawPermission !== 'object') continue;
    const permission = rawPermission as Record<string, unknown>;
    if (permission.state !== 'granted' && permission.state !== 'denied') continue;
    const scopes = Array.isArray(permission.scopes)
      ? permission.scopes.filter((scope): scope is string => typeof scope === 'string' && scope.length > 0)
      : [];
    permissions[id] = {
      scopes: [...new Set(scopes)],
      state: permission.state,
      decidedAt: Number(permission.decidedAt) || Date.now(),
    };
  }

  return { items: placed, permissions };
}

function migrate(config: AppConfig, raw?: Partial<AppConfig>): AppConfig {
  if (config.version < 1) {
    config.version = 1;
  }

  // 下载配置迁移：fileSource / versionSource / speedLimit → source + threads
  const legacy = config.download as unknown as {
    fileSource?: string;
    versionSource?: string;
    speedLimit?: number;
    source?: string;
    threads?: number;
    maxConcurrentDownloads?: number;
    maxConcurrentWrites?: number;
    customVersionManifest?: string;
    customMavenHost?: string;
    customAssetsHost?: string;
  };
  if (!legacy.source) {
    const raw = legacy.fileSource || legacy.versionSource;
    legacy.source = raw === 'official' ? 'official' : 'bmclapi';
  }
  const rawDownload = raw?.download as Record<string, unknown> | undefined;
  const hasNewDownloadSetting = Boolean(
    rawDownload && Object.prototype.hasOwnProperty.call(rawDownload, 'maxConcurrentDownloads')
  );
  const migratedThreads = Number(legacy.threads);
  const rawDownloads =
    !hasNewDownloadSetting &&
    Number.isFinite(migratedThreads) &&
    migratedThreads > 0
      ? migratedThreads
      : Number(legacy.maxConcurrentDownloads);
  const maxConcurrentDownloads = Number.isFinite(rawDownloads) && rawDownloads > 0
    ? Math.min(10, Math.max(1, Math.floor(rawDownloads)))
    : DEFAULTS.download.maxConcurrentDownloads;
  const rawWrites = Number(legacy.maxConcurrentWrites);
  const maxConcurrentWrites = Number.isFinite(rawWrites) && rawWrites > 0
    ? Math.min(50, Math.max(1, Math.floor(rawWrites)))
    : DEFAULTS.download.maxConcurrentWrites;
  config.download = {
    source: legacy.source === 'official' || legacy.source === 'custom' ? legacy.source : 'bmclapi',
    maxConcurrentDownloads,
    maxConcurrentWrites,
    customVersionManifest: legacy.customVersionManifest || '',
    customMavenHost: legacy.customMavenHost || '',
    customAssetsHost: legacy.customAssetsHost || '',
  };

  config.ui.defaultPage = config.ui.defaultPage === 'gallery' ? 'gallery' : 'home';
  config.java.envVars = typeof config.java.envVars === 'string' ? config.java.envVars : '';
  config.advanced.wrapperCmd = typeof config.advanced.wrapperCmd === 'string' ? config.advanced.wrapperCmd : '';
  config.advanced.postExitCmd = typeof config.advanced.postExitCmd === 'string' ? config.advanced.postExitCmd : '';

  // 版本隔离档位：非法值兜底成「隔离到实例目录」（旧配置没有该字段时 mergeDeep 已补默认值）
  const isolation = config.game.isolation as string | undefined;
  config.game.isolation = isolation === 'version' || isolation === 'none' ? isolation : 'instance';

  // KoringDevice 服务开关：旧配置没有该键 → 默认开启（保持既有行为）；
  // 非对象/非法值也归一化为布尔，避免下游读取到 undefined。
  config.koringDevice = { enabled: config.koringDevice?.enabled !== false };

  // 背景配置：补齐新增字段并兜底非法值（旧配置没有这些键时 mergeDeep 已补默认值）
  const bg = config.background;
  const validModes: BackgroundMode[] = ['image', 'slideshow', 'video', 'ascii', 'color'];
  if (!validModes.includes(bg.bgType)) bg.bgType = 'image';
  bg.images = Array.isArray(bg.images)
    ? [...new Set(bg.images.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))]
    : [];
  bg.video = typeof bg.video === 'string' ? bg.video : '';
  bg.intervalSec = Math.min(3600, Math.max(5, Number(bg.intervalSec) || 30));

  // 更新来源偏好：旧配置没有该键 → 默认 Account 优先；非法值同样回落默认。
  const pref = (config.update as { sourcePreference?: unknown } | undefined)?.sourcePreference;
  config.update.sourcePreference = pref === 'github' ? 'github' : 'account';

  config.widgets = normalizeWidgets(config.widgets);

  return config;
}

function diffValue(full: unknown, defaultVal: unknown): unknown {
  if (full === null || full === undefined) return undefined;
  if (typeof full !== 'object' || typeof defaultVal !== 'object') {
    return full === defaultVal ? undefined : full;
  }
  if (Array.isArray(full) && Array.isArray(defaultVal)) {
    return JSON.stringify(full) === JSON.stringify(defaultVal) ? undefined : full;
  }
  if (Array.isArray(full) !== Array.isArray(defaultVal)) return full;

  const fullObj = full as Record<string, unknown>;
  const defaultObj = defaultVal as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  for (const key of Object.keys(fullObj)) {
    const d = diffValue(fullObj[key], defaultObj[key]);
    if (d !== undefined) {
      result[key] = d;
    }
  }

  return Object.keys(result).length === 0 ? undefined : result;
}

export function configExists(): boolean {
  try {
    return fs.existsSync(configPath());
  } catch {
    return false;
  }
}

/** 默认配置的深拷贝：避免调用方修改嵌套对象时污染共享的 DEFAULTS */
function defaultConfig(): AppConfig {
  return structuredClone(DEFAULTS);
}

/**
 * 解析失败的配置文件改名备份（Koring.yml.broken-<时间戳>），
 * 防止随后的保存用默认值静默覆盖用户原有配置。
 */
function backupBrokenConfig(filePath: string, reason: unknown): void {
  const backup = `${filePath}.broken-${Date.now()}`;
  const why = reason instanceof Error ? reason.message : String(reason);
  try {
    fs.renameSync(filePath, backup);
    log.warn(`配置文件解析失败，已备份为 ${path.basename(backup)} 并使用默认配置：${why}`);
  } catch (e) {
    log.warn(`配置文件解析失败（${why}），备份失败：${e instanceof Error ? e.message : String(e)}，使用默认配置`);
  }
}

export function loadConfig(): AppConfig {
  const filePath = configPath();
  if (!fs.existsSync(filePath)) {
    return defaultConfig();
  }

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf-8');
  } catch (e) {
    log.warn(`读取配置文件失败，使用默认配置：${e instanceof Error ? e.message : String(e)}`);
    return defaultConfig();
  }
  if (!raw.trim()) return defaultConfig();

  try {
    const parsed = yaml.load(raw) as Partial<AppConfig>;
    // 用 mergeDeep 补齐嵌套默认值：旧配置文件缺少新键时不会变成 undefined
    const config = migrate(mergeDeep(defaultConfig(), parsed) as AppConfig, parsed);
    config.version = CURRENT_VERSION;
    return config;
  } catch (e) {
    backupBrokenConfig(filePath, e);
    return defaultConfig();
  }
}

/**
 * 保存配置（稀疏：仅写与默认值不同的部分）。
 * - force=true：全量写入（首次启动使用，保证配置文件在安装目录可见）
 * - 稀疏结果为空时：保留现有文件不删（重置由 config:reset / factoryReset 显式删除）
 */
export function saveConfig(config: AppConfig, force = false): void {
  const filePath = configPath();
  const sparse = diffValue(config, DEFAULTS) as Record<string, unknown> | undefined;
  log.debug(`saveConfig → ${filePath} (force=${force}, 稀疏键=${sparse ? Object.keys(sparse).length : 0})`);

  if (!sparse || Object.keys(sparse).length === 0) {
    if (force) {
      writeFileAtomicSync(filePath, yaml.dump(config, { lineWidth: -1 }));
    }
    return;
  }

  // 原子写入（临时文件 + rename）：写到一半崩溃/断电不会留下截断的配置文件
  const yamlStr = yaml.dump(sparse, { lineWidth: -1 });
  writeFileAtomicSync(filePath, yamlStr);
}

// ==================== 主进程权威配置模型 ====================
// 主进程内存缓存是唯一权威（single source of truth）：
// 渲染进程通过 config:update 提交补丁 → updateConfig 合并 → debounce 稀疏写盘
// 启动游戏时直接读内存缓存，保证永远是最新配置（无磁盘竞争）。

let current: AppConfig | null = null;

function mergeDeep<T>(base: T, patch: unknown): T {
  if (patch === null || patch === undefined) return base;
  if (typeof base !== 'object' || typeof patch !== 'object' || Array.isArray(base) || Array.isArray(patch)) {
    return patch as T;
  }
  const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const key of Object.keys(patch as Record<string, unknown>)) {
    result[key] = mergeDeep(result[key], (patch as Record<string, unknown>)[key]);
  }
  return result as T;
}

/** 读取当前配置（内存优先，未加载则从磁盘读取） */
export function getConfig(): AppConfig {
  if (!current) {
    current = loadConfig();
    // 注意：不在此处刷新 appVersion —— 升级后保持旧版本号，
    // 由渲染端 upvp（版本更新引导）流程完成后写入新版本号
  }
  return current;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushConfig();
  }, 300);
}

/** 立即将内存配置写盘（应用退出前调用） */
export function flushConfig(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (current) {
    log.debug('flushConfig：内存配置落盘');
    saveConfig(current);
  }
}

/**
 * 深度合并补丁到内存配置并返回合并结果（300ms debounce 写盘）。
 * options.save=false：只更新内存（如下载进度这类高频瞬时值），随下一次正常写盘一起落盘。
 */
export function updateConfig(patch: Record<string, unknown>, options?: { save?: boolean }): AppConfig {
  const base = getConfig();
  current = mergeDeep(base, patch) as AppConfig;
  if (options?.save === false) return current;
  log.debug('config:update 补丁顶层键', Object.keys(patch ?? {}));
  scheduleSave();
  return current;
}

/** 删除内存配置中的指定顶层键（如 koringUser），300ms debounce 写盘 */
export function deleteConfigKey(key: string): AppConfig {
  const base = getConfig();
  const next = { ...(base as unknown as Record<string, unknown>) };
  delete next[key];
  current = next as unknown as AppConfig;
  log.debug(`config:delete 顶层键 ${key}`);
  scheduleSave();
  return current;
}
