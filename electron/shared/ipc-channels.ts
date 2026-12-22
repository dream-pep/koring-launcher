/**
 * preload 通用 invoke / on / send 的通道白名单（按 `命名空间:方法` 的命名空间放行）。
 *
 * 主进程新增一组 IPC 时，如果渲染端要走通用 invoke / on，需要把命名空间加到这里，
 * 否则 preload 会直接拒绝（具名方法如 electronAPI.minimize 不受影响）。
 */
export const MAIN_WINDOW_IPC_NAMESPACES: readonly string[] = [
  'auth',
  'background',
  'config',
  'crash',
  'deep-link',
  'dialog',
  'forced-update',
  'image',
  'install',
  'instance',
  'java',
  'koring-auth',
  'launch',
  'launcher-api',
  'log',
  'mods',
  'news',
  'runtime',
  'shell',
  'storage',
  'system',
  'task',
  'terracotta',
  'update',
  'window',
];

/** 崩溃窗口只需要读崩溃信息、重启和窗口控制 */
export const CRASH_WINDOW_IPC_NAMESPACES: readonly string[] = ['crash', 'window', 'shell'];

export function isAllowedIpcChannel(channel: unknown, namespaces: readonly string[]): channel is string {
  if (typeof channel !== 'string') return false;
  const match = /^([a-z][a-z-]*):[A-Za-z0-9:_-]+$/.exec(channel);
  return match !== null && namespaces.includes(match[1]);
}
