// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export type NotificationCategory = 'touse' | 'news' | 'update' | 'account' | 'ad';

export interface NotificationMediaRef {
  type: 'preset' | 'url';
  value: string;
}

export interface NotificationActionRef {
  type: 'link' | 'page' | 'feature';
  value: string;
}

/**
 * 通知 v2（设备通知与版本通知结构一致）。
 * 旧服务/旧数据可能没有 v2 字段，读取方需按默认值兜底。
 */
export interface LauncherNotification {
  id: string;
  /** touse | news | update | account | ad */
  category?: NotificationCategory;
  notified_at?: string;
  title: string;
  summary?: string;
  icon?: NotificationMediaRef | null;
  action?: NotificationActionRef | null;
  is_progress?: boolean;
  is_pinned?: boolean;
  is_deletable?: boolean;
  display_seconds?: number;
  banner?: NotificationMediaRef | null;
  read?: boolean;
  /** 旧字段（兼容）：info | warning | danger | vulnerability | event */
  level?: string;
  publisher?: string;
  published_at?: string;
  content?: string;
  link_url?: string | null;
}

export interface DeviceBlacklist {
  reason?: string;
  permanent?: boolean;
  created_at?: string;
  expires_at?: string | null;
}

export interface DeviceBoundUser {
  uuid?: string;
  nickname?: string;
  avatar_url?: string | null;
}

/** GET /device/status 与 POST /device/report 的 data */
export interface DeviceStatusData {
  recorded: boolean;
  device_id?: string;
  smbios_uuid?: string;
  device_type?: 'windows' | 'macos' | 'linux' | 'none';
  os?: string | null;
  os_version?: string | null;
  timezone?: string | null;
  country_code?: string | null;
  language?: string | null;
  app_version?: string | null;
  first_seen_at?: string;
  last_seen_at?: string;
  report_count?: number;
  blacklisted: boolean;
  blacklist: DeviceBlacklist | null;
  bound_user: DeviceBoundUser | null;
  notifications: LauncherNotification[];
  /** 服务端下发的开发者模式开关（true 才在设置里显示「开发者选项」入口） */
  developer_mode?: boolean;
}

/** deviceCheck() 选项：verifyStatus=false 时跳过 /device/status（只上报 + 通知） */
export interface DeviceCheckOptions {
  verifyStatus?: boolean;
}

/** GET /launcher/version 的 data + 主进程判定结果 */
export interface VersionPolicyResult {
  known: boolean;
  version: string;
  channel: 'stable' | 'beta' | 'legacy' | null;
  is_legacy: boolean;
  activation_blocked: boolean;
  block_reason: string | null;
  force_upgrade: boolean;
  min_upgrade_version: string | null;
  upgrade_target_version: string | null;
  resolved_upgrade_target: string | null;
  latest_stable: string | null;
  latest_beta: string | null;
  notifications: LauncherNotification[];
  /** 主进程判定：当前版本是否必须升级（force_upgrade 或低于 min_upgrade_version） */
  needs_upgrade: boolean;
  /** 主进程判定：要求/建议升级到的版本 */
  upgrade_target: string | null;
  /** 是否执行阻断（false=开发模式：服务不可用时允许跳过，见 UI） */
  enforced: boolean;
}

export type StartupBlockKind = 'device_blacklisted' | 'activation_blocked' | 'force_upgrade';

/** 心跳事件载荷（主进程 → 渲染端，通道 launcher-api:device-updated） */
export interface DeviceHeartbeatEvent {
  /** 本次上报完成的时间戳（ms） */
  at: number;
  /** 服务端返回的最新设备状态 */
  status: DeviceStatusData;
}
