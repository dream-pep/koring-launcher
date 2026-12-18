import { launcherAccountNotifications, launcherStartupCheck } from "@/api/launcher-api";
import { useNotificationStore } from "@/stores/notificationStore";

/**
 * 通知中心「下拉刷新」：重新拉取设备通知、版本通知与当前账号的通知箱。
 * 使用 startupCheck(force=true) 绕过主进程 30s 缓存；Account 通知失败不影响其它来源。
 */
export async function refreshNotifications(): Promise<void> {
  const [startupResult, accountResult] = await Promise.allSettled([
    launcherStartupCheck(true),
    launcherAccountNotifications(80),
  ]);

  const store = useNotificationStore.getState();

  if (startupResult.status === "fulfilled") {
    const data = startupResult.value;
    const list = [
      ...(data.device.data?.notifications ?? []),
      ...(data.policy.data?.notifications ?? []),
    ];
    if (list.length > 0) store.ingest(list);
  }

  if (accountResult.status === "fulfilled") {
    if (accountResult.value.length > 0) store.ingest(accountResult.value);
  }

  if (startupResult.status === "rejected" && accountResult.status === "rejected") {
    throw startupResult.reason instanceof Error
      ? startupResult.reason
      : new Error(String(startupResult.reason));
  }
}
