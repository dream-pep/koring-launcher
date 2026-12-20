// 设备唯一标识（组合指纹 + 回退 MachineGuid）
//
// 用途：为“设备识别码”提供尽量唯一且稳定的标识（授权/激活/统计）。
// 来源优先级（均为硬件级，重装系统不变）：
//   1. board  — 主板 UUID（Win32_ComputerSystemProduct.UUID）
//   2. disk   — 硬盘序列号（Win32_DiskDrive 首个物理盘）
//   3. bios   — BIOS 序列号（Win32_BIOS；存在大量 OEM 默认值，故置后）
//   4. machine— 注册表 MachineGuid（系统安装级，作为最终回退）
// 取第一个有效值 → SHA-256 → 前 32 位十六进制 → UUID 样式分段展示。
//
// macOS 特殊处理：
//   macOS 隐私策略收紧后，读取硬件级标识（IOPlatformUUID / 序列号）需要
//   额外 entitlement 或会被拒绝。因此 macOS 端采用 OpenUDID 方案——由应用
//   自身生成 UUID 并持久化到 userData，不触碰硬件级隐私数据，同时保证
//   同一台机器上的设备标识稳定（重装应用只要 userData 不被清理就不变）。
import electron from 'electron';
import { execFile } from 'child_process';
import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { writeFileAtomicSync } from './fs-atomic';

const { app } = electron;

const execFileAsync = promisify(execFile);

export type DeviceIdSource = 'board' | 'disk' | 'bios' | 'machine' | 'openudid' | 'none';

export interface DeviceIdentity {
  deviceId: string | null;
  source: DeviceIdSource;
}

/** OEM/虚拟机常见的占位序列号，视为无效 */
const INVALID_VALUES = [
  'to be filled',
  'o.e.m',
  'default string',
  'system serial number',
  'not specified',
  'not available',
  'none',
  'n/a',
  'unknown',
  'unspecified',
  'innotek',
  'bochs',
  'vmware',
];

function isValid(value?: string | null): value is string {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  if (/^0+$/.test(v)) return false; // 全 0
  if (/^0{8}-0{4}-0{4}-0{4}-0{12}$/i.test(v)) return false; // 00000000-... 全空 UUID
  const low = v.toLowerCase();
  return !INVALID_VALUES.some((bad) => low.includes(bad));
}

interface ProbeResult {
  board: string;
  disk: string;
  bios: string;
  machine: string;
  /** 操作系统名称（Win32_OperatingSystem.Caption） */
  osName: string;
  /** 操作系统版本（Win32_OperatingSystem.Version） */
  osVersion: string;
  /** 操作系统版本全文（[Environment]::OSVersion.VersionString，「关于」页展示用） */
  osVersionString: string;
}

const PROBE_KEYS: (keyof ProbeResult)[] = ['board', 'disk', 'bios', 'machine', 'osName', 'osVersion', 'osVersionString'];

const EMPTY_PROBE: ProbeResult = {
  board: '', disk: '', bios: '', machine: '', osName: '', osVersion: '', osVersionString: '',
};

function toProbeResult(value: Record<string, unknown>): ProbeResult {
  const result = { ...EMPTY_PROBE };
  for (const key of PROBE_KEYS) result[key] = String(value[key] ?? '');
  return result;
}

/**
 * macOS OpenUDID：应用自生成 UUID 并持久化到 userData，后续启动复用。
 *
 * 为什么不用硬件序列号（IOPlatformUUID / 序列号）：
 * macOS 隐私策略收紧后，读取硬件级标识需要额外 entitlement 或会被拒绝。
 * OpenUDID 方案不触碰硬件级隐私数据，同时保证同一台机器上的设备标识
 * 稳定（重装应用只要 userData 不被清理就不变）。
 *
 * 存储位置：<userData>/koring-openudid（纯文本，一行 UUID）。
 */
function getMacOpenUdid(): string {
  const file = path.join(app.getPath('userData'), 'koring-openudid');
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  try {
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf-8').trim();
      if (UUID_RE.test(raw)) return raw;
    }
  } catch {
    // 读取失败 → 重新生成
  }
  const uuid = randomUUID();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, uuid, 'utf-8');
  } catch {
    // 写入失败也无妨：本次进程内仍使用该 uuid，下次启动会重新生成并落盘
  }
  return uuid;
}

async function swVers(flag: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('sw_vers', [flag], { encoding: 'utf-8', timeout: 5000 });
    return stdout.trim();
  } catch {
    return ''; // 忽略，用 Node os 模块兜底
  }
}

/**
 * 读取候选标识 + 系统信息（Windows 一条 PowerShell 完成，逐项容错；全程异步，不阻塞主进程）。
 * board 即 SMBIOS UUID（Win32_ComputerSystemProduct.UUID），同时供
 * getSmbiosUuid()（Account API 设备上报用）与 getDeviceId()（哈希指纹）使用；
 * bios / osName / osVersionString 同时供 system:info（「关于」页）使用。
 *
 * macOS：因隐私限制禁止读取硬件标识，board 字段填入 OpenUDID（应用自生成
 * 并持久化的 UUID），作为设备追踪标识使用。
 *
 * 注意：必须用 execFile 直接传参。exec 走 cmd.exe，脚本里的 `|`（管道）
 * 会被 cmd 当成自己的管道符解析，导致 Get-CimInstance 从未真正执行
 * （历史 bug：getDeviceId() 一直返回 source='none'）。
 */
async function probeSources(): Promise<ProbeResult> {
  if (process.platform === 'darwin') {
    // macOS：OpenUDID 代替硬件级标识；os 信息用 sw_vers 获取
    const board = getMacOpenUdid();
    const [name, ver] = await Promise.all([swVers('-productName'), swVers('-productVersion')]);
    return { ...EMPTY_PROBE, board, osName: name || 'macOS', osVersion: ver || os.release() };
  }

  if (process.platform !== 'win32') return { ...EMPTY_PROBE };
  const ps = [
    // Windows PowerShell 5.1 默认按控制台代码页（简中为 GBK）写 stdout，
    // Node 按 UTF-8 解码会把中文系统名变成乱码 → 强制 UTF-8 输出
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;',
    "$ErrorActionPreference='SilentlyContinue';",
    '$b=(Get-CimInstance Win32_ComputerSystemProduct).UUID;',
    '$d=(Get-CimInstance Win32_DiskDrive|Select-Object -First 1).SerialNumber;',
    '$i=(Get-CimInstance Win32_BIOS).SerialNumber;',
    "$g=(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography').MachineGuid;",
    '$o=Get-CimInstance Win32_OperatingSystem;',
    '$v=[System.Environment]::OSVersion.VersionString;',
    '[pscustomobject]@{board=[string]$b;disk=[string]$d;bios=[string]$i;machine=[string]$g;osName=[string]$o.Caption;osVersion=[string]$o.Version;osVersionString=[string]$v}|ConvertTo-Json -Compress',
  ].join(' ');
  try {
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', ps], {
      encoding: 'utf-8',
      timeout: 8000,
      windowsHide: true,
    });
    return toProbeResult(JSON.parse(stdout.trim() || '{}') as Record<string, unknown>);
  } catch {
    return { ...EMPTY_PROBE };
  }
}

// ==================== 探测缓存（跨启动持久化） ====================
//
// Windows 上一次 PowerShell + 5 次 WMI 查询需要 1~3 秒（最长 8 秒）。为了不拖慢启动（仅 Windows）：
// - 上次成功探测的结果落盘到 <userData>/koring-device-probe.json；
// - 之后启动直接用缓存值作为「本次会话」的设备标识（立即可用），同时后台重新探测；
// - 后台探测结果与缓存不同 → 只更新缓存（下次启动生效），本次会话内的 uuid 保持不变，
//   避免设备上报/心跳中途换 uuid。

const PROBE_CACHE_FILE = 'koring-device-probe.json';
const PROBE_CACHE_VERSION = 1;

function probeCachePath(): string {
  return path.join(app.getPath('userData'), PROBE_CACHE_FILE);
}

function hasProbeData(r: ProbeResult): boolean {
  return PROBE_KEYS.some((key) => r[key].trim() !== '');
}

/** 上次落盘的缓存原文（用于比较，内容相同就不重复写盘） */
let probeCacheText = '';

function readProbeCache(): ProbeResult | null {
  try {
    const file = probeCachePath();
    if (!fs.existsSync(file)) return null;
    const text = fs.readFileSync(file, 'utf-8');
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed?.v !== PROBE_CACHE_VERSION || parsed.platform !== process.platform) return null;
    probeCacheText = text;
    const result = toProbeResult(parsed);
    // 只有拿到过主标识（SMBIOS UUID / OpenUDID）的缓存才可直接使用，否则照常现场探测
    return result.board.trim() ? result : null;
  } catch {
    return null;
  }
}

function writeProbeCache(r: ProbeResult): void {
  const text = JSON.stringify({ v: PROBE_CACHE_VERSION, platform: process.platform, ...r });
  if (text === probeCacheText) return;
  try {
    writeFileAtomicSync(probeCachePath(), text);
    probeCacheText = text;
  } catch {
    // 写缓存失败不影响本次使用，下次启动会重新探测
  }
}

/** 本次会话使用的探测结果（有缓存时即缓存值；会话内不变） */
let sessionProbe: Promise<ProbeResult> | null = null;
/** 本次启动的现场探测（有缓存时在后台进行） */
let freshProbe: Promise<ProbeResult> | null = null;
/** 现场探测成功后的结果（同步可读） */
let freshResult: ProbeResult | null = null;

/** 启动探测（只做一次）：有缓存立即用缓存，同时后台现场探测并刷新缓存 */
function startProbe(): { session: Promise<ProbeResult>; fresh: Promise<ProbeResult> } {
  if (!sessionProbe || !freshProbe) {
    const fresh = probeSources().then((r) => {
      if (hasProbeData(r)) {
        freshResult = r;
        if (process.platform === 'win32') writeProbeCache(r);
      }
      return r;
    });
    // 只有 Windows 探测慢（PowerShell + WMI）才走跨启动缓存；macOS 的 sw_vers 很快，
    // 且 OpenUDID 本身已持久化，直接现场探测即可
    const cached = process.platform === 'win32' ? readProbeCache() : null;
    freshProbe = fresh;
    sessionProbe = cached ? Promise.resolve(cached) : fresh;
  }
  return { session: sessionProbe, fresh: freshProbe };
}

/** 32 位十六进制 → UUID 样式（8-4-4-4-12，小写） */
function toUuidLike(hex32: string): string {
  const h = hex32.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function compute(seed: string): string {
  const hex = createHash('sha256').update(`koring-device:${seed}`, 'utf-8').digest('hex');
  return toUuidLike(hex.slice(0, 32));
}

let identityPromise: Promise<DeviceIdentity> | null = null;

function computeIdentity({ board, disk, bios, machine }: ProbeResult): DeviceIdentity {
  let seed: string | undefined;
  let source: DeviceIdSource = 'none';
  // macOS：board 字段是 OpenUDID（应用自生成并持久化），不作为硬件级主板 UUID
  if (process.platform === 'darwin' && isValid(board)) {
    seed = board;
    source = 'openudid';
  } else if (isValid(board)) {
    seed = board;
    source = 'board';
  } else if (isValid(disk)) {
    seed = disk;
    source = 'disk';
  } else if (isValid(bios)) {
    seed = bios;
    source = 'bios';
  } else if (isValid(machine)) {
    seed = machine;
    source = 'machine';
  }

  return seed ? { deviceId: compute(seed), source } : { deviceId: null, source: 'none' };
}

/** 获取设备唯一标识（进程内缓存，会话内不变） */
export function getDeviceId(): Promise<DeviceIdentity> {
  if (!identityPromise) identityPromise = startProbe().session.then(computeIdentity);
  return identityPromise;
}

export type SmbiosUuidSource = 'smbios' | 'fingerprint' | 'openudid' | 'none';

export interface SmbiosUuidResult {
  /** Account API 设备上报用的 uuid（1..128 字符） */
  uuid: string;
  source: SmbiosUuidSource;
}

/**
 * 设备追踪 UUID（Account API /api/v1/device/report 的 uuid 字段）。
 *
 * - Windows：返回**原始** SMBIOS UUID（Win32_ComputerSystemProduct.UUID）。
 *   服务端不做严格 UUID 校验（真机上可能是全 F 或异常串），只要求 trim 后
 *   1..128 字符，故这里不做合法性过滤，仅去除首尾空白并截断超长值。
 * - macOS：因隐私限制禁止读取硬件标识，返回 OpenUDID（应用自生成并持久化
 *   的 UUID），source 标记为 'openudid'。
 *
 * 兜底：UUID 不可用时回退哈希指纹（保证上报流程仍可完成）。
 */
export async function getSmbiosUuid(): Promise<SmbiosUuidResult> {
  const raw = (await startProbe().session).board.trim();
  if (raw) {
    const source: SmbiosUuidSource = process.platform === 'darwin' ? 'openudid' : 'smbios';
    return { uuid: raw.slice(0, 128), source };
  }
  const fallback = (await getDeviceId()).deviceId;
  if (fallback) {
    return { uuid: fallback.slice(0, 128), source: 'fingerprint' };
  }
  return { uuid: '', source: 'none' };
}

/** 上报给 Account 的设备类型（固定枚举）。未知平台回落 none。 */
export function getDeviceType(): 'windows' | 'macos' | 'linux' | 'none' {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'macos';
  if (process.platform === 'linux') return 'linux';
  return 'none';
}

/**
 * 操作系统名称与版本（设备上报用；非 Windows/macOS 平台回退 Node os 模块）。
 * 系统信息不参与设备标识：后台现场探测完成后即用最新值（系统升级后不必等下次启动）。
 */
export async function getOsInfo(): Promise<{ name: string; version: string }> {
  const session = await startProbe().session;
  const { osName, osVersion } = freshResult ?? session;
  if (osName || osVersion) {
    return { name: osName.slice(0, 64), version: osVersion.slice(0, 64) };
  }
  const type =
    process.platform === 'win32'
      ? 'Windows'
      : process.platform === 'darwin'
        ? 'macOS'
        : process.platform === 'linux'
          ? 'Linux'
          : process.platform;
  return { name: type.slice(0, 64), version: os.release().slice(0, 64) };
}

/**
 * 「关于」页展示用的系统信息（BIOS 序列号 / 系统名 / 版本全文）。
 * 等待本次启动的现场探测（与旧版每次打开都现场查询一致，不展示上次启动的缓存值）；
 * 现场探测失败时退回会话值。
 */
export async function getSystemProbeInfo(): Promise<{ bios: string; osName: string; osVersionString: string }> {
  const { session, fresh } = startProbe();
  const live = await fresh;
  const r = hasProbeData(live) ? live : await session;
  return { bios: r.bios.trim(), osName: r.osName.trim(), osVersionString: r.osVersionString.trim() };
}

/** 调试用：清空缓存（下次调用重新探测） */
export function resetDeviceIdCache(): void {
  identityPromise = null;
  sessionProbe = null;
  freshProbe = null;
  freshResult = null;
}
