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

// ==================== 探测（进程内只做一次） ====================
//
// 探测全程异步，不阻塞主进程；结果只保存在内存里，不落盘：
// 硬件序列号不写入任何文件，设备标识也只认本次启动现场探测到的值，
// 避免改动本地文件就能伪造设备身份、绕过黑名单。

/** 本次启动的探测结果（会话内不变） */
let probePromise: Promise<ProbeResult> | null = null;

/** 是否拿到了任何一种设备标识 */
function hasIdentity({ board, disk, bios, machine }: ProbeResult): boolean {
  return Boolean(board.trim() || disk.trim() || bios.trim() || machine.trim());
}

function startProbe(): Promise<ProbeResult> {
  if (!probePromise) {
    const pending = probeSources();
    probePromise = pending;
    // 一个标识都没拿到（PowerShell 超时/报错等）不缓存：下次调用重新探测，
    // 否则一次失败会让整个会话都是空结果，OOBE 的「重试」永远无效
    void pending.then((result) => {
      if (probePromise === pending && !hasIdentity(result)) probePromise = null;
    });
  }
  return probePromise;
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

/** 获取设备唯一标识（成功后进程内缓存，会话内不变） */
export function getDeviceId(): Promise<DeviceIdentity> {
  if (!identityPromise) {
    const pending = startProbe().then(computeIdentity);
    identityPromise = pending;
    // 同上：算不出标识时不缓存，留给下一次调用重新探测
    void pending.then((identity) => {
      if (identityPromise === pending && !identity.deviceId) identityPromise = null;
    });
  }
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
  const raw = (await startProbe()).board.trim();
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
 */
export async function getOsInfo(): Promise<{ name: string; version: string }> {
  const { osName, osVersion } = await startProbe();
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

/** 「关于」页展示用的系统信息（BIOS 序列号 / 系统名 / 版本全文），复用本次启动的探测结果 */
export async function getSystemProbeInfo(): Promise<{ bios: string; osName: string; osVersionString: string }> {
  const r = await startProbe();
  return { bios: r.bios.trim(), osName: r.osName.trim(), osVersionString: r.osVersionString.trim() };
}

/** 调试用：清空缓存（下次调用重新探测） */
export function resetDeviceIdCache(): void {
  identityPromise = null;
  probePromise = null;
}
