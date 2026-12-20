// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export interface ProxiedImage {
  /** 内部地址（koring-res://cache/...）；失败为 null */
  url: string | null;
  width: number;
  height: number;
  bytes: number;
  /** 是否直接命中了磁盘缓存（未重新抓取） */
  cached: boolean;
  error?: string;
}

export interface ImageCacheInfo {
  /** 缓存目录绝对路径 */
  dir: string;
  bytes: number;
  files: number;
}
