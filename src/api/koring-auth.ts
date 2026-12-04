import { ipcInvoke } from './ipc';

export interface DeviceAuthResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
}

export interface KoringUser {
  sub: string;
  name: string;
  username: string;
  email: string;
  picture: string;
}

/** 渲染端只拿到展示资料与过期时间；access/refresh/id token 永远留在主进程 */
export interface KoringAuthData {
  user: KoringUser;
  expires_at: number;
}

export async function requestDeviceCode(): Promise<DeviceAuthResponse> {
  return ipcInvoke<DeviceAuthResponse>('koring-auth:request-device-code');
}

export async function pollForToken(
  device_code: string
): Promise<{ user: KoringUser }> {
  return ipcInvoke<{ user: KoringUser }>('koring-auth:poll-token', device_code);
}

export async function refreshKoringToken(): Promise<{ user: KoringUser }> {
  return ipcInvoke<{ user: KoringUser }>('koring-auth:refresh');
}

export async function getKoringUser(): Promise<KoringAuthData | null> {
  return ipcInvoke<KoringAuthData | null>('koring-auth:get-user');
}

export async function logoutKoring(): Promise<void> {
  return ipcInvoke<void>('koring-auth:logout');
}

export interface KoringAuthValidation {
  /** ok=登录仍有效（已顺带刷新令牌）；expired=需要重新登录；error=网络等临时问题 */
  status: 'ok' | 'expired' | 'error';
  message?: string;
  user?: KoringUser;
}

/** 校验登录是否仍然有效（创建房间前调用） */
export async function validateKoringAuth(): Promise<KoringAuthValidation> {
  return ipcInvoke<KoringAuthValidation>('koring-auth:validate');
}
