import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import electron from 'electron';
import { createLogger } from './logger';
import { getEnv, getEnvBase } from './env';
import { verifySignedApiResponse } from './api-signing';
import { readSecureJson, writeSecureJson } from './secure-store';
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

/** 日志脱敏：令牌、设备码/用户码等敏感字段一律不写日志 */
const SECRET_LOG_KEYS = new Set([
  'access_token', 'id_token', 'refresh_token', 'device_code', 'user_code', 'code',
  'code_verifier', 'client_secret', 'password', 'verification_uri_complete',
]);

function redactForLog(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactForLog);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_LOG_KEYS.has(key) ? '<已隐藏>' : redactForLog(v);
  }
  return out;
}

/** 响应体日志：JSON 脱敏后输出；非 JSON 只记长度（可能是网关错误页等） */
function responseForLog(raw: string): string {
  try {
    return JSON.stringify(redactForLog(JSON.parse(raw)));
  } catch {
    return `<非 JSON，${raw.length} 字节>`;
  }
}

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

export function saveKoringAuth(tokenRes: TokenResponse): KoringUser {
  const user = decodeIdToken(tokenRes.id_token);
  const auth: StoredKoringAuth = {
    user,
    access_token: tokenRes.access_token,
    refresh_token: tokenRes.refresh_token,
    id_token: tokenRes.id_token,
    expires_at: Date.now() + tokenRes.expires_in * 1000,
  };
  // 独立加密文件：不再写旧版 koring-auth.json，也不写 Koring.yml 的 koringUser
  writeSecureJson(koringAccountPath(), auth);
  return user;
}

/**
 * 迁移专用：把旧版 koring-auth.json / Koring.yml koringUser / 伪微软账户中恢复出的
 * Koring 会话写入新的加密文件。
 */
export function saveRecoveredKoringAuth(auth: {
  user: KoringUser;
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_at?: number;
}): void {
  if (!auth.user?.sub) return;
  const stored: StoredKoringAuth = {
    user: {
      sub: auth.user.sub,
      name: auth.user.name ?? '',
      username: auth.user.username ?? '',
      email: auth.user.email ?? '',
      picture: auth.user.picture ?? '',
    },
    access_token: auth.access_token ?? '',
    refresh_token: auth.refresh_token ?? '',
    id_token: auth.id_token ?? '',
    expires_at: auth.expires_at ?? 0,
  };
  writeSecureJson(koringAccountPath(), stored);
}

export function readKoringAuth(): StoredKoringAuth | null {
  const auth = readSecureJson<StoredKoringAuth>(koringAccountPath());
  if (!auth?.user?.sub || !auth.refresh_token) return null;
  return {
    user: {
      sub: auth.user.sub,
      name: auth.user.name ?? '',
      username: auth.user.username ?? '',
      email: auth.user.email ?? '',
      picture: auth.user.picture ?? '',
    },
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
  const stored = readKoringAuth();
  if (!stored?.refresh_token) {
    return { status: 'expired', message: '尚未登录 Koring Account' };
  }
  try {
    const tokenRes = await refreshAccessToken(stored.refresh_token);
    const user = saveKoringAuth(tokenRes);
    return { status: 'ok', user };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // OAuth 语义错误才算「登录过期」；其余按临时错误处理
    if (/invalid_grant|invalid_request|unauthorized|invalid_token|expired/i.test(message)) {
      return { status: 'expired', message };
    }
    return { status: 'error', message };
  }
}
