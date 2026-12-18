import type { ReactNode } from "react";
import { useNotificationStore } from "@/stores/notificationStore";

/**
 * 全局通知门面（`@/lib/toast`）。
 *
 * 内部提示（保存成功 / 操作失败 / 常驻提示等）不再使用 Sonner 的旧 toast 样式，
 * 而是统一写入通知 v2 的 notificationStore（category = touse）：
 *   - 弹窗由 NotificationRuntime 用同一套通知样式渲染；
 *   - 显示时长到后进入右侧通知中心（与 Account 通知同一份列表 / 同一张卡片）；
 *   - 不再有第二套 toastHistory / ToastRow 样式。
 *
 * `duration` 保留原来的语义：
 *   - 默认按类型给时长；显式 duration 覆盖；
 *   - Infinity（loading / persistent）表示常驻弹窗，用户关闭后才进通知中心。
 *
 * 用法：
 * ```ts
 * import { toast } from "@/lib/toast";
 * toast.success("已保存");
 * toast.error("保存失败", { description: detail, duration: 8000 });
 * toast.persistent("有可用更新", { id: "update", action: { label: "查看", onClick } });
 * ```
 */

export type ToastAction = { label: string; onClick: () => void };

export type ToastOptions = {
  id?: string | number;
  description?: ReactNode;
  duration?: number;
  action?: ToastAction;
  closeButton?: boolean;
  [key: string]: unknown;
};

export type ToastMessage = ReactNode;

/** 各类型通知的默认停留时长（毫秒）；loading 常驻，直到同 id 更新或手动关闭 */
export const TOAST_DURATION = {
  success: 2400,
  info: 3200,
  warning: 5000,
  error: 6500,
  loading: Infinity,
} as const;

type ToastType = "success" | "info" | "warning" | "error" | "loading" | "default";

/** 保留的类型 → 通知 v2 preset 图标映射（见 components/notifications/presets.tsx） */
const ICON_BY_TYPE: Record<ToastType, string> = {
  success: "success",
  info: "info",
  warning: "warning",
  error: "error",
  loading: "update",
  default: "info",
};

function textOf(message: ToastMessage): string {
  if (typeof message === "string") return message;
  if (typeof message === "number") return String(message);
  return "（富文本通知）";
}

function internalId(rawId: string | number | undefined): string {
  if (rawId !== undefined && rawId !== null) return `local:${String(rawId)}`;
  return `local:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function submitToast(
  type: ToastType,
  message: ToastMessage,
  options?: ToastOptions
): string {
  const duration = options?.duration ?? (type === "default" ? Infinity : TOAST_DURATION[type]);
  const sticky = !Number.isFinite(duration);
  const displaySeconds = sticky ? 0 : Math.max(0, Math.ceil(Number(duration) / 1000));
  const id = internalId(options?.id);
  const description =
    typeof options?.description === "string" ? options.description : undefined;

  useNotificationStore.getState().pushLocal({
    id,
    title: textOf(message),
    description,
    iconPreset: ICON_BY_TYPE[type],
    isProgress: type === "loading",
    displaySeconds,
    sticky,
    localAction: options?.action
      ? { label: options.action.label, onClick: options.action.onClick }
      : null,
  });

  return id;
}

export const toast = {
  success: (message: ToastMessage, options?: ToastOptions) =>
    submitToast("success", message, options),
  info: (message: ToastMessage, options?: ToastOptions) => submitToast("info", message, options),
  warning: (message: ToastMessage, options?: ToastOptions) =>
    submitToast("warning", message, options),
  error: (message: ToastMessage, options?: ToastOptions) => submitToast("error", message, options),
  loading: (message: ToastMessage, options?: ToastOptions) =>
    submitToast("loading", message, options),
  /** 常驻通知：默认不自动进中心，用户关闭 / 执行动作后才进入通知中心 */
  persistent: (message: ToastMessage, options?: ToastOptions) =>
    submitToast("default", message, { duration: Infinity, ...options }),
  /** 关闭内部 toast 弹窗（进入通知中心）；不传 id 表示全部内部 toast */
  dismiss: (id?: string | number) => {
    const state = useNotificationStore.getState();
    const targets = state.items.filter((item) => {
      if (item.category !== "touse" || item.entered) return false;
      if (id === undefined) return true;
      return item.id === `local:${String(id)}` || item.id === String(id);
    });
    for (const item of targets) state.enterCenter(item.id);
  },
};
