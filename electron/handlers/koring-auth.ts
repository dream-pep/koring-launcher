import {
  requestDeviceCode,
  pollForTokenOnce,
  saveKoringAuth,
  readKoringAuth,
  deleteKoringAuth,
  validateKoringAuth,
} from '../core/koring-auth';
import {
  KORING_DEVICE_REQUIRED_MESSAGE,
  isKoringDeviceServiceEnabled,
} from '../core/koring-device';
import { createLogger } from '../core/logger';
import { errorText, handleResult } from './ipc-result';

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

  handleResult('koring-auth:poll-token', async (deviceCode: string) => {
    requireKoringDevice();
    const user = await saveKoringAuth(await pollForTokenOnce(deviceCode));
    return { user };
  });

  /**
   * 只返回渲染端展示所需的资料（user / expires_at）。
   * access_token / refresh_token / id_token 仅保留在主进程内存与加密文件里。
   */
  handleResult('koring-auth:get-user', async () => {
    const stored = await readKoringAuth();
    return stored?.user?.sub ? { user: stored.user, expires_at: stored.expires_at } : null;
  }, (e) => {
    log.warn(`[koring-auth] 读取本地登录态失败：${errorText(e)}`);
    return String(e);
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
