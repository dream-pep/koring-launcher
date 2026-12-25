/**
 * Koring Account 启动器 API 客户端（主进程）。
 *
 * 为什么必须在主进程发起：打包后渲染进程的 origin 是 file://，而 Account 服务
 * 默认不返回任何 Access-Control-* 头（见 docs/LAUNCHER-API.MD §1.7），渲染端
 * fetch 必然被 CORS 拦截；同时 API KEY 也不应下发到渲染层。
 *
 * 覆盖接口（scope device_service，认证头 X-API-Key）：
 *   - GET  /api/v1/device/status?uuid=…      查询设备状态（黑名单 / 绑定 / 通知）
 *   - POST /api/v1/device/report             上报本机信息（upsert，顺带完成登记）
 *   - GET  /api/v1/device/notifications?uuid= 设备维度通知
 *   - GET  /api/v1/launcher/version?version= 版本策略（禁激活 / 强制升级 / 版本通知）
 *
 * 服务地址与密钥来自环境变量 / .env（KORING_API_BASE / KORING_API_KEY，见 core/env.ts），
 * 不写死在代码里。
 *
 * 注意限流：设备四接口 + 版本两接口**共用** 120 次/分钟的桶（按 IP），
 * 因此启动检查做了进程内缓存，且不做任何高频轮询。
 */
import electron from 'electron';
import { randomUUID } from 'node:crypto';
import { createLogger } from './logger';
import { getEnv, getEnvBase } from './env';
import { verifySignedApiResponse } from './api-signing';
import { getDeviceType, getOsInfo, getSmbiosUuid, type SmbiosUuidSource } from './device-id';
import { readKoringAuth, refreshAccessToken, saveKoringAuth } from './koring-auth';
import { KORING_DEVICE_REQUIRED_MESSAGE, isKoringDeviceServiceEnabled } from './koring-device';
import { getConfig } from '../config';
import { compareVersionTags } from '../updater';
import type {
  DeviceBlacklist, DeviceBoundUser, DeviceCheckOptions, DeviceHeartbeatEvent, DeviceStatusData,
  LauncherNotification, StartupBlockKind, VersionPolicyResult,
} from '../shared/launcher-api';
export type {
  DeviceBlacklist, DeviceBoundUser, DeviceCheckOptions, DeviceHeartbeatEvent, DeviceStatusData,
  LauncherNotification, NotificationActionRef, NotificationCategory, NotificationMediaRef,
  StartupBlockKind, VersionPolicyResult,
} from '../shared/launcher-api';

const { app } = electron;

const log = createLogger('core/launcher-api');

const REQUEST_TIMEOUT_MS = 10000;
/** 启动检查结果缓存时长：吸收 Ctrl+R 刷新/重复挂载导致的重复请求 */
const STARTUP_CACHE_MS = 30_000;

/**
 * 是否执行阻断（enforced）：
 * - 打包产物：始终阻断；
 * - 开发（未打包）：默认只查询不拦，避免后端异常把开发环境锁死；
 *   需要验证黑名单/禁激活 UI 时用环境变量 KORING_ENFORCE=1 强制启用。
 */
function isEnforced(): boolean {
  return app.isPackaged || process.env.KORING_ENFORCE === '1';
}

/**
 * API 配置（全部来自环境变量 / .env，不写死在代码里）：
 *   KORING_API_BASE  服务地址，如 https://account.koring.space
 *   KORING_API_KEY   后台创建的 device_service KEY（koring_ + 32 位）
 */
function apiConfig(): { base: string; key: string } {
  const base = getEnvBase('KORING_API_BASE');
  const key = getEnv('KORING_API_KEY');
  if (!base || !key) {
    throw new LauncherApiError(
      'api_not_configured',
      '未配置 KORING_API_BASE / KORING_API_KEY，请检查 .env 文件后重试',
    );
  }
  return { base, key };
}

/** 当前生效的服务地址（未配置返回空串；仅用于日志/展示） */
export function apiBase(): string {
  return getEnvBase('KORING_API_BASE');
}

// ==================== 数据结构 ====================

/** deviceCheck() 归一化结果（UI 直接消费） */
export interface DeviceCheckResult {
  uuid: string;
  /** smbios=原始 SMBIOS UUID；fingerprint=哈希指纹兜底 */
  uuid_source: SmbiosUuidSource;
  /** 本次是否执行了设备上报（未登记时会上报一次；report-only 模式总是上报） */
  reported: boolean;
  /**
   * 本次是否查询了 /device/status（即是否做了黑名单校验）。
   * false 时：KoringDevice 服务未开启或 OOBE 选择尚未完成，只上报、不拉黑。
   */
  status_checked: boolean;
  recorded: boolean;
  blacklisted: boolean;
  blacklist: DeviceBlacklist | null;
  bound_user: DeviceBoundUser | null;
  notifications: LauncherNotification[];
  /** 服务端下发的开发者模式开关（设置页「开发者选项」入口据此显示） */
  developer_mode: boolean;
  /** 是否执行阻断（false=开发模式：服务不可用时允许跳过，见 UI） */
  enforced: boolean;
}

/** 启动检查（设备 + 版本，两者独立成败） */
export interface StartupCheckResult {
  device: { ok: boolean; data: DeviceCheckResult | null; error: string | null };
  policy: { ok: boolean; data: VersionPolicyResult | null; error: string | null };
  /** 是否允许进入主界面（无阻断项） */
  allowed: boolean;
  block: StartupBlockKind | null;
  /** 当前是否启用 KoringDevice 服务（关闭时 device 为 report-only） */
  deviceServiceEnabled: boolean;
  /** 是否真正执行阻断（见 isEnforced） */
  enforced: boolean;
}

export interface DeviceReportPayload {
  uuid: string;
  os?: string;
  os_version?: string;
  timezone?: string;
  country?: string;
  language?: string;
  app_version?: string;
  /** 设备类型（迁移 0028）：windows / macos / linux / none */
  device_type?: 'windows' | 'macos' | 'linux' | 'none';
}

// ==================== 错误 ====================

export class LauncherApiError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details: unknown;

  constructor(code: string, message: string, httpStatus = 0, details?: unknown) {
    super(message);
    this.name = 'LauncherApiError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

function toErrorText(e: unknown): string {
  if (e instanceof LauncherApiError) return e.message;
  if (e instanceof Error) return e.message || String(e);
  return String(e);
}

// ==================== 请求 ====================

interface RequestOptions {
  method?: 'GET' | 'POST';
  query?: Record<string, string | undefined>;
  body?: unknown;
  /** Koring Account access_token；需要用户身份的接口（如房间上报）才传 */
  bearer?: string;
}

/**
 * 统一信封解析：成功取 data，失败抛 LauncherApiError（code/message 直出给玩家）。
 */
async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { base, key } = apiConfig();
  const url = new URL(`${base}${path}`);
  for (const [param, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(param, value);
    }
  }

  const method = options.method ?? 'GET';
  const started = Date.now();
  const requestId = randomUUID();
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method,
      headers: {
        'X-API-Key': key,
        Accept: 'application/json',
        // 服务端把它绑定进响应签名并回写；用于防止响应被跨请求重放。
        'X-Koring-Request-Id': requestId,
        ...(options.bearer ? { Authorization: `Bearer ${options.bearer}` } : {}),
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    const reason = e instanceof Error && e.name === 'TimeoutError' ? '请求超时' : '网络不可达';
    log.warn(`[launcher-api] ${method} ${path} 失败：${reason} ${String(e)}`);
    throw new LauncherApiError('network_error', `无法连接校验服务（${reason}），请检查网络后重试`);
  }

  let rawBytes: Buffer;
  try {
    rawBytes = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    log.warn(`[launcher-api] ${method} ${path} 读取响应失败：${String(e)}`);
    throw new LauncherApiError('invalid_response', `校验服务响应读取失败（HTTP ${res.status}）`, res.status);
  }

  // 先验签，再解析 / 使用数据：签名不通过的响应一律按失败处理（包括错误信封）。
  const verdict = verifySignedApiResponse({
    method,
    url: res.url || url.toString(),
    status: res.status,
    getHeader: (name) => res.headers.get(name),
    body: rawBytes,
    requestId,
  });
  if (!verdict.ok) {
    log.warn(`[launcher-api] ${method} ${path} 响应验签失败：${verdict.code} ${verdict.message}`);
    throw new LauncherApiError(verdict.code, verdict.message, res.status);
  }

  const raw = rawBytes.toString('utf8');
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    log.warn(`[launcher-api] ${method} ${path} 响应无法解析（HTTP ${res.status}）`);
    throw new LauncherApiError(
      'invalid_response',
      `校验服务返回了无法解析的内容（HTTP ${res.status}）`,
      res.status,
    );
  }

  const envelope = json as
    | { ok?: boolean; data?: unknown; error?: { code?: string; message?: string; details?: unknown } }
    | null;
  log.info(
    `[launcher-api] ${method} ${path} → ${res.status} ok=${String(envelope?.ok)} (${Date.now() - started}ms)`,
  );

  if (envelope && envelope.ok === true) {
    return envelope.data as T;
  }

  const err = envelope?.error;
  const failCode = err?.code || 'internal_error';
  if (envelope?.ok !== true) {
    // 失败时把服务端返回的错误体记下来（含 5xx 的原始响应片段），便于排查
    log.warn(
      `[launcher-api] ${method} ${path} 失败：code=${failCode} status=${res.status} ` +
        `message=${err?.message ?? '-'} body=${raw.slice(0, 400).replace(/\s+/g, ' ') || '-'}`,
    );
  }
  let message = err?.message || `请求失败（HTTP ${res.status}）`;
  const details = err?.details as { retry_after_seconds?: number } | undefined;
  if (err?.code === 'rate_limited' && details?.retry_after_seconds) {
    message = `${message}（请 ${details.retry_after_seconds} 秒后重试）`;
  }
  throw new LauncherApiError(failCode, message, res.status, err?.details);
}

// ==================== 设备接口 ====================

/** 查询设备状态（未登记返回 recorded:false，仍是 200） */
export async function deviceStatus(uuid: string): Promise<DeviceStatusData> {
  if (!isKoringDeviceServiceEnabled()) {
    throw new LauncherApiError('device_service_disabled', KORING_DEVICE_REQUIRED_MESSAGE);
  }
  const status = await request<DeviceStatusData>('/api/v1/device/status', { query: { uuid } });
  rememberDeviceStatus(status);
  return status;
}

/** 采集上报字段（os / 时区 / 语言 / 国家 / 版本） */
export async function collectDeviceReportPayload(uuid: string): Promise<DeviceReportPayload> {
  const osInfo = await getOsInfo();
  const payload: DeviceReportPayload = {
    uuid,
    os: osInfo.name || undefined,
    os_version: osInfo.version || undefined,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
    language: app.getLocale() || undefined,
    app_version: app.getVersion() || undefined,
    device_type: getDeviceType(),
  };

  // country 必须是 ISO-3166 alpha-2，不合法就不上报该字段（服务端会 400）
  let country = '';
  try {
    country = app.getLocaleCountryCode() || '';
  } catch {
    country = '';
  }
  if (!/^[A-Za-z]{2}$/.test(country)) {
    const matched = /[-_]([A-Za-z]{2})$/.exec(app.getLocale() || '');
    country = matched?.[1] ?? '';
  }
  if (/^[A-Za-z]{2}$/.test(country)) {
    payload.country = country.toUpperCase();
  }

  return payload;
}

/** 上报本机信息（upsert，顺带完成登记）；响应体就是最新设备状态 */
export async function deviceReport(
  uuid: string,
  options: { bearer?: string } = {},
): Promise<DeviceStatusData> {
  const payload = await collectDeviceReportPayload(uuid);
  log.info(`[launcher-api] 上报设备 uuid=${uuid} source=${(await getSmbiosUuid()).source} os=${payload.os ?? '-'}`);
  const status = await request<DeviceStatusData>('/api/v1/device/report', {
    method: 'POST',
    body: payload,
    bearer: options.bearer,
  });
  rememberDeviceStatus(status);
  return status;
}

// ==================== 设备绑定账号 ====================

/** 设备绑定结果（仅用于日志，不向 UI 暴露、不做任何提示） */
export interface DeviceBindResult {
  /** skipped=未登录；bound=已绑定当前账号；conflict=已被其他账号绑定；failed=请求失败 */
  status: 'skipped' | 'bound' | 'conflict' | 'failed';
  /** 冲突/失败时的服务端错误码或原因（仅日志用） */
  detail?: string;
}

/** access_token 剩余不足 1 分钟就先刷新，避免绑定请求带着过期令牌 */
const BIND_TOKEN_SKEW_MS = 60 * 1000;

/**
 * 把本机绑定到当前登录的 Koring Account。
 *
 * 复用 `POST /device/report` 并带上用户 access_token，由服务端按登录用户完成绑定
 * （不新增接口）。调用时机：main.ts 每次启动一次、koring-auth 登录完成后一次。
 *
 * 失败策略：**全程静默**。设备已被其他账号绑定属于正常状态（多人共用一台机器），
 * 只记 info；网络/服务异常记 warn。不弹窗、不阻断启动与登录。
 */
export async function bindDeviceToAccount(): Promise<DeviceBindResult> {
  const auth = readKoringAuth();
  if (!auth?.user?.sub) return { status: 'skipped' };

  const { uuid } = await getSmbiosUuid();
  if (!uuid) {
    log.warn('[launcher-api] 设备绑定跳过：无法识别本机设备');
    return { status: 'failed', detail: 'device_uuid_unavailable' };
  }

  let token = auth.access_token;
  if (!token || auth.expires_at - Date.now() < BIND_TOKEN_SKEW_MS) {
    try {
      const fresh = await refreshAccessToken(auth.refresh_token);
      saveKoringAuth(fresh);
      token = fresh.access_token;
    } catch (e) {
      log.warn(`[launcher-api] 设备绑定跳过：刷新登录令牌失败（${toErrorText(e)}）`);
      return { status: 'failed', detail: 'token_refresh_failed' };
    }
  }

  try {
    const status = await deviceReport(uuid, { bearer: token });
    const bound = status.bound_user ?? null;
    // 服务端未返回绑定人时按成功处理；返回了绑定人但不是当前账号 → 判定为被其他账号占用
    if (bound?.uuid && bound.uuid !== auth.user.sub && bound.uuid !== uuid) {
      log.info('[launcher-api] 设备已绑定其他 Koring 账号，忽略本次绑定（不提示用户）');
      return { status: 'conflict', detail: 'bound_to_other_user' };
    }
    log.info(`[launcher-api] 设备已绑定当前 Koring 账号 uuid=${uuid}`);
    return { status: 'bound' };
  } catch (e) {
    // 兼容三种冲突表现：HTTP 409、error.code 含 bound/conflict 等、以及其它客户端拒绝
    const code = e instanceof LauncherApiError ? e.code : '';
    const httpStatus = e instanceof LauncherApiError ? e.httpStatus : undefined;
    if (httpStatus === 409 || /bound|conflict|already|occupied|taken/i.test(code)) {
      log.info(
        `[launcher-api] 设备已被其他账号绑定（code=${code || '-'} status=${httpStatus ?? '-'}），忽略（不提示用户）`,
      );
      return { status: 'conflict', detail: code || `http_${httpStatus}` };
    }
    log.warn(`[launcher-api] 设备绑定失败（忽略）：${toErrorText(e)}`);
    return { status: 'failed', detail: toErrorText(e) };
  }
}

/** 设备维度通知（启动检查 / 设备校验时查询；与 status/report 响应内的通知合并去重） */
export async function deviceNotifications(uuid: string): Promise<LauncherNotification[]> {
  const data = await request<{ notifications?: LauncherNotification[] }>('/api/v1/device/notifications', {
    query: { uuid },
  });
  return data?.notifications ?? [];
}

function normalizeDevice(
  status: DeviceStatusData,
  uuid: string,
  uuidSource: SmbiosUuidSource,
  reported: boolean,
  statusChecked: boolean,
  notifications: LauncherNotification[],
): DeviceCheckResult {
  return {
    uuid,
    uuid_source: uuidSource,
    reported,
    status_checked: statusChecked,
    recorded: status.recorded === true,
    // 未校验状态时强制视为「未拉黑」：服务端即使返回 blacklisted:true，
    // 也不能让 UI 跳设备异常页（关闭服务后不再做黑名单判定）。
    blacklisted: statusChecked && status.blacklisted === true,
    blacklist: statusChecked ? (status.blacklist ?? null) : null,
    bound_user: status.bound_user ?? null,
    notifications,
    developer_mode: status.developer_mode === true,
    enforced: isEnforced(),
  };
}

/** 按 id 去重合并通知（status/report 响应与 /device/notifications 可能重复） */
function mergeNotifications(...lists: LauncherNotification[][]): LauncherNotification[] {
  const seen = new Set<string>();
  const merged: LauncherNotification[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * 设备校验（OOBE / UPVP 的「设备状态查询」步骤）：
 *
 * - verifyStatus=true（服务开启）：/device/status → 未登记再 /device/report → 判定黑名单；
 * - verifyStatus=false（服务关闭 / OOBE 选择尚未完成）：**跳过 status**，直接 /device/report
 *   完成登记/上报，并强制 blacklisted=false（不再做黑名单判定）。
 *
 * 两种模式都会额外请求一次 /device/notifications（失败忽略），再与响应内的通知去重合并，
 * 保证关闭服务后通知/公告仍然可达。
 */
export async function deviceCheck(options: DeviceCheckOptions = {}): Promise<DeviceCheckResult> {
  const { uuid, source } = await getSmbiosUuid();
  if (!uuid) {
    throw new LauncherApiError(
      'device_uuid_unavailable',
      '无法识别本机设备（SMBIOS UUID 与设备指纹均不可用），请联系支持',
    );
  }

  const enabled = isKoringDeviceServiceEnabled();
  // 显式 true 也不能在服务关闭时发 status；默认值跟随开关。
  const verifyStatus = (options.verifyStatus ?? enabled) && enabled;

  // 通知接口无论是否校验状态都请求；失败不影响主流程。
  const notificationsPromise = deviceNotifications(uuid).catch((e) => {
    log.warn(`[launcher-api] 设备通知查询失败（忽略）：${toErrorText(e)}`);
    return [] as LauncherNotification[];
  });

  if (!verifyStatus) {
    log.info('[launcher-api] KoringDevice 状态校验已关闭，仅上报设备信息（含设备通知）');
    const status = await deviceReport(uuid);
    const extra = await notificationsPromise;
    return normalizeDevice(
      status,
      uuid,
      source,
      true,
      false,
      mergeNotifications(status.notifications ?? [], extra),
    );
  }

  let status = await deviceStatus(uuid);
  let reported = false;
  if (status.recorded !== true) {
    log.info('[launcher-api] 设备未登记，执行一次上报');
    status = await deviceReport(uuid);
    reported = true;
  }
  const extra = await notificationsPromise;
  return normalizeDevice(
    status,
    uuid,
    source,
    reported,
    true,
    mergeNotifications(status.notifications ?? [], extra),
  );
}

// ==================== 设备心跳（周期上报） ====================

/**
 * 设备心跳间隔：进程存活期间每 2 分钟 POST /device/report 一次。
 *
 * 目的：保持 last_seen_at / report_count 新鲜，让服务端能知道这台机器「活着」，
 * 并可在设备侧下发黑名单、开发者模式等变更（心跳响应就是最新设备状态）。
 * 限流桶（设备四接口 + 版本两接口共用 120/分/IP）下 0.5 次/分钟，完全安全。
 *
 * 失败策略：只记日志（同一错误只记一次，避免断网时刷屏），不弹窗、不影响任何功能。
 */
export const DEVICE_HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000;

/** 最近一次拿到的设备状态（启动检查 / OOBE 校验 / 心跳都会刷新，供调试页展示） */
let latestDeviceStatus: { at: number; status: DeviceStatusData } | null = null;

function rememberDeviceStatus(status: DeviceStatusData): void {
  latestDeviceStatus = { at: Date.now(), status };
}

/** 调试用：最近一次设备状态（心跳或校验） */
export function getLatestDeviceStatus(): { at: number; status: DeviceStatusData } | null {
  return latestDeviceStatus;
}

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let heartbeatCount = 0;
let lastHeartbeatError = '';

/** 把心跳结果广播给所有渲染窗口（窗口销毁瞬间发送失败直接忽略） */
function broadcastHeartbeat(status: DeviceStatusData): void {
  const payload: DeviceHeartbeatEvent = { at: Date.now(), status };
  for (const w of electron.BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    try {
      w.webContents.send('launcher-api:device-updated', payload);
    } catch {
      // 窗口正在销毁，忽略
    }
  }
}

async function heartbeatOnce(): Promise<void> {
  const { uuid } = await getSmbiosUuid();
  if (!uuid) return;
  try {
    const status = await deviceReport(uuid);
    heartbeatCount += 1;
    lastHeartbeatError = '';
    broadcastHeartbeat(status);
  } catch (e) {
    const text = toErrorText(e);
    if (text !== lastHeartbeatError) {
      lastHeartbeatError = text;
      log.warn(
        `[launcher-api] 心跳上报失败（每 ${DEVICE_HEARTBEAT_INTERVAL_MS / 60000} 分钟重试）：${text}`,
      );
    }
  }
}

/**
 * 启动设备心跳（进程级单例）。定时器 unref，不阻止进程退出；
 * 由 main.ts 在 app ready 后调用，退出时 stopDeviceHeartbeat()。
 */
export function startDeviceHeartbeat(): void {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    void heartbeatOnce();
  }, DEVICE_HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref?.();
  log.info(
    `[launcher-api] 设备心跳已启动（每 ${DEVICE_HEARTBEAT_INTERVAL_MS / 60000} 分钟 POST /device/report）`,
  );
}

export function stopDeviceHeartbeat(): void {
  if (!heartbeatTimer) return;
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
}

/** 心跳运行信息（调试页展示） */
export interface HeartbeatInfo {
  interval_ms: number;
  /** 心跳成功上报累计次数 */
  count: number;
  /** 最近一次成功上报的时间与设备状态 */
  last: DeviceHeartbeatEvent | null;
  running: boolean;
}

export function heartbeatInfo(): HeartbeatInfo {
  return {
    interval_ms: DEVICE_HEARTBEAT_INTERVAL_MS,
    count: heartbeatCount,
    last: latestDeviceStatus ? { at: latestDeviceStatus.at, status: latestDeviceStatus.status } : null,
    running: heartbeatTimer !== null,
  };
}

// ==================== 版本策略 ====================

/** 版本策略查询 + 升级判定 */
export async function versionPolicy(version?: string): Promise<VersionPolicyResult> {
  const current = version?.trim() || app.getVersion();
  const data = await request<Omit<VersionPolicyResult, 'needs_upgrade' | 'upgrade_target' | 'enforced'>>(
    '/api/v1/launcher/version',
    { query: { version: current } },
  );

  const minUpgrade = data.min_upgrade_version ?? null;
  // 复用 updater 的项目版本序（base 数值优先 → 构建号），与更新模块的判定保持一致
  const belowMin = minUpgrade ? compareVersionTags(current, minUpgrade) < 0 : false;
  const needsUpgrade = data.force_upgrade === true || belowMin;
  const upgradeTarget =
    data.resolved_upgrade_target ?? data.upgrade_target_version ?? minUpgrade ?? data.latest_stable ?? null;

  return {
    known: data.known === true,
    version: data.version || current,
    channel: data.channel ?? null,
    is_legacy: data.is_legacy === true,
    activation_blocked: data.activation_blocked === true,
    block_reason: data.block_reason ?? null,
    force_upgrade: data.force_upgrade === true,
    min_upgrade_version: minUpgrade,
    upgrade_target_version: data.upgrade_target_version ?? null,
    resolved_upgrade_target: data.resolved_upgrade_target ?? null,
    latest_stable: data.latest_stable ?? null,
    latest_beta: data.latest_beta ?? null,
    notifications: data.notifications ?? [],
    needs_upgrade: needsUpgrade,
    upgrade_target: needsUpgrade ? upgradeTarget : null,
    enforced: isEnforced(),
  };
}

// ==================== 更新接口（Account 优先） ====================

export interface LauncherUpdateAsset {
  name: string;
  size: number;
  download_url: string | null;
}

export interface LauncherUpdateInfo {
  checked_at: string;
  current_version: string;
  channel: 'stable' | 'beta';
  update_available: boolean;
  release: {
    version: string;
    tag: string;
    name?: string | null;
    channel?: string | null;
    prerelease?: boolean;
    published_at?: string | null;
    html_url?: string | null;
    notes?: string | null;
    assets: LauncherUpdateAsset[];
  } | null;
  download: {
    source: 'default' | 'accelerator';
    mirror: { id: string; name: string } | null;
    feed_url: string;
    assets: Array<{ name: string; size: number; download_url: string }>;
  } | null;
}

/**
 * GET /api/v1/launcher/update —— 通过 Account 查更新（优先来源）。
 * 带上本机 UUID（设备定向）与已登录的 Koring access_token（用户定向）；
 * 该接口默认返回 GitHub release 原生地址，命中加速规则时返回加速后的 feed / 资产地址。
 */
export async function fetchLauncherUpdateInfo(params: {
  version?: string;
  channel?: 'stable' | 'beta';
  preferredVersion?: string | null;
} = {}): Promise<LauncherUpdateInfo> {
  const current = params.version?.trim() || app.getVersion();
  const { uuid } = await getSmbiosUuid();
  let bearer: string | undefined;
  try {
    bearer = readKoringAuth()?.access_token?.trim() || undefined;
  } catch {
    bearer = undefined;
  }

  return request<LauncherUpdateInfo>('/api/v1/launcher/update', {
    query: {
      version: current,
      channel: params.channel ?? 'stable',
      uuid: uuid || undefined,
      preferred_version: params.preferredVersion?.trim() || undefined,
    },
    bearer,
  });
}

// ==================== 启动检查 ====================

let startupCache: {
  at: number;
  verifyStatus: boolean;
  promise: Promise<StartupCheckResult>;
} | null = null;

/** 读取当前 OOBE 状态（配置异常时按已完成处理，避免锁死） */
function isOobePending(): boolean {
  try {
    return getConfig().oobe === true;
  } catch {
    return false;
  }
}

/**
 * 启动检查：并行做设备上报/校验与版本策略查询，两者**互不拖累**。
 *
 * verifyStatus 决定是否请求 /device/status：
 * - 默认 = 服务开启 && OOBE 已完成；
 * - OOBE 选择尚未完成、或服务关闭时只 report + notifications，不做黑名单判定；
 * - OOBE 结束页可显式传 true/false（用户已完成选择）。
 *
 * 结果缓存 30s（缓存键含 verifyStatus），吸收页面刷新/组件重挂导致的重复请求。
 */
export function startupCheck(force = false, verifyStatusOverride?: boolean): Promise<StartupCheckResult> {
  const deviceServiceEnabled = isKoringDeviceServiceEnabled();
  const verifyStatus = verifyStatusOverride ?? (deviceServiceEnabled && !isOobePending());
  if (
    !force &&
    startupCache &&
    startupCache.verifyStatus === verifyStatus &&
    Date.now() - startupCache.at < STARTUP_CACHE_MS
  ) {
    return startupCache.promise;
  }
  const promise = runStartupCheck(verifyStatus, deviceServiceEnabled);
  startupCache = { at: Date.now(), verifyStatus, promise };
  return promise;
}

async function runStartupCheck(
  verifyStatus: boolean,
  deviceServiceEnabled: boolean,
): Promise<StartupCheckResult> {
  const [deviceSettled, policySettled] = await Promise.allSettled([
    deviceCheck({ verifyStatus }),
    versionPolicy(),
  ]);

  const device =
    deviceSettled.status === 'fulfilled'
      ? { ok: true, data: deviceSettled.value, error: null }
      : { ok: false, data: null, error: toErrorText(deviceSettled.reason) };

  const policy =
    policySettled.status === 'fulfilled'
      ? { ok: true, data: policySettled.value, error: null }
      : { ok: false, data: null, error: toErrorText(policySettled.reason) };

  let block: StartupBlockKind | null = null;
  // 未校验状态（服务关闭 / OOBE 未完成）时不做黑名单阻断
  if (device.ok && device.data?.status_checked && device.data.blacklisted) {
    block = 'device_blacklisted';
  } else if (policy.ok && policy.data?.activation_blocked) {
    block = 'activation_blocked';
  } else if (policy.ok && policy.data?.needs_upgrade) {
    block = 'force_upgrade';
  }

  const result: StartupCheckResult = {
    device,
    policy,
    allowed: block === null,
    block,
    deviceServiceEnabled,
    enforced: isEnforced(),
  };
  log.info(
    `[launcher-api] 启动检查：设备=${
      device.ok
        ? device.data?.status_checked
          ? device.data.blacklisted
            ? '黑名单'
            : '正常'
          : '仅上报（未校验状态）'
        : `失败(${device.error})`
    } ` +
      `版本=${policy.ok ? (policy.data?.activation_blocked ? '禁激活' : policy.data?.needs_upgrade ? '需升级' : '正常') : `失败(${policy.error})`} ` +
      `block=${block ?? 'none'} deviceService=${deviceServiceEnabled ? 'on' : 'off'} enforced=${result.enforced}`,
  );
  return result;
}

/** 调试用：清空启动检查缓存 */
export function resetStartupCache(): void {
  startupCache = null;
}

// ==================== 游戏房间（P2P 联机） ====================

/** 网页邀请落地页（只承载 /room，其余路径 308 回 account.koring.space） */
export const ROOM_INVITE_BASE = 'https://link.koring.space/room';

export interface RoomReportData {
  id: string;
  code: string;
  state: 'open' | 'closed' | 'expired';
  /** ISO 8601 */
  opened_at: string;
  /** opened_at + 48h */
  expires_at: string;
  closed_at: string | null;
}

/**
 * 分享用的网页邀请链接：好友点开 → 网页引导唤起 `koring://room-join?code=…`。
 * 房间码里的 `/` 按文档保持原样（其余字符仍然编码）。
 */
export function roomInviteLink(code: string): string {
  const value = code.trim();
  if (!value) return '';
  const full = value.startsWith('U/') ? value : `U/${value}`;
  return `${ROOM_INVITE_BASE}?code=${encodeURIComponent(full).replace(/%2F/g, '/')}`;
}

/** 取本机已登录的 Koring Account access_token（未登录返回空串） */
function koringAccessToken(): string {
  try {
    return readKoringAuth()?.access_token?.trim() ?? '';
  } catch {
    return '';
  }
}

/**
 * 带 Access Token 调用房间接口：401 时用 refresh_token 续一次再重试。
 * 未登录直接抛 auth_required（调用方只需 warn，不影响联机功能）。
 */
async function withKoringToken<T>(call: (token: string) => Promise<T>): Promise<T> {
  // 联机（Koring Link）依赖 KoringDevice 服务；关闭后即使有 token 也不允许上报房间。
  if (!isKoringDeviceServiceEnabled()) {
    throw new LauncherApiError('device_service_disabled', KORING_DEVICE_REQUIRED_MESSAGE);
  }
  let token = koringAccessToken();
  if (!token) throw new LauncherApiError('auth_required', '需要登录 Koring Account 才能上报房间');
  try {
    return await call(token);
  } catch (e) {
    if (!(e instanceof LauncherApiError) || e.httpStatus !== 401) throw e;
    const refreshToken = readKoringAuth()?.refresh_token?.trim() ?? '';
    if (!refreshToken) throw e;
    const refreshed = await refreshAccessToken(refreshToken);
    saveKoringAuth(refreshed);
    token = refreshed.access_token;
    return call(token);
  }
}

/**
 * 当前账号的通知箱（通知 v2 的 account 类别）。
 * 未登录 / 服务关闭返回空数组；其它错误由调用方忽略或提示。
 */
export async function accountNotifications(limit = 50): Promise<LauncherNotification[]> {
  if (!isKoringDeviceServiceEnabled()) return [];
  if (!koringAccessToken()) return [];

  try {
    const data = await withKoringToken((token) =>
      request<{ items?: LauncherNotification[] }>('/api/v1/account/notifications', {
        query: { limit: String(limit) },
        bearer: token,
      }),
    );
    return data?.items ?? [];
  } catch (e) {
    if (e instanceof LauncherApiError && e.code === 'auth_required') return [];
    throw e;
  }
}

/**
 * 上报房间打开。幂等：同一个房间码重复上报等价于「重开这一局」
 * （清空 closed_at、opened_at 拨到当下），因此启动器重试是安全的。
 */
export function reportRoomOpen(code: string): Promise<RoomReportData> {
  return withKoringToken((token) =>
    request<RoomReportData>('/api/v1/room/open', { method: 'POST', body: { code }, bearer: token }),
  );
}

/**
 * 上报房间关闭。幂等：已经关闭 / 已失效也会返回成功，
 * 因此退出流程调用它不需要额外判断（404 room_not_found 由调用方忽略）。
 */
export function reportRoomClose(code: string): Promise<RoomReportData> {
  return withKoringToken((token) =>
    request<RoomReportData>('/api/v1/room/close', { method: 'POST', body: { code }, bearer: token }),
  );
}
