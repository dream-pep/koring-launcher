import electron from 'electron';
const { ipcMain } = electron;
import {
  requestDeviceCode,
  pollForTokenOnce,
  refreshAccessToken,
  saveKoringAuth,
  readKoringAuth,
  deleteKoringAuth,
  validateKoringAuth,
} from '../core/koring-auth';
import {
  KORING_DEVICE_REQUIRED_MESSAGE,
  isKoringDeviceServiceEnabled,
} from '../core/koring-device';
import { bindDeviceToAccount } from '../core/launcher-api';
import { createLogger } from '../core/logger';
import { handleResult } from './ipc-result';

const log = createLogger('koring-auth');

/** 登录 Koring Account 依赖 KoringDevice 服务；关闭时统一拒绝并返回可读提示 */
function requireKoringDevice(): void {
  if (!isKoringDeviceServiceEnabled()) {
    throw new Error(KORING_DEVICE_REQUIRED_MESSAGE);
  }
}

export function registerKoringAuthHandlers() {
  handleResult('koring-auth:request-device-code', async () => {
    requireKoringDevice();
    return await requestDeviceCode();
  });

  ipcMain.handle('koring-auth:poll-token', async (_event, deviceCode: string) => {
    try {
      requireKoringDevice();
      const result = await pollForTokenOnce(deviceCode);
      const user = saveKoringAuth(result);
      // 登录完成即提交一次设备绑定：已被其他账号绑定 / 网络失败都静默，不影响登录结果
      void bindDeviceToAccount().catch((e) =>
        log.warn(`[koring-auth] 设备绑定异常：${String(e)}`),
      );
      return { success: true, data: { user }, error: null };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return { success: false, data: null, error: msg };
    }
  });

  handleResult('koring-auth:refresh', async () => {
    const stored = readKoringAuth();
    if (!stored?.refresh_token) throw new Error('No refresh token');
    const result = await refreshAccessToken(stored.refresh_token);
    const user = saveKoringAuth(result);
    return { user };
  }, String);

  /**
   * 只返回渲染端展示所需的资料（user / expires_at）。
   * access_token / refresh_token / id_token 仅保留在主进程内存与加密文件里。
   */
  ipcMain.handle('koring-auth:get-user', () => {
    try {
      const stored = readKoringAuth();
      if (!stored?.user?.sub) {
        return { success: true, data: null, error: null };
      }
      return {
        success: true,
        data: { user: stored.user, expires_at: stored.expires_at },
        error: null,
      };
    } catch (e: unknown) {
      log.warn(`[koring-auth] 读取本地登录态失败：${e instanceof Error ? e.message : String(e)}`);
      return { success: false, data: null, error: String(e) };
    }
  });

  /**
   * 校验登录是否仍然有效（创建房间前调用）。
   * 会用 refresh_token 换新令牌：成功即视为有效，并顺带把新令牌写回加密存储。
   */
  handleResult('koring-auth:validate', async () => {
    return await validateKoringAuth();
  });

  handleResult('koring-auth:logout', () => {
    deleteKoringAuth();
    return null;
  }, String);
}
