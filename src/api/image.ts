import { ipcInvoke } from "./ipc";

/** 主进程远端图片代理的返回值 */
export interface ProxiedImage {
  /** 内部地址（koring-res://cache/...）；失败为 null */
  url: string | null;
  width: number;
  height: number;
  bytes: number;
  /** 是否直接命中磁盘缓存（未重新抓取） */
  cached: boolean;
  error?: string;
}

/**
 * 把第三方图片地址转成内部地址。
 *
 * 主进程负责抓取、按 maxEdge 降采样、重编码并落盘到 userData/image-cache，
 * 渲染端因此不需要直连外部图站（无跨域问题），也只解码屏幕所需尺寸。
 */
export const resolveRemoteImage = (source: string, maxEdge = 640): Promise<ProxiedImage | null> =>
  ipcInvoke<ProxiedImage | null>("image:resolve", { url: source, maxEdge });

/** 图片缓存占用（设置 → 存储 → 缓存清理） */
export interface ImageCacheInfo {
  /** 缓存目录绝对路径 */
  dir: string;
  bytes: number;
  files: number;
}

/** 清空图片缓存的返回值 */
export interface ImageCacheClearResult {
  removed: number;
  freedBytes: number;
}

/** 统计图片缓存占用 */
export const getImageCacheInfo = (): Promise<ImageCacheInfo> => ipcInvoke<ImageCacheInfo>("image:cache-info");

/** 清空图片缓存（只删代理生成的哈希文件） */
export const clearImageCache = (): Promise<ImageCacheClearResult> =>
  ipcInvoke<ImageCacheClearResult>("image:cache-clear");
