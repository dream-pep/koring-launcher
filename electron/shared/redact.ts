/**
 * 日志隐私过滤（脱敏）。
 *
 * 主进程 `electron/core/logger.ts` 与渲染端 `src/lib/logger.ts` 共用：
 * 每条日志在写控制台 / 落盘 / 跨进程桥接之前，先过一遍这里。
 *
 * 两层过滤：
 * 1) 结构层：对象里键名像凭据的字段整段替换（access_token / X-API-Key / password…）；
 * 2) 文本层：识别藏在字符串里的凭据 —— Authorization 头、JWT、URL 查询参数、
 *    JSON 片段（"refresh_token":"…"）、本项目的 koring_ 设备密钥与 k1: 验签公钥。
 *
 * 为什么不用现成库：pino / fast-redact 只按「预先声明的路径」遮盖，覆盖不到
 * 字符串插值与异常信息里拼进去的凭据；按值形态匹配的 redactly / logscrub 等
 * 都是很小众的新包，放进处理鉴权的启动器里供应链风险大于收益。
 *
 * ⚠️ 本文件不依赖 electron / node 内置模块，渲染端可直接 import。
 */

/** 遮盖后的占位符（与历史日志格式保持一致，便于检索） */
export const CENSOR = '<已隐藏>';

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_-]/g, '');
}

/**
 * 去分隔符后包含这些片段的键名视为凭据字段。
 * 这样 access_token / accessToken / X-API-Key / api_key 都能命中，
 * 而不含 "key" 单词通配，避免把 keys / keyboard / keyCode 之类误判。
 */
const SENSITIVE_KEY_PARTS = [
  'token',
  'secret',
  'password',
  'passwd',
  'passphrase',
  'pwd',
  'apikey',
  'privatekey',
  'accesskey',
  'signingkey',
  'licensekey',
  'authorization',
  'cookie',
  'credential',
  'signature',
  'codeverifier',
  'devicecode',
  'usercode',
  'sessionid',
  'bearer',
];

/** 键名是否像凭据 */
export function isSensitiveKey(key: string): boolean {
  if (!key) return false;
  const normalized = normalizeKey(key);
  if (!normalized) return false;
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

/** `"access_token": "xxx"` —— JSON / 对象字面量形态 */
const JSON_PAIR_RE = /("([A-Za-z0-9_.-]{1,64})"\s*:\s*)"((?:[^"\\]|\\.){0,4096})"/g;
/** `access_token=xxx` / `?api_key=xxx` —— 查询参数与表单形态 */
const FORM_PAIR_RE = /(^|[?&;,\s])([A-Za-z0-9_.-]{1,64})=([^&\s"'#]{1,2048})/g;
/** URL 中的授权码 / 房间码（?code=…、&state=…）：只认查询参数位置，避免误伤错误码字段 */
const URL_CODE_RE = /([?&])(code|state)=([^&\s"'#]+)/gi;
/** Authorization: Bearer xxx / Basic xxx */
const AUTH_HEADER_RE = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9\-._~+/]{8,}=*/gi;
/** JWT（三段式，头段固定以 eyJ 开头） */
const JWT_RE = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g;
/** 本项目设备密钥：koring_ + 32 位 */
const KORING_KEY_RE = /\bkoring_[A-Za-z0-9]{12,}\b/g;
/** 响应验签公钥：k1:<base64 SPKI> */
const SIGNING_KEY_RE = /\bk1:[A-Za-z0-9+/=]{16,}/g;
/** 裸写的常见第三方密钥（没有键名可依，只能按前缀形态识别） */
const VENDOR_KEY_RE =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{16,})/g;

/** 对一段文本做凭据遮盖（幂等：已是占位符的内容不会被二次处理） */
export function redactText(text: string): string {
  if (!text) return text;
  let out = text;
  out = out.replace(JSON_PAIR_RE, (match, prefix: string, key: string, value: string) =>
    value && isSensitiveKey(key) ? `${prefix}"${CENSOR}"` : match,
  );
  out = out.replace(FORM_PAIR_RE, (match, lead: string, key: string, value: string) =>
    value && isSensitiveKey(key) ? `${lead}${key}=${CENSOR}` : match,
  );
  out = out.replace(URL_CODE_RE, (_match, lead: string, key: string) => `${lead}${key}=${CENSOR}`);
  out = out.replace(AUTH_HEADER_RE, (_match, scheme: string) => `${scheme} ${CENSOR}`);
  out = out.replace(JWT_RE, CENSOR);
  out = out.replace(KORING_KEY_RE, `koring_${CENSOR}`);
  out = out.replace(SIGNING_KEY_RE, `k1:${CENSOR}`);
  out = out.replace(VENDOR_KEY_RE, CENSOR);
  return out;
}

/** 递归深度上限：超过后只留占位符，同时天然阻断循环引用 */
const MAX_DEPTH = 6;
/** 数组元素上限：超过只记长度，不再逐个展开 */
const MAX_ARRAY_ITEMS = 30;

/**
 * 对任意日志参数做脱敏拷贝。
 * 返回的是安全副本，调用方原始对象不会被修改；字符串在遮盖之后才交给调用方截断，
 * 避免「先截断把密钥切成两半、导致匹配不到」。
 */
export function redactForLog(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;

  switch (typeof value) {
    case 'string':
      return redactText(value);
    case 'number':
    case 'boolean':
      return value;
    case 'bigint':
      return `${String(value)}n`;
    case 'function':
      return '[Function]';
    case 'symbol':
      return String(value);
    default:
      break;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      stack: value.stack ? redactText(value.stack) : undefined,
    };
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof URL) return redactText(value.toString());
  if (value instanceof ArrayBuffer) return `[Binary ${value.byteLength}B]`;
  if (ArrayBuffer.isView(value)) return `[Binary ${value.byteLength}B]`;

  if (depth >= MAX_DEPTH) return '[层级省略]';

  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY_ITEMS) return `[Array(${value.length})]`;
    return value.map((item) => redactForLog(item, depth + 1));
  }
  if (value instanceof Map) {
    return redactForLog(Object.fromEntries(value), depth + 1);
  }
  if (value instanceof Set) {
    return redactForLog([...value], depth + 1);
  }

  try {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      // 凭据字段整段遮盖（含空字符串以外的任何值），不再递归，避免误留片段
      out[key] =
        isSensitiveKey(key) && item !== null && item !== undefined && item !== ''
          ? CENSOR
          : redactForLog(item, depth + 1);
    }
    return out;
  } catch {
    return '[无法读取对象]';
  }
}
