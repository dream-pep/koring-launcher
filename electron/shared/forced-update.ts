// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

/** 强制升级页面的状态机 */
export type ForcedUpdateState =
  | 'idle'
  | 'resolving'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface ForcedUpdateStatus {
  state: ForcedUpdateState;
  /** 下载进度（0-100） */
  percent: number;
  transferred: number;
  total: number;
  /** 目标版本（不含 v 前缀，如 1.2.7-44） */
  version?: string;
  /** 安装包文件名 */
  fileName?: string;
  /** 已下载安装包的完整路径（安装时使用） */
  filePath?: string;
  /** 是否为开发模式（dev 下点击安装仅重启应用，不执行安装） */
  dev: boolean;
  error?: string;
}
