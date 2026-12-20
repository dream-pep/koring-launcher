// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export interface InstanceRuntime {
  minecraft: string;
  forge?: string;
  neoForged?: string;
  fabricLoader?: string;
  quiltLoader?: string;
  optifine?: string;
}

/** 导入方式：copy = 复制版本文件到实例；reference = 直接引用源游戏目录 */
export type ImportMode = 'copy' | 'reference';

export interface InstanceConfig {
  name: string;
  author?: string;
  description?: string;
  runtime: InstanceRuntime;
  /** 显式指定的启动版本 id（含加载器后缀）；留空则按 runtime 自动解析 */
  launchVersion?: string;
  /** 实例自定义资源根：指向提供 versions/libraries/assets 的目录（引用式导入时使用） */
  resourcePath?: string;
  /** 导入方式（仅导入产生的实例有值） */
  importMode?: ImportMode;
  java?: string;
  minMemory?: number;
  maxMemory?: number;
  vmOptions?: string[];
  mcOptions?: string[];
  server?: { host: string; port?: number; name?: string };
  showLog?: boolean;
  hideLauncher?: boolean;
  icon?: string;
  /** 是否收藏（画廊星标，跨启动持久化在 instance.json） */
  favorite?: boolean;
  /** 用户自定义分类标签（画廊筛选用，自由文本；空 = 未分类） */
  category?: string;
  creationDate: number;
  lastAccessDate: number;
  lastPlayedDate: number;
  playtime: number;
}

/** 依赖体检的 UI 快照 */
export interface InstanceDependencyInfo {
  ready: boolean;
  missingLibraries: number;
  missingVersions: string[];
  missingJar: boolean;
  missingAssetIndex: boolean;
  checkedLibraries: number;
}

export interface InstallProgress {
  stage: string;
  current: number;
  total: number;
  message?: string;
}

export type InstanceNameProblemCode =
  | 'empty'
  | 'too-long'
  | 'invalid-char'
  | 'reserved-name'
  | 'exists'
  | 'location-missing';

export interface InstanceNameCheck {
  /** 原始输入 */
  name: string;
  /** 去掉首尾空白的名称（落盘用这个） */
  normalized: string;
  /** 实例目录绝对路径 */
  path: string;
  available: boolean;
  code: InstanceNameProblemCode | null;
  /** 人类可读的原因（available 为 true 时为空串） */
  reason: string;
  /** 大小写不敏感的同名目录（Windows / macOS 上会真冲突） */
  conflicts: string[];
}

/**
 * 一个「安装位置」= 一个游戏根目录（`instances/` 的父目录）。
 * 默认位置取 `config.game.gameDir`，其余来自 `config.game.gameDirs`。
 */
export interface InstallLocation {
  /** 配置中的原始值（可能是相对路径） */
  path: string;
  /** 解析后的绝对路径 */
  resolvedPath: string;
  /** 展示名：默认目录为「默认」，其余取目录名 */
  label: string;
  isDefault: boolean;
  exists: boolean;
  /** 是否可写（决定能否在此新建实例） */
  writable: boolean;
  /** 该位置下已有实例数 */
  instanceCount: number;
  /** 该位置下已安装版本数（>0 说明可复用 libraries/assets） */
  versionCount: number;
}

/** 实例文件完整性信息（大小 / SHA1 深度校验） */
export interface InstanceIntegrityInfo {
  versionId: string;
  /** 所有已存在的文件都与版本清单一致 */
  ready: boolean;
  /** 可读问题清单，空数组 = 完好 */
  problems: string[];
  /** 客户端 JAR 校验失败时的绝对路径 */
  corruptedJar?: string;
  /** 校验失败的依赖库（相对 libraries 的路径） */
  corruptedLibraries: string[];
  checkedLibraries: number;
}

/** 安装表单可选的加载器类型 */
export type LoaderType = 'none' | 'fabric' | 'quilt' | 'forge' | 'neoforged';

export interface LoaderOption {
  type: LoaderType;
  label: string;
  /** 是否还需要用户选择具体版本 */
  requiresVersion: boolean;
  /** 当前实现是否支持自动安装 */
  supported: boolean;
  /** 可选版本（新 → 旧）；拉取失败时为空数组 */
  versions: string[];
  /** 默认选中版本（通常是最新）；无可用版本时为 null */
  latest: string | null;
  /** 降级说明（拉取失败 / 无可用版本 / 特殊限制） */
  note?: string;
}

export interface InstanceIconInfo {
  /** 可直接用于 <img src> 的地址：文件读成 data URL，instance.json 里的远程地址原样返回 */
  url: string | null;
  /** 图标来源：候选文件名，或 instance.json 中配置的路径 / 地址 */
  source: string | null;
  /** 图标文件修改时间（毫秒）；没有图标时为 0。渲染端用它作为缓存 key */
  mtimeMs: number;
  /** 原始字节数 */
  bytes: number;
  /** 有图标但不可用时的原因（过大 / 不是图片 / 读取失败） */
  problem?: string;
}
