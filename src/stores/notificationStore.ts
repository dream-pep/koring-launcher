import { create } from "zustand";
import type {
  LauncherNotification,
  NotificationActionRef,
  NotificationCategory,
  NotificationMediaRef,
} from "@/api/launcher-api";

/**
 * 通知 v2 的运行态 store。
 *
 * 生命周期（对应「显示时间」= 弹出等待时间）：
 *   服务端下发 → 进入弹出队列（entered=false）
 *   → 到 enterAt（seenAt + display_seconds*1000）→ enterCenter()（entered=true，进入通知中心）
 *   → 通知中心里保留；is_deletable=true 才允许本地删除
 *
 * 本机状态（首次出现时间、进中心时间、已读、已删）存在 localStorage；
 * 服务端每次下发同样的通知不会再次弹出。
 */

const STORAGE_KEY = "koring.notifications.v2.meta";

export interface NotificationRecord {
  id: string;
  category: NotificationCategory;
  title: string;
  summary: string;
  content: string | null;
  notifiedAt: number;
  icon: NotificationMediaRef | null;
  action: NotificationActionRef | null;
  isProgress: boolean;
  isPinned: boolean;
  isDeletable: boolean;
  displaySeconds: number;
  banner: NotificationMediaRef | null;
  /** 是否已读（本地） */
  read: boolean;
  /** 本机首次看到的时间（ms） */
  seenAt: number;
  /** 预计进入通知中心的时间（ms） */
  enterAt: number;
  /** 是否已进入通知中心 */
  entered: boolean;
  deleted: boolean;
  /** 仅本机通知（软件内部 toast）可带的可执行动作 */
  localAction?: { label: string; onClick: () => void } | null;
  /** 仅本机通知：常驻弹窗（用户关闭 / 执行动作后才进入通知中心） */
  sticky?: boolean;
  /** 真实进度百分比（0–100）；null/undefined 时进度条为不确定样式 */
  progressPercent?: number | null;
}

/** 软件内部通知（toast 门面）写入 v2 store 时使用的输入结构 */
export interface LocalNotificationInput {
  id: string;
  title: string;
  description?: string;
  iconPreset: string;
  /** 类别（默认 touse；更新通知用 update） */
  category?: NotificationCategory;
  banner?: NotificationMediaRef | null;
  isProgress?: boolean;
  /** 真实进度百分比（0–100） */
  progressPercent?: number | null;
  displaySeconds: number;
  sticky?: boolean;
  /** 直接进入通知中心、不弹横幅（如已关新版本提醒 / 正在更新页） */
  silent?: boolean;
  /** 计入未读（默认内部 toast 不计；更新通知计） */
  unread?: boolean;
  localAction?: { label: string; onClick: () => void } | null;
}

/** updateLocal 的原地更新补丁：只改给出的字段 */
export interface LocalNotificationPatch {
  title?: string;
  description?: string;
  iconPreset?: string;
  category?: NotificationCategory;
  banner?: NotificationMediaRef | null;
  isProgress?: boolean;
  progressPercent?: number | null;
  sticky?: boolean;
  localAction?: { label: string; onClick: () => void } | null;
}

export interface UpdateLocalOptions {
  /** 重新弹出横幅（下载完成等关键节点）：重置 entered/enterAt 并计未读 */
  reopen?: boolean;
  /** reopen 或解除 sticky 时的横幅停留秒数（默认 8） */
  displaySeconds?: number;
  /** 横幅还在时把进入中心的时间至少延到 now+该秒数（状态跳变时用，进度 tick 不要传） */
  extendBannerSeconds?: number;
}

type StoredMeta = Record<
  string,
  { seenAt: number; enterAt: number; entered: boolean; read: boolean; deleted: boolean }
>;

function readMeta(): StoredMeta {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as StoredMeta) : {};
  } catch {
    return {};
  }
}

function writeMeta(meta: StoredMeta): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
  } catch {
    /* 存储不可用时降级为仅本次会话有效 */
  }
}

const CATEGORY_VALUES: NotificationCategory[] = ["touse", "news", "update", "account", "ad"];

function validCategory(value: unknown): value is NotificationCategory {
  return typeof value === "string" && (CATEGORY_VALUES as string[]).includes(value);
}

function categoryFromLegacy(level: string | undefined): NotificationCategory {
  if (level === "vulnerability") return "update";
  if (level === "event") return "ad";
  return "news";
}

function normalizeMedia(value: unknown): NotificationMediaRef | null {
  if (!value || typeof value !== "object") return null;
  const item = value as { type?: unknown; value?: unknown };
  if ((item.type === "preset" || item.type === "url") && typeof item.value === "string" && item.value) {
    return { type: item.type, value: item.value };
  }
  return null;
}

function normalizeAction(value: unknown): NotificationActionRef | null {
  if (!value || typeof value !== "object") return null;
  const item = value as { type?: unknown; value?: unknown };
  if (
    (item.type === "link" || item.type === "page" || item.type === "feature") &&
    typeof item.value === "string" &&
    item.value
  ) {
    return { type: item.type, value: item.value };
  }
  return null;
}

function normalizeDisplaySeconds(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 8;
  return Math.max(0, Math.min(600, Math.round(num)));
}

function toMillis(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

export function normalizeNotification(
  raw: LauncherNotification,
  now: number,
  meta?: StoredMeta[string]
): NotificationRecord | null {
  const id = typeof raw?.id === "string" ? raw.id.trim() : "";
  if (!id) return null;
  const title = typeof raw.title === "string" ? raw.title : "";
  if (!title) return null;

  const category: NotificationCategory = validCategory(raw.category)
    ? raw.category
    : categoryFromLegacy(raw.level);
  const displaySeconds = normalizeDisplaySeconds(raw.display_seconds);
  const action = normalizeAction(raw.action) ?? (raw.link_url ? { type: "link" as const, value: raw.link_url } : null);

  const seenAt = meta?.seenAt ?? now;
  const enterAt = meta?.enterAt ?? seenAt + displaySeconds * 1000;
  const entered = meta?.entered ?? enterAt <= now;

  return {
    id,
    category,
    title,
    summary: raw.summary ?? raw.content ?? "",
    content: raw.content ?? null,
    notifiedAt: toMillis(raw.notified_at ?? raw.published_at, now),
    icon: normalizeMedia(raw.icon),
    action,
    isProgress: raw.is_progress === true,
    isPinned: raw.is_pinned === true,
    // 未指定（字段缺失）时默认可删除；account 类型通知尤其如此。
    isDeletable: raw.is_deletable !== false,
    displaySeconds,
    banner: normalizeMedia(raw.banner),
    read: meta?.read ?? false,
    seenAt,
    enterAt,
    entered,
    deleted: meta?.deleted ?? false,
  };
}

interface NotificationState {
  items: NotificationRecord[];
  /** 合并服务端下发的通知（按 id 去重），不会重复弹出已经进入过中心的通知 */
  ingest: (list: LauncherNotification[]) => void;
  /** 弹窗等待时间到：通知进入通知中心 */
  enterCenter: (id: string) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  /** 仅 is_deletable=true 的通知可删（本地记录已删除，之后同 id 不再出现） */
  remove: (id: string) => boolean;
  /** 软件内部通知（toast）也写入同一份 v2 通知结构，不再维护第二套 toast 历史 */
  pushLocal: (input: LocalNotificationInput) => void;
  /**
   * 原地更新一条本机通知（更新下载进度等）：保留 entered/read/seenAt，
   * 进度 tick 不会把已进中心的通知重置回弹窗队列。返回是否找到该通知。
   */
  updateLocal: (id: string, patch: LocalNotificationPatch, options?: UpdateLocalOptions) => boolean;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  items: [],

  ingest: (list) => {
    const now = Date.now();
    const meta = readMeta();
    const map = new Map(get().items.map((item) => [item.id, item]));
    let metaChanged = false;

    for (const raw of list ?? []) {
      if (!raw || typeof raw.id !== "string") continue;
      const id = raw.id.trim();
      if (!id) continue;
      const stored = meta[id];
      if (stored?.deleted) continue;

      const record = normalizeNotification(raw, now, stored);
      if (!record) continue;
      map.set(record.id, record);

      if (!stored) {
        meta[id] = {
          seenAt: record.seenAt,
          enterAt: record.enterAt,
          entered: record.entered,
          read: record.read,
          deleted: false,
        };
        metaChanged = true;
      }
    }

    if (metaChanged) writeMeta(meta);
    set({ items: Array.from(map.values()) });
  },

  enterCenter: (id) => {
    const item = get().items.find((entry) => entry.id === id);
    if (!item || item.entered) return;
    set((state) => ({
      items: state.items.map((entry) =>
        entry.id === id ? { ...entry, entered: true, enterAt: Math.min(entry.enterAt, Date.now()) } : entry
      ),
    }));
    const meta = readMeta();
    if (meta[id]) {
      meta[id].entered = true;
      writeMeta(meta);
    }
  },

  markRead: (id) => {
    const item = get().items.find((entry) => entry.id === id);
    if (!item || item.read) return;
    set((state) => ({
      items: state.items.map((entry) => (entry.id === id ? { ...entry, read: true } : entry)),
    }));
    const meta = readMeta();
    if (meta[id]) {
      meta[id].read = true;
      writeMeta(meta);
    }
  },

  markAllRead: () => {
    set((state) => ({ items: state.items.map((entry) => ({ ...entry, read: true })) }));
    const meta = readMeta();
    for (const id of Object.keys(meta)) meta[id].read = true;
    writeMeta(meta);
  },

  remove: (id) => {
    const item = get().items.find((entry) => entry.id === id);
    if (!item || !item.isDeletable) return false;
    set((state) => ({ items: state.items.filter((entry) => entry.id !== id) }));
    const meta = readMeta();
    if (meta[id]) {
      meta[id].deleted = true;
      writeMeta(meta);
    } else {
      meta[id] = { seenAt: item.seenAt, enterAt: item.enterAt, entered: item.entered, read: item.read, deleted: true };
      writeMeta(meta);
    }
    return true;
  },

  pushLocal: (input) => {
    const now = Date.now();
    const silent = input.silent === true;
    const record: NotificationRecord = {
      id: input.id,
      category: input.category ?? "touse",
      title: input.title,
      summary: input.description ?? "",
      content: input.description ?? null,
      notifiedAt: now,
      icon: { type: "preset", value: input.iconPreset },
      action: null,
      localAction: input.localAction ?? null,
      isProgress: input.isProgress === true,
      progressPercent:
        typeof input.progressPercent === "number"
          ? Math.max(0, Math.min(100, input.progressPercent))
          : null,
      isPinned: false,
      isDeletable: true,
      displaySeconds: input.displaySeconds,
      banner: input.banner ?? null,
      // 内部 toast 默认是操作反馈，不参与未读计数；更新通知显式 unread 计入。
      read: input.unread !== true,
      seenAt: now,
      enterAt: silent
        ? now
        : input.sticky
          ? Number.POSITIVE_INFINITY
          : now + input.displaySeconds * 1000,
      entered: silent ? true : input.sticky ? false : input.displaySeconds <= 0,
      deleted: false,
      sticky: !silent && input.sticky === true,
    };
    set((state) => {
      const exists = state.items.some((item) => item.id === input.id);
      return {
        items: exists
          ? state.items.map((item) => (item.id === input.id ? record : item))
          : [...state.items, record],
      };
    });
  },

  updateLocal: (id, patch, options) => {
    const existing = get().items.find((item) => item.id === id && !item.deleted);
    if (!existing) return false;
    const now = Date.now();
    const displaySeconds = options?.displaySeconds ?? 8;
    set((state) => ({
      items: state.items.map((item) => {
        if (item.id !== id) return item;
        const next: NotificationRecord = { ...item };
        if (patch.title !== undefined) next.title = patch.title;
        if (patch.description !== undefined) {
          next.summary = patch.description;
          next.content = patch.description || null;
        }
        if (patch.iconPreset !== undefined) next.icon = { type: "preset", value: patch.iconPreset };
        if (patch.category !== undefined) next.category = patch.category;
        if (patch.banner !== undefined) next.banner = patch.banner;
        if (patch.isProgress !== undefined) next.isProgress = patch.isProgress;
        if (patch.progressPercent !== undefined) {
          next.progressPercent =
            typeof patch.progressPercent === "number"
              ? Math.max(0, Math.min(100, patch.progressPercent))
              : null;
        }
        if (patch.localAction !== undefined) next.localAction = patch.localAction;
        if (patch.sticky !== undefined) next.sticky = patch.sticky;

        if (options?.reopen) {
          // 关键节点重新弹横幅：回到弹窗队列，计未读，通知时间刷新
          next.entered = false;
          next.read = false;
          next.notifiedAt = now;
          next.seenAt = now;
          next.displaySeconds = displaySeconds;
          next.enterAt = next.sticky ? Number.POSITIVE_INFINITY : now + displaySeconds * 1000;
        } else if (!next.entered) {
          if (next.sticky) {
            next.enterAt = Number.POSITIVE_INFINITY;
          } else if (!Number.isFinite(next.enterAt)) {
            // 解除 sticky：从现在起再停留 displaySeconds 后进中心
            next.enterAt = now + displaySeconds * 1000;
          } else if (options?.extendBannerSeconds) {
            next.enterAt = Math.max(next.enterAt, now + options.extendBannerSeconds * 1000);
          }
        }
        return next;
      }),
    }));
    return true;
  },
}));

/** 通知中心（已进入）排序：置顶优先，其次按通知时间倒序 */
export function sortCenterNotifications(items: NotificationRecord[]): NotificationRecord[] {
  return [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return b.notifiedAt - a.notifiedAt;
  });
}

/** 待弹出队列排序：先到期的先弹 */
export function pendingNotifications(items: NotificationRecord[]): NotificationRecord[] {
  return items
    .filter((item) => !item.entered && !item.deleted)
    .sort((a, b) => a.enterAt - b.enterAt || a.seenAt - b.seenAt);
}
