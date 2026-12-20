// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

/** 进程/连接状态 */
export type TcPhase = 'stopped' | 'starting' | 'running' | 'crashed';

/** 上游状态机当前状态 */
export type TcStateName =
  | 'waiting'
  | 'host-scanning'
  | 'host-starting'
  | 'host-ok'
  | 'guest-connecting'
  | 'guest-starting'
  | 'guest-ok'
  | 'exception'
  | 'unknown';

export interface TcProfile {
  machineId: string;
  name: string;
  vendor: string;
  kind: 'HOST' | 'LOCAL' | 'GUEST';
}

export interface TcSnapshot {
  /** 进程/连接状态 */
  phase: TcPhase;
  /** 上游状态机当前状态 */
  state: TcStateName;
  /** 上游单调 index（丢弃未增长响应） */
  index: number;
  /** 房间码；无则空串 */
  room: string;
  /** 加入方直连地址；无则空串 */
  url: string;
  /** UNKNOWN/EASIEST/SIMPLE/MEDIUM/TOUGH；无则空串 */
  difficulty: string;
  /** 成员列表 */
  profiles: TcProfile[];
  /** 面向用户的错误文案；无则空串 */
  error: string;
  /** exception 类型；无则 -1 */
  exceptionType: number;
  /** 最近一次 /state 往返耗时（毫秒）；未知 0 */
  latencyMs: number;
}

export interface TcBinaryInfo {
  installed: boolean;
  /** 可执行文件绝对路径；未安装空串 */
  path: string;
  /** 版本号（从 /meta 或目录名推断）；未知空串 */
  version: string;
  /** custom | bundled | dev | downloaded | none */
  source: 'custom' | 'bundled' | 'dev' | 'downloaded' | 'none';
}

export interface TcInstallState {
  active: boolean;
  /** idle | download | extract | verify | done | error */
  stage: 'idle' | 'download' | 'extract' | 'verify' | 'done' | 'error';
  percent: number;
  transferred: number;
  total: number;
  message: string;
}

export interface TerracottaStatus {
  binary: TcBinaryInfo;
  phase: TcPhase;
  /** 当前端口；未知 0 */
  port: number;
  meta: { version: string; easytierVersion: string; targetTuple: string } | null;
  snapshot: TcSnapshot;
  install: TcInstallState;
  /** 加入房间时正在尝试的公共节点方案（1 起）；不在重试流程中为 null */
  joinAttempt: { current: number; total: number } | null;
  /**
   * 数据面（真实隧道）状态：guest-ok 只代表控制面握手成功，
   * 这里再对本地直连地址做一次 MC 握手，确认游戏流量真的能到达房主。
   */
  tunnel: TcTunnelStatus;
}

/** 数据面探测状态 */
export interface TcTunnelStatus {
  state: 'unknown' | 'checking' | 'ok' | 'failed';
  detail: string;
}
