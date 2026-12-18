/**
 * RemoteImage：远端图片经主进程代理 + 降采样后的 <img>。
 *
 * - http(s) 图源：交给主进程抓取并降采样，渲染端只解码目标尺寸（无跨域问题）；
 * - data: / koring-res: / 相对路径：本身可直接使用，原样渲染；
 * - 代理失败（断网、站点拦截、非图片响应）：回退原始地址，保证内容仍然可见。
 */

import { useEffect, useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";
import { resolveRemoteImage } from "@/api/image";

export interface RemoteImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  /** 原始图源 */
  source: string;
  /** 目标长边（按实际显示尺寸给，默认 640） */
  maxEdge?: number;
}

const isRemote = (source: string) => /^https?:/i.test(source);

export function RemoteImage({ source, maxEdge = 640, alt, onError, ...rest }: RemoteImageProps) {
  const [resolved, setResolved] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!source) {
      setResolved(null);
      setFailed(false);
      return;
    }
    if (!isRemote(source)) {
      setResolved(source);
      setFailed(false);
      return;
    }
    let alive = true;
    setResolved(null);
    setFailed(false);
    resolveRemoteImage(source, maxEdge)
      .then((result) => {
        if (!alive) return;
        if (result?.url) setResolved(result.url);
        else setFailed(true);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [source, maxEdge]);

  // 代理失败或代理文件已失效 → 用原始地址兜底；否则等解析结果
  const src = failed ? source : resolved;
  if (!src) return null;

  /** 代理文件被清空缓存/被容量逐出时，回退原始地址再试一次 */
  const handleError = (event: SyntheticEvent<HTMLImageElement>) => {
    if (!failed) setFailed(true);
    onError?.(event);
  };

  return <img src={src} alt={alt ?? ""} decoding="async" onError={handleError} {...rest} />;
}
