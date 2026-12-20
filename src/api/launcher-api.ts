import { ipcInvoke, onIpcEvent } from './ipc';
import type {
  DeviceBlacklist, DeviceBoundUser, DeviceCheckOptions, DeviceHeartbeatEvent, DeviceStatusData,
  LauncherNotification, StartupBlockKind, VersionPolicyResult,
} from '@shared/launcher-api';
export type {
  DeviceBlacklist, DeviceBoundUser, DeviceCheckOptions, DeviceHeartbeatEvent, DeviceStatusData,
  LauncherNotification, NotificationActionRef, NotificationCategory, NotificationMediaRef,
  StartupBlockKind, VersionPolicyResult,
} from '@shared/launcher-api';

/**
 * Koring Account 启动器 API（渲染端封装）。
 *
 * 网络请求与 API KEY 全部在主进程（electron/core/launcher-api.ts）：
 * 打包后渲染进程 origin 为 file://，直连 Account 服务会被 CORS 拦截。
 * 本模块只做 IPC 调用与类型镜像。
 */

/** 设备校验结果（verifyStatus=false 时只上报，不做 /device/status 黑名单校验） */
export interface DeviceCheckResult {
  uuid: string;
  uuid_source: 'smbios' | 'fingerprint' | 'openudid' | 'none';
  reported: boolean;
  /** 本次是否请求了 /device/status（false=服务关闭/OOBE 选择未完成，只上报） */
  status_checked: boolean;
  recorded: boolean;
  blacklisted: boolean;
  blacklist: DeviceBlacklist | null;
  bound_user: DeviceBoundUser | null;
  notifications: LauncherNotification[];
  /** 服务端下发的开发者模式开关（设置页「开发者选项」入口据此显示） */
  developer_mode: boolean;
  /** 是否为打包产物（false=开发模式：服务不可用时允许跳过） */
  enforced: boolean;
}

export interface StartupCheckResult {
  device: { ok: boolean; data: DeviceCheckResult | null; error: string | null };
  policy: { ok: boolean; data: VersionPolicyResult | null; error: string | null };
  allowed: boolean;
  block: StartupBlockKind | null;
  /** 当前是否启用 KoringDevice 服务（关闭时 device 为 report-only） */
  deviceServiceEnabled: boolean;
  /** 仅打包产物执行阻断；未打包（开发）只查询不拦 */
  enforced: boolean;
}

export interface SmbiosUuidResult {
  uuid: string;
  source: 'smbios' | 'fingerprint' | 'openudid' | 'none';
}

/** 主进程环境信息（不发起网络请求） */
export interface LauncherEnvInfo {
  /** 是否为打包产物；false=开发模式（校验服务不可用时 UI 允许跳过） */
  enforced: boolean;
  /** 当前生效的 API 服务地址 */
  api_base: string;
}

/** 环境信息（enforced / apibase） */
export function launcherEnvInfo(): Promise<LauncherEnvInfo> {
  return ipcInvoke<LauncherEnvInfo>('launcher-api:env-info');
}

/** 设备校验：默认按服务开关决定是否查 status；verifyStatus=false 时只上报 */
export function launcherDeviceCheck(options: DeviceCheckOptions = {}): Promise<DeviceCheckResult> {
  return ipcInvoke<DeviceCheckResult>('launcher-api:device-check', { verifyStatus: options.verifyStatus });
}

/** 版本策略查询（默认当前程序版本） */
export function launcherVersionPolicy(version?: string): Promise<VersionPolicyResult> {
  return ipcInvoke<VersionPolicyResult>('launcher-api:version-policy', { version });
}

/** 启动检查（设备上报/状态 + 版本，主进程侧 30s 缓存） */
export function launcherStartupCheck(
  force = false,
  verifyStatusOverride?: boolean,
): Promise<StartupCheckResult> {
  return ipcInvoke<StartupCheckResult>('launcher-api:startup-check', {
    force,
    verifyStatus: verifyStatusOverride,
  });
}

/** 本机设备标识（SMBIOS UUID，缺失时回退设备指纹） */
export function launcherDeviceUuid(): Promise<SmbiosUuidResult> {
  return ipcInvoke<SmbiosUuidResult>('launcher-api:device-uuid');
}

/** 原始设备状态查询（不做上报） */
export function launcherDeviceStatus(): Promise<DeviceStatusData> {
  return ipcInvoke<DeviceStatusData>('launcher-api:device-status');
}

/** 强制上报一次设备信息 */
export function launcherDeviceReport(): Promise<DeviceStatusData> {
  return ipcInvoke<DeviceStatusData>('launcher-api:device-report');
}

/** 设备维度通知 */
export function launcherDeviceNotifications(): Promise<LauncherNotification[]> {
  return ipcInvoke<LauncherNotification[]>('launcher-api:device-notifications');
}

/** 当前登录账号的通知箱（通知 v2 的 account 类别；未登录返回空数组） */
export function launcherAccountNotifications(limit = 50): Promise<LauncherNotification[]> {
  return ipcInvoke<LauncherNotification[]>('launcher-api:account-notifications', { limit });
}

// ==================== 设备心跳（每 2 分钟一次 POST /device/report） ====================

/** 订阅设备心跳（每次心跳成功上报一次就回调一次；返回取消订阅函数） */
export function onLauncherDeviceHeartbeat(
  callback: (event: DeviceHeartbeatEvent) => void,
): () => void {
  return onIpcEvent<DeviceHeartbeatEvent>('launcher-api:device-updated', callback);
}

/** 设备心跳运行信息（调试页展示） */
export interface LauncherHeartbeatInfo {
  interval_ms: number;
  count: number;
  last: DeviceHeartbeatEvent | null;
  running: boolean;
}

/** 读取设备心跳运行信息 */
export function launcherHeartbeatInfo(): Promise<LauncherHeartbeatInfo> {
  return ipcInvoke<LauncherHeartbeatInfo>('launcher-api:heartbeat-info');
}
