/**
 * Koring Account 响应验签（Ed25519）。
 *
 * Account 服务端用私钥对每个响应签名；启动器内置公钥，按 kid 查表验证：
 *   - 响应头 X-Koring-Signature / X-Koring-Key-Id / X-Koring-Signed-At / X-Koring-Request-Id
 *   - 规范串见 koring-account/lib/api/signing.ts（两边必须逐字节一致）
 *   - 时间戳 ±300s；X-Koring-Request-Id 必须等于本次请求发出的值
 *
 * 公钥来自环境变量 KORING_API_SIGNING_PUBLIC_KEYS，格式：
 *   k1:<base64 SPKI>,k2:<base64 SPKI>
 * （公钥不是秘密，可以写进 .env；私钥只在 Account 服务端。）
 */
import * as crypto from 'crypto';
import { getEnv } from './env';
import { createLogger } from './logger';

const log = createLogger('core/api-signing');

export const API_SIGNING_CONTEXT = 'koring-api-v1';
export const API_SIGNING_MAX_SKEW_MS = 300_000;

const SIGNATURE_HEADER = 'x-koring-signature';
const KEY_ID_HEADER = 'x-koring-key-id';
const SIGNED_AT_HEADER = 'x-koring-signed-at';
const REQUEST_ID_HEADER = 'x-koring-request-id';

export type ApiSignatureFailureCode =
  | 'signature_not_configured'
  | 'signature_missing'
  | 'signature_unsupported_key'
  | 'signature_expired'
  | 'signature_mismatch';

export type ApiSignatureResult =
  | { ok: true; keyId: string }
  | { ok: false; code: ApiSignatureFailureCode; message: string };

function canonicalQueryString(searchParams: URLSearchParams): string {
  return Array.from(searchParams.entries())
    .map(([name, value]) => [encodeURIComponent(name), encodeURIComponent(value)] as const)
    .sort((a, b) => {
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
      if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
      return 0;
    })
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
}

export function buildApiResponseCanonicalString(input: {
  method: string;
  pathname: string;
  query: string;
  status: number;
  requestId: string;
  signedAt: number;
  bodyHash: string;
}): string {
  return [
    API_SIGNING_CONTEXT,
    input.method.toUpperCase(),
    input.pathname,
    input.query,
    String(input.status),
    input.requestId,
    String(input.signedAt),
    input.bodyHash,
  ].join('\n');
}

let cachedEnvText: string | null = null;
let cachedKeys: Map<string, crypto.KeyObject> | null = null;

function readPublicKeys(): Map<string, crypto.KeyObject> {
  const text = getEnv('KORING_API_SIGNING_PUBLIC_KEYS');
  if (cachedKeys && cachedEnvText === text) return cachedKeys;

  const keys = new Map<string, crypto.KeyObject>();
  for (const rawEntry of text.split(/[,\n]/)) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    const colon = entry.indexOf(':');
    const keyId = colon > 0 ? entry.slice(0, colon).trim() : 'k1';
    const encoded = (colon > 0 ? entry.slice(colon + 1) : entry).trim();
    if (!keyId || !encoded) continue;
    try {
      const publicKey = crypto.createPublicKey({
        key: Buffer.from(encoded, 'base64'),
        format: 'der',
        type: 'spki',
      });
      if (publicKey.asymmetricKeyType !== 'ed25519') {
        log.warn(`[api-signing] 公钥 ${keyId} 不是 Ed25519，已忽略`);
        continue;
      }
      keys.set(keyId, publicKey);
    } catch (e) {
      log.warn(`[api-signing] 公钥 ${keyId} 无法解析：${String(e)}`);
    }
  }

  cachedEnvText = text;
  cachedKeys = keys;
  return keys;
}

export function hasSigningPublicKeys(): boolean {
  return readPublicKeys().size > 0;
}

export function verifySignedApiResponse(input: {
  method: string;
  /** 最终响应 URL（含 pathname + query；来自 res.url） */
  url: string;
  status: number;
  getHeader: (name: string) => string | null;
  body: Buffer;
  /** 本次请求发出的 X-Koring-Request-Id */
  requestId: string;
  now?: number;
}): ApiSignatureResult {
  const keys = readPublicKeys();
  if (keys.size === 0) {
    return {
      ok: false,
      code: 'signature_not_configured',
      message: '未配置 KORING_API_SIGNING_PUBLIC_KEYS，无法校验 Account 响应的签名',
    };
  }

  const signature = (input.getHeader(SIGNATURE_HEADER) ?? '').trim();
  const keyId = (input.getHeader(KEY_ID_HEADER) ?? '').trim();
  const signedAtRaw = (input.getHeader(SIGNED_AT_HEADER) ?? '').trim();
  const requestId = (input.getHeader(REQUEST_ID_HEADER) ?? '').trim();

  if (!signature || !keyId || !signedAtRaw || !requestId) {
    return {
      ok: false,
      code: 'signature_missing',
      message: 'Account 响应缺少签名头（可能是旧服务或被代理改写）',
    };
  }

  const match = /^v1:([A-Za-z0-9_-]+)$/.exec(signature);
  if (!match) {
    return { ok: false, code: 'signature_missing', message: 'Account 响应签名格式不正确' };
  }

  const publicKey = keys.get(keyId);
  if (!publicKey) {
    return {
      ok: false,
      code: 'signature_unsupported_key',
      message: `Account 响应使用了未知签名密钥 ${keyId}，请更新启动器`,
    };
  }

  const signedAt = Number(signedAtRaw);
  const now = input.now ?? Date.now();
  if (!Number.isFinite(signedAt) || Math.abs(now - signedAt) > API_SIGNING_MAX_SKEW_MS) {
    return {
      ok: false,
      code: 'signature_expired',
      message: 'Account 响应签名时间戳无效或已过期，请检查系统时间后重试',
    };
  }

  if (requestId !== input.requestId) {
    return {
      ok: false,
      code: 'signature_mismatch',
      message: 'Account 响应与本次请求不匹配（签名校验失败）',
    };
  }

  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return { ok: false, code: 'signature_mismatch', message: 'Account 响应地址无法解析' };
  }

  const bodyHash = crypto.createHash('sha256').update(input.body).digest('hex');
  const canonical = buildApiResponseCanonicalString({
    method: input.method,
    pathname: url.pathname,
    query: canonicalQueryString(url.searchParams),
    status: input.status,
    requestId,
    signedAt,
    bodyHash,
  });

  let valid = false;
  try {
    valid = crypto.verify(
      null,
      Buffer.from(canonical, 'utf8'),
      publicKey,
      Buffer.from(match[1], 'base64url')
    );
  } catch {
    valid = false;
  }
  if (!valid) {
    return {
      ok: false,
      code: 'signature_mismatch',
      message: 'Account 响应签名校验失败（内容可能被篡改）',
    };
  }

  return { ok: true, keyId };
}
