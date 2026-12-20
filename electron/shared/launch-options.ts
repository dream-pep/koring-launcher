// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export interface JavaCandidate {
  path: string;
  version?: string;
  majorVersion?: number;
  vendor?: string;
}

/**
 * Java 自动匹配方案（供设置页展示「启动该版本会使用哪个 Java」）。
 */
export interface JavaPlan {
  /** 该 MC 版本要求的 Java 主版本 */
  requiredMajor: number;
  /** 自动匹配到的 Java 路径（本机没有可用 Java 时为 undefined） */
  pickedPath?: string;
  /** 本机扫描到的全部 Java */
  candidates: JavaCandidate[];
}

/** 游戏启动所需的账户档案 */
export interface LaunchProfile {
  username: string;
  uuid: string;
  accessToken?: string;
}

/** 快速联机目标服务器 */
export interface LaunchServer {
  ip: string;
  port?: number;
}
