import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import electron from 'electron';
import { createLogger } from './logger';
import { getEnvBase } from './env';
import { verifySignedApiResponse } from './api-signing';
import { readSecureJson, writeSecureJson } from './secure-store';
import { redactForLog } from '../shared/redact';
import type { DeviceAuthResponse, KoringAuthValidation, KoringUser } from '../shared/koring-auth';
export type { DeviceAuthResponse, KoringAuthValidation, KoringUser } from '../shared/koring-auth';

const { app } = electron;

const log = createLogger('core/koring-auth');

const CLIENT_ID = '547qe8ky1pr69f08b71kj';
const SCOPE = 'openid offline_access profile';

/**
 * OIDC 设备码端点基址（来自环境变量，不写死在代码里）：
 *   KORING_API_BASE   服务地址，如 https://account.koring.space
 *   KORING_OIDC_BASE  可选：直接指定 OIDC 基址；默认 `${KORING_API_BASE}/api/v1/oidc`
 *
 * ⚠️ 实测（2026-09-26）：新 API 域名上 **不带版本号** 的 `/oidc/*` 会 308 重定向到
 * https://account.koring.space/oidc/*（Node 侧 https.request 不跟随重定向，会直接失败），
 * 可用路径是带版本号的别名 `/api/v1/oidc/*`（与文档 §0 的说明一致）。
 * 需要指回旧服务（只有不带版本号的路径）时用 KORING_OIDC_BASE 覆盖。
 */
function oidcBase(): string {
  const override = getEnvBase('KORING_OIDC_BASE');
  if (override) return override;
  const base = getEnvBase('KORING_API_BASE');
  if (!base) {
    throw new Error('未配置 KORING_API_BASE（Koring Account 服务地址），请检查 .env 文件');
  }
  return `${base}/api/v1/oidc`;
}

export interface TokenResponse {
  access_token: string;
  id_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

/** 响应体日志：JSON 脱敏后输出；非 JSON 只记长度（可能是网关错误页等） */
function responseForLog(raw: string): string {
  try {
    return JSON.stringify(redactForLog(JSON.parse(raw)));
  } catch {
    return `<非 JSON，${raw.length} 字节>`;
  }
}

/** OIDC 请求超时：服务无响应时不让登录轮询 / 会话校验一直挂着 */
const OIDC_TIMEOUT_MS = 15_000;

function postForm(url: string, data: Record<string, string>): Promise<any> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams(data);
    const body = params.toString().replace(/\+/g, '%20');
    const urlObj = new URL(url);
    const requestId = randomUUID();
    log.info(`[koring-auth] POST ${url}`);
    log.info(`[koring-auth] body: ${JSON.stringify(redactForLog(data))}`);
    const req = https.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port || 443,
        path: urlObj.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          'X-Koring-Request-Id': requestId,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const rawBytes = Buffer.concat(chunks);
          // 与 launcher-api.request() 相同的验签：OIDC 三个端点同样由 Account 签名。
          const verdict = verifySignedApiResponse({
            method: 'POST',
            url: `${urlObj.origin}${urlObj.pathname}${urlObj.search}`,
            status: res.statusCode ?? 0,
            getHeader: (name) => {
              const value = res.headers[name.toLowerCase()];
              return Array.isArray(value) ? value.join(', ') : (value ?? null);
            },
            body: rawBytes,
            requestId,
          });
          if (!verdict.ok) {
            log.warn(`[koring-auth] ${url} 响应验签失败：${verdict.code} ${verdict.message}`);
            reject(new Error(verdict.message));
            return;
          }

          const raw = rawBytes.toString('utf8');
          log.info(`[koring-auth] response (${res.statusCode}): ${responseForLog(raw)}`);
          try {
            const parsed = JSON.parse(raw);
            // 兼容两种响应形状：新 Account 服务的 OIDC 端点在成功时用统一信封
            // （{ok:true,data:{…}}，见 docs/LAUNCHER-API.MD §5.2/§5.3），
            // 旧服务与失败响应是裸 JSON（{device_code…} / {error…}）。
            // 这里统一拆包，调用方逻辑无需区分。
            if (parsed && typeof parsed === 'object' && parsed.ok === true && parsed.data && typeof parsed.data === 'object') {
              resolve(parsed.data);
              return;
            }
            resolve(parsed);
          } catch {
            reject(new Error(`Invalid response: ${raw}`));
          }
        });
      }
    );
    req.setTimeout(OIDC_TIMEOUT_MS, () => {
      req.destroy(new Error(`连接 Koring Account 超时（${OIDC_TIMEOUT_MS / 1000} 秒无响应）`));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function parseJwt(token: string): Record<string, unknown> {
  try {
    const payload = token.split('.')[1];
    const decoded = Buffer.from(payload, 'base64url').toString('utf-8');
    return JSON.parse(decoded);
  } catch {
    return {};
  }
}

export async function requestDeviceCode(): Promise<DeviceAuthResponse> {
  const res = await postForm(`${oidcBase()}/device/auth`, {
    client_id: CLIENT_ID,
    scope: SCOPE,
  });
  if (res.error) throw new Error(res.error_description || res.error);
  return res as DeviceAuthResponse;
}

export async function pollForTokenOnce(
  device_code: string
): Promise<TokenResponse> {
  const res = await postForm(`${oidcBase()}/token`, {
    client_id: CLIENT_ID,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    device_code,
  });

  if (res.access_token) {
    return res as TokenResponse;
  }

  if (res.error === 'expired_token' || res.error === 'access_denied') {
    throw new Error(res.error);
  }

  // authorization_pending or slow_down — throw so caller can retry
  throw new Error(res.error || 'authorization_pending');
}

export async function refreshAccessToken(refresh_token: string): Promise<TokenResponse> {
  const res = await postForm(`${oidcBase()}/token`, {
    client_id: CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token,
  });
  if (res.error) throw new Error(res.error_description || res.error);
  return res as TokenResponse;
}

let refreshInFlight: { token: string; promise: Promise<TokenResponse> } | null = null;
let lastRefresh: { token: string; at: number; result: TokenResponse } | null = null;
/** 同一个旧 refresh_token 在这段时间内再来续期，直接复用刚拿到的结果 */
const REFRESH_REUSE_MS = 60_000;

/**
 * 用 refresh_token 续期并写回本地（同一时间只发一次）。
 * refresh_token 是一次性的：并发两次续期时后一次会被上游判为 invalid_grant，
 * 进而被当成「登录已过期」把用户踢下线，所以这里合并并发请求，
 * 并让稍后拿着同一个旧令牌来的调用直接复用结果。
 */
export function refreshAndSaveKoringAuth(refresh_token: string): Promise<TokenResponse> {
  if (lastRefresh && lastRefresh.token === refresh_token && Date.now() - lastRefresh.at < REFRESH_REUSE_MS) {
    return Promise.resolve(lastRefresh.result);
  }
  if (refreshInFlight && refreshInFlight.token === refresh_token) return refreshInFlight.promise;

  const promise = refreshAccessToken(refresh_token)
    .then(async (result) => {
      await saveKoringAuth(result);
      lastRefresh = { token: refresh_token, at: Date.now(), result };
      return result;
    })
    .finally(() => {
      if (refreshInFlight?.promise === promise) refreshInFlight = null;
    });
  refreshInFlight = { token: refresh_token, promise };
  return promise;
}

export function decodeIdToken(id_token: string): KoringUser {
  const payload = parseJwt(id_token);
  return {
    sub: (payload.sub as string) || '',
    name: (payload.name as string) || '',
    username: (payload.username as string) || (payload.name as string) || '',
    email: (payload.email as string) || '',
    picture: (payload.picture as string) || '',
  };
}

export interface StoredKoringAuth {
  user: KoringUser;
  access_token: string;
  refresh_token: string;
  id_token: string;
  expires_at: number;
}

/**
 * Koring Account 独立存储路径（与游戏账户 koring-accounts.json 彻底分离）：
 * - 打包后 → userData/koring-account.json
 * - 开发模式 → 项目根目录/koring-account.json（core/ 编译产物在 electron-dist/core，需回退两级）
 */
export function koringAccountPath(): string {
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'koring-account.json');
  }
  return path.join(__dirname, '..', '..', 'koring-account.json');
}

export async function saveKoringAuth(tokenRes: TokenResponse): Promise<KoringUser> {
  const user = decodeIdToken(tokenRes.id_token);
  const auth: StoredKoringAuth = {
    user,
    access_token: tokenRes.access_token,
    refresh_token: tokenRes.refresh_token,
    id_token: tokenRes.id_token,
    expires_at: Date.now() + tokenRes.expires_in * 1000,
  };
  // 独立加密文件：不再写旧版 koring-auth.json，也不写 Koring.yml 的 koringUser
  await writeSecureJson(koringAccountPath(), auth);
  return user;
}

/** 落盘/读出的用户信息统一补齐空字段 */
function normalizeUser(user: KoringUser): KoringUser {
  return {
    sub: user.sub,
    name: user.name ?? '',
    username: user.username ?? '',
    email: user.email ?? '',
    picture: user.picture ?? '',
  };
}

/**
 * 迁移专用：把旧版 koring-auth.json / Koring.yml koringUser / 伪微软账户中恢复出的
 * Koring 会话写入新的加密文件。
 */
export async function saveRecoveredKoringAuth(auth: {
  user: KoringUser;
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_at?: number;
}): Promise<void> {
  if (!auth.user?.sub) return;
  const stored: StoredKoringAuth = {
    user: normalizeUser(auth.user),
    access_token: auth.access_token ?? '',
    refresh_token: auth.refresh_token ?? '',
    id_token: auth.id_token ?? '',
    expires_at: auth.expires_at ?? 0,
  };
  await writeSecureJson(koringAccountPath(), stored);
}

export async function readKoringAuth(): Promise<StoredKoringAuth | null> {
  const auth = await readSecureJson<StoredKoringAuth>(koringAccountPath());
  if (!auth?.user?.sub || !auth.refresh_token) return null;
  return {
    user: normalizeUser(auth.user),
    access_token: auth.access_token ?? '',
    refresh_token: auth.refresh_token,
    id_token: auth.id_token ?? '',
    expires_at: auth.expires_at ?? 0,
  };
}

export function deleteKoringAuth(): void {
  try {
    fs.rmSync(koringAccountPath(), { force: true });
  } catch (e) {
    log.warn(`[koring-auth] 删除本地登录态失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * 校验 Koring Account 登录是否仍然有效。
 *
 * 判定方式：本地有 refresh_token 就向 OIDC 换一次新的 access_token。
 * - 换成功 → 会话有效（同时把新令牌写回，等于顺手续期）；
 * - 上游明确拒绝（invalid_grant / invalid_request 等）→ 登录已过期；
 * - 网络不可达等其它错误 → error（不能因为断网就把用户踢下线）。
 */
export async function validateKoringAuth(): Promise<KoringAuthValidation> {
  const stored = await readKoringAuth();
  if (!stored?.refresh_token) {
    return { status: 'expired', message: '尚未登录 Koring Account' };
  }
  try {
    const tokenRes = await refreshAndSaveKoringAuth(stored.refresh_token);
    return { status: 'ok', user: decodeIdToken(tokenRes.id_token) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // OAuth 语义错误才算「登录过期」；其余按临时错误处理
    if (/invalid_grant|invalid_request|unauthorized|invalid_token|expired/i.test(message)) {
      return { status: 'expired', message };
    }
    return { status: 'error', message };
  }
}
