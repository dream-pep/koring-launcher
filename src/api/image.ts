import { ipcInvoke } from "./ipc";
import type { ImageCacheInfo, ProxiedImage } from "@shared/image";
export type { ImageCacheInfo, ProxiedImage } from "@shared/image";

/**
 * 把第三方图片地址转成内部地址。
 *
 * 主进程负责抓取、按 maxEdge 降采样、重编码并落盘到 userData/image-cache，
 * 渲染端因此不需要直连外部图站（无跨域问题），也只解码屏幕所需尺寸。
 */
export const resolveRemoteImage = (source: string, maxEdge = 640): Promise<ProxiedImage | null> =>
  ipcInvoke<ProxiedImage | null>("image:resolve", { url: source, maxEdge });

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
