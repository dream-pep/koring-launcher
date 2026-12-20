import { ipcInvoke, onIpcEvent } from './ipc';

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
 * KoringDevice 服务开关：
 * - true  ：启动/校验时查询设备状态（含黑名单），保留设备上报与心跳；
 * - false ：不再请求 /device/status、不再校验黑名单，但 /device/report、
 *           /device/notifications 与 2 分钟心跳仍然保留。
 */
export interface KoringDeviceConfig {
  enabled: boolean;
}

/** 背景呈现方式：单图 / 多图轮播 / 静音视频 / ASCII 动态背景（color 为旧版纯色背景，继续兼容） */
export type BackgroundMode = "image" | "slideshow" | "video" | "ascii" | "color";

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
  /** 共享资源目录（可选）：versions / libraries / assets 从该目录读取；留空表示各实例自包含 */
  resourceDir: string;
  /**
   * 全局版本隔离档位：
   * - `instance`：mods / saves / config 等隔离在各自实例目录（默认）；
   * - `version`：隔离到资源根 `versions/<实际启动版本>/`，同版本实例共用；
   * - `none`：不隔离，共用资源根目录。
   */
  isolation: GameIsolation;
  /** 已添加的游戏目录列表 */
  gameDirs: string[];
  /**
   * 目录显示顺序：切换「当前游戏目录」时不重排，列表选项保持原位。
   * 新增目录追加到末尾，删除目录自动剔除。
   */
  gameDirOrder: string[];
  /** 当前选中的实例 ID（空 = 未选择）；首页启动与实例页「选择该版本」共用同一个值 */
  selectedInstance: string;
  /** 目录显示名（重命名）：key = 规范化路径，value = 自定义名称；只影响展示 */
  dirAliases: Record<string, string>;
}

export interface JavaConfig {
  javaPath: string;
  /** 自动选择 Java：开启后忽略 javaPath，按实例的 Minecraft 版本挑选最合适的运行时 */
  autoJavaPath: boolean;
  memMode: string;
  memGB: number;
  /** 初始内存 -Xms（GB）；0 = 不主动设置 */
  initialMemGB: number;
  /** 锁定内存：-Xms = -Xmx */
  lockMemory: boolean;
  /** IP 协议偏好：ipv4 / default / ipv6 */
  preferredIpStack: string;
  /** 用 java.exe 替代 javaw.exe */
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
  wrapperCmd: string;
  postExitCmd: string;
  refocusOnGameClose: boolean;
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
  compactInstanceCards: boolean;
  showPlayTime: boolean;
  showInstanceSavesTab: boolean;
  showInstanceScreenshotsTab: boolean;
  skipNonEssentialWarnings: boolean;
}

/** 激活状态（OOBE / 启动校验结果，见 electron/config.ts 同名段） */
export interface ActivationConfig {
  versionOk: boolean;
  deviceOk: boolean;
  checkedAt: number;
  version: string;
  reason: string;
  upgradeTarget: string;
}

export interface DownloadConfig {
  /** 下载源：official（官方） | bmclapi（BMCLAPI 镜像，默认） | custom（自定义镜像地址） */
  source: string;
  /** 最多同时下载的文件数（1–10） */
  maxConcurrentDownloads: number;
  /** 最多同时写入磁盘的文件数（1–50） */
  maxConcurrentWrites: number;
  /** 自定义源的版本清单地址 */
  customVersionManifest: string;
  /** 自定义源的 Maven 仓库地址 */
  customMavenHost: string;
  /** 自定义源的 Assets 地址 */
  customAssetsHost: string;
}

export interface SecurityIdConfig {
  enabled: boolean;
  authUrl: string;
}

export interface TerracottaConfig {
  /** 附加公共节点（host:port），与上游内置节点一起作为 public_nodes 传入 */
  publicNodes: string[];
  /** 自定义二进制路径；留空 = 自动定位/下载 */
  binaryPath: string;
}

export interface NetworkConfig {
  securityId: SecurityIdConfig;
  terracotta: TerracottaConfig;
}

/** 更新进度持久化（主进程 updater 写入） */
export interface UpdateConfig {
  state: string;
  version: string;
  percent: number;
  transferred: number;
  total: number;
  source: string;
  channel: string;
  sourcePreference?: 'account' | 'github';
  autoDownload: boolean;
  notifyNewVersion: boolean;
  error: string;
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

export type WidgetSize = "1x1" | "2x1" | "2x2";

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
  state: "granted" | "denied";
  decidedAt: number;
}

export interface WidgetsConfig {
  items: WidgetPlacement[];
  permissions: Record<string, WidgetPermission>;
}

export interface AppConfig {
  version: number;
  /** 当前应用版本号（写入配置时由主进程刷新） */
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

export async function getConfig(): Promise<AppConfig> {
  const result = await ipcInvoke<AppConfig>('config:get');
  return result;
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await ipcInvoke('config:save', config);
}

/**
 * 主进程权威更新配置：提交 { section, patch } 补丁，
 * 主进程深度合并、debounce 稀疏写盘并广播 config:changed。
 * 返回合并后的完整配置。
 */
export async function updateConfig(section: string, patch: unknown): Promise<AppConfig> {
  return ipcInvoke<AppConfig>('config:update', { section, patch });
}

/** 监听主进程广播的配置变更（完整配置） */
export function onConfigChanged(callback: (config: AppConfig) => void): () => void {
  return onIpcEvent<AppConfig>('config:changed', callback);
}
