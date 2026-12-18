import type { NotificationActionRef } from "@/api/launcher-api";
import { useRouteStore, type RouteKey } from "@/stores/routeStore";
import { useTaskPanelStore } from "@/stores/taskPanelStore";
import { useUpdateStore } from "@/stores/updateStore";

/**
 * 通知 v2 的「互动跳转」执行器。
 * 服务端只决定意图，启动器端做白名单校验 —— 不盲信字符串。
 */

const ALLOWED_PAGES = new Set<string>([
  "home",
  "store",
  "setting",
  "update",
  "account",
  "play-link",
]);

const FEATURE_ACTIONS: Record<string, () => void> = {
  "check-update": () => {
    useRouteStore.getState().navigate("update");
    void useUpdateStore.getState().check();
  },
  "open-update-log": () => useRouteStore.getState().navigate("update"),
  "open-settings": () => useRouteStore.getState().navigate("setting"),
  "open-account": () => useRouteStore.getState().navigate("account"),
  // 新的通知中心是右侧弹出栏（TaskPanel），不是独立页面。
  "open-notifications": () => useTaskPanelStore.getState().openPanel(),
};

export function runNotificationAction(action: NotificationActionRef | null | undefined): boolean {
  if (!action) return false;

  if (action.type === "link") {
    if (!/^https?:\/\//i.test(action.value)) return false;
    void window.electronAPI?.openExternal?.(action.value);
    return true;
  }

  if (action.type === "page") {
    if (!ALLOWED_PAGES.has(action.value)) return false;
    useRouteStore.getState().navigate(action.value as RouteKey);
    return true;
  }

  if (action.type === "feature") {
    const fn = FEATURE_ACTIONS[action.value];
    if (!fn) return false;
    fn();
    return true;
  }

  return false;
}
