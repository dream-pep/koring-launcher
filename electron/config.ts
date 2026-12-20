import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import electron from 'electron';
import { createLogger } from './core/logger';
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

export interface ThemeConfig {
  darkMode: string;
  parallax: boolean;
}

export interface A11yConfig {
  reduceMotion: boolean;
  reduceTransparency: boolean;
  highContrast: boolean;
  contentBlurOpacity: number;
}

/**
 * KoringDevice 服务开关（用户隐私/功能选择）：
 * - true  ：启动/校验时查询设备状态（含黑名单），并保留设备上报与心跳；
 * - false ：**不再请求 /device/status、不再校验黑名单**，但 /device/report、
 *           /device/notifications 与 2 分钟心跳仍然保留（见 OOBE 提示文案）。
 * 默认 true，老配置迁移为 true，保持既有行为。
 */
export interface KoringDeviceConfig {
  enabled: boolean;
}

/** 背景呈现方式：单图 / 多图轮播 / 静音视频 / ASCII 动态背景（color 为旧版纯色背景，继续兼容） */
export type BackgroundMode = 'image' | 'slideshow' | 'video' | 'ascii' | 'color';

export interface BackgroundConfig {
  bgType: BackgroundMode;
  /** 单图模式 / 旧版纯色模式的背景值（文件路径或颜色） */
  image: string;
  /** 多图轮播的图片列表（userData 内受管文件路径） */
  images: string[];
  /** 视频模式的视频文件路径（userData 内受管文件） */
  video: string;
  /** 多图轮播间隔（秒） */
  intervalSec: number;
  blur: number;
  opacity: number;
}

/** 全局版本隔离档位（PCL2 三档）：隔离到实例目录 / 隔离到版本目录 / 不隔离 */
export type GameIsolation = 'instance' | 'version' | 'none';

export interface GameConfig {
  gameDir: string;
  /**
   * 共享资源目录（可选）：versions / libraries / assets 从该目录读取。
   * 留空表示各实例自包含（实例目录内的 versions/libraries/assets）。
   * 启动解析顺序：实例 resourcePath → 实例目录 → 此处配置的共享目录。
   */
  resourceDir: string;
  /**
   * 全局版本隔离档位（对齐 PCL2 的「版本隔离」）：
   * - `instance`：运行数据（mods / saves / config / resourcepacks / screenshots…）隔离在各自实例目录；
   * - `version`：隔离到版本目录，运行数据落在资源根的 `versions/<实际启动版本>/` 下（同版本的多个实例共用）；
   * - `none`：不隔离，所有实例共用资源根目录（--gameDir 指到资源根）。
   */
  isolation: GameIsolation;
  /** 已添加的游戏目录列表 */
  gameDirs: string[];
  /** 目录显示顺序：切换当前目录时不重排，列表选项保持原位 */
  gameDirOrder: string[];
  /**
   * 当前选中的实例（实例 ID，非显示名）。空字符串 = 未选择。
   * 首页启动 / 实例页「选择该版本」都以它为唯一依据，全局同一时刻只有一个。
   */
  selectedInstance: string;
  /**
   * 目录显示名（重命名）：key = 规范化后的绝对路径，value = 用户自定义名称。
   * 仅影响设置页/启动器展示，不改变磁盘路径。
   */
  dirAliases: Record<string, string>;
}

export interface JavaConfig {
  javaPath: string;
  /** 自动选择 Java：开启后忽略 javaPath，按实例的 Minecraft 版本挑选最合适的运行时 */
  autoJavaPath: boolean;
  memMode: string;
  memGB: number;
  /** 初始内存 -Xms（GB）；0 = 不主动设置（沿用实例的最小内存） */
  initialMemGB: number;
  /** 锁定内存：令 -Xms = -Xmx，固定堆大小（减少延迟抖动，代价是全程占用接近最大分配） */
  lockMemory: boolean;
  /** IP 协议偏好：ipv4 / default / ipv6 → 追加 -Djava.net.preferIPv4Stack / preferIPv6Stack */
  preferredIpStack: string;
  /** 用 java.exe 替代 javaw.exe（能看到控制台输出，便于排查启动问题） */
  useJavaExe: boolean;
  gc: string;
  jvmArgs: string;
  /** 启动游戏时附加的环境变量，每行一个 KEY=VALUE */
  envVars: string;
}

export interface ServerConfig {
  ip: string;
  port: number;
}

export interface AdvancedConfig {
  afterLaunch: string;
  winMode: string;
  customWidth: number;
  customHeight: number;
  gameArgs: string;
  preLaunchCmd: string;
  /** 包装启动命令：会与启动前命令一起放在 Java 命令之前 */
  wrapperCmd: string;
  /** 游戏退出后执行的命令 */
  postExitCmd: string;
  /** 游戏退出后把启动器拉回前台 */
  refocusOnGameClose: boolean;
  /** 任务卡片默认展开诊断详情 */
  alwaysShowInstallDetails: boolean;
  debugMode: boolean;
  /** 快速进入服务器（启动后自动加入；ip 为空则不自动加入） */
  server: ServerConfig;
}

export interface AppInfoConfig {
  /** 界面语言偏好（zh-CN | en-US）；语言包开发中，暂仅保存并设置 <html lang> */
  language: string;
}

export interface UiConfig {
  /** 首页实例标题显示 */
  showInstanceTitle: boolean;
  /** 首页左上角 Minecraft 账户卡显示 */
  showHomeAccount: boolean;
  /** 标题栏任务队列按钮显示 */
  showTaskButton: boolean;
  /** 首页实例标题下的副信息：version（版本）/ loader（加载器）/ playtime（游玩时长）/ none */
  homeTitleDetail: string;
  /** 首页启动按钮下方的快捷入口（选择实例 / 打开目录） */
  showQuickActions: boolean;
  /** 启动后的默认页面：home / gallery */
  defaultPage: string;
  /** 实例列表使用紧凑行布局 */
  compactInstanceCards: boolean;
  /** 实例卡片显示游玩时长 */
  showPlayTime: boolean;
  /** 实例详情显示「存档」页签 */
  showInstanceSavesTab: boolean;
  /** 实例详情显示「截图」页签 */
  showInstanceScreenshotsTab: boolean;
  /** 跳过低风险操作的确认弹窗 */
  skipNonEssentialWarnings: boolean;
}

/**
 * 激活状态（OOBE / 启动校验结果落盘）：
 * - versionOk：版本策略校验通过（未被禁激活、无强制升级）
 * - deviceOk：设备已登记且未被拉黑
 * 两者同时为真才算「完成激活」（step-finish 与启动门禁据此放行）。
 */
export interface ActivationConfig {
  versionOk: boolean;
  deviceOk: boolean;
  /** 最近一次校验时间戳（ms） */
  checkedAt: number;
  /** 最近一次校验时的程序版本 */
  version: string;
  /** 最近一次禁激活 / 黑名单原因（展示用） */
  reason: string;
  /** 最近一次版本策略要求的升级目标版本（供更新页优先选用） */
  upgradeTarget: string;
}

/**
 * 下载配置：主进程所有安装 / 依赖补齐的唯一来源。
 * 旧的 fileSource / versionSource / speedLimit 已废弃：
 * - fileSource + versionSource 合并为统一的 source
 * - speedLimit 删除（@xmcl/file-transfer 无带宽限制能力，保留会变成假设置）
 */
export interface DownloadConfig {
  /** 下载源：official | bmclapi | custom */
  source: string;
  /** 最多同时下载的文件数（1-10），作用于 libraries 与 assets */
  maxConcurrentDownloads: number;
  /** 最多同时写入磁盘的文件数（1-50） */
  maxConcurrentWrites: number;
  /** 自定义源：版本清单地址 */
  customVersionManifest: string;
  /** 自定义源：Maven 仓库根地址 */
  customMavenHost: string;
  /** 自定义源：资源文件根地址 */
  customAssetsHost: string;
}

export interface SecurityIdConfig {
  enabled: boolean;
  authUrl: string;
}

export interface InstanceMeta {
  name: string;
  displayName: string;
  icon: string;
  gameVersion: string;
  loader: string;
  loaderVersion: string;
  createdAt: number;
  lastPlayed: number;
  playtime: number;
}

/** 陶瓦联机（Terracotta）配置 */
export interface TerracottaConfig {
  /** 附加的 EasyTier 公共节点（会与上游内置节点合并） */
  publicNodes: string[];
  /** 自定义二进制路径（空则自动定位：打包内置 → dev → userData） */
  binaryPath: string;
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

export interface NetworkConfig {
  securityId: SecurityIdConfig;
  terracotta: TerracottaConfig;
}

/** 更新进度持久化（主进程 updater 写入；重启后可恢复/展示） */
export interface UpdateConfig {
  /** 状态：idle/checking/available/not-available/downloading/paused/downloaded/installing/error */
  state: string;
  /** 目标版本号 */
  version: string;
  /** 下载进度百分比 0-100 */
  percent: number;
  transferred: number;
  total: number;
  /** 上一次实际用到的源：github / 加速源域名 / account */
  source: string;
  /** 更新通道：woker（慢走，仅正式版）/ runner（跑步，含预览版） */
  channel: string;
  /** 更新来源偏好：account（优先调用 Account 更新接口，失败回落 GitHub）/ github */
  sourcePreference: 'account' | 'github';
  /** 普通更新检查发现新版本后自动开始下载 */
  autoDownload: boolean;
  /** 发现新版本时是否弹出提示 */
  notifyNewVersion: boolean;
  error: string;
}

export interface AppConfig {
  /** 配置结构版本（迁移用） */
  version: number;
  /** 当前应用版本号（app.getVersion()，每次启动刷新；配置文件自述用） */
  appVersion: string;
  oobe: boolean;
  app: AppInfoConfig;
  theme: ThemeConfig;
  a11y: A11yConfig;
  koringDevice: KoringDeviceConfig;
  background: BackgroundConfig;
  game: GameConfig;
  java: JavaConfig;
  advanced: AdvancedConfig;
  download: DownloadConfig;
  network: NetworkConfig;
  ui: UiConfig;
  activation: ActivationConfig;
  update: UpdateConfig;
  widgets: WidgetsConfig;
  instances: InstanceMeta[];
}

export type WidgetSize = '1x1' | '2x1' | '2x2';

export interface WidgetPlacement {
  id: string;
  widgetId: string;
  size: WidgetSize;
  column: 0 | 1;
  row: number;
  createdAt: number;
}

export interface WidgetPermission {
  scopes: string[];
  state: 'granted' | 'denied';
  decidedAt: number;
}

export interface WidgetsConfig {
  items: WidgetPlacement[];
  permissions: Record<string, WidgetPermission>;
}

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

export function loadConfig(): AppConfig {
  const filePath = configPath();
  if (!fs.existsSync(filePath)) {
    return { ...DEFAULTS };
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return { ...DEFAULTS };
    const parsed = yaml.load(raw) as Partial<AppConfig>;
    // 用 mergeDeep 补齐嵌套默认值：旧配置文件缺少新键时不会变成 undefined
    const config = migrate(mergeDeep(DEFAULTS, parsed) as AppConfig, parsed);
    config.version = CURRENT_VERSION;
    return config;
  } catch {
    return { ...DEFAULTS };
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
      fs.writeFileSync(filePath, yaml.dump(config, { lineWidth: -1 }), 'utf-8');
    }
    return;
  }

  const yamlStr = yaml.dump(sparse, { lineWidth: -1 });
  fs.writeFileSync(filePath, yamlStr, 'utf-8');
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

/** 深度合并补丁到内存配置并返回合并结果（300ms debounce 写盘） */
export function updateConfig(patch: Record<string, unknown>): AppConfig {
  const base = getConfig();
  current = mergeDeep(base, patch) as AppConfig;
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
