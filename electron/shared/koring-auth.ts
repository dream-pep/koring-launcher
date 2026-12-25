// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export interface DeviceAuthResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  /** 建议的轮询间隔（秒），服务端可不给 */
  interval?: number;
}

export interface KoringUser {
  sub: string;
  name: string;
  username: string;
  email: string;
  picture: string;
}

/** 登录有效性校验结果 */
export interface KoringAuthValidation {
  /** ok=登录仍有效（顺带刷新了令牌）；expired=需要重新登录；error=网络等临时问题，不能判定为过期 */
  status: 'ok' | 'expired' | 'error';
  message?: string;
  user?: KoringUser;
}
