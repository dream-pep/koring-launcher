import electron from 'electron';

const { ipcMain } = electron;

/** 默认错误文本：Error 取 message，其他值转字符串 */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * 注册一个返回 `{ success, data, error }` 的 IPC handler（渲染端 ipcInvoke 据此解包或抛错）。
 * fn 正常返回即 success，抛错即 failure；fn 收到的是去掉 event 之后的参数。
 * formatError 默认取 message；传 `String` 则得到 "Error: xxx"，与各 handler 原有的错误文本逐字一致。
 */
export function handleResult<T>(
  channel: string,
  // 参数类型与 ipcMain.handle 的 listener 一致（any），各 handler 自行标注
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fn: (...args: any[]) => T | Promise<T>,
  formatError: (e: unknown) => string = errorText,
): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
    try {
      return { success: true, data: await fn(...args), error: null };
    } catch (e) {
      return { success: false, data: null, error: formatError(e) };
    }
  });
}
