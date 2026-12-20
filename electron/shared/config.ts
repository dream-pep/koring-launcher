// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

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
