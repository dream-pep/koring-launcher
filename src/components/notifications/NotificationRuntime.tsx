import { useEffect, useMemo } from "react";
import { ChevronRight, X } from "lucide-react";
import { useNotificationStore, pendingNotifications } from "@/stores/notificationStore";
import { useKoringAuthStore } from "@/stores/koringAuthStore";
import { launcherAccountNotifications } from "@/api/launcher-api";
import { runNotificationAction } from "@/lib/notification-actions";
import {
  NOTIFICATION_CATEGORY_LABELS,
  NotificationBannerView,
  NotificationIconView,
} from "./presets";

/**
 * 通知弹窗运行时（全局挂载）：
 *   - 从弹出队列里一次弹一条；
 *   - 到「显示时间」（enterAt）自动调用 enterCenter，通知进入通知中心；
 *   - 用户点关闭也立即进入通知中心；
 *   - 登录后顺带把 Account 通知箱（category=account）并入同一 store。
 */
export function NotificationRuntime() {
  const items = useNotificationStore((s) => s.items);
  const enterCenter = useNotificationStore((s) => s.enterCenter);
  const markRead = useNotificationStore((s) => s.markRead);

  const active = useMemo(() => pendingNotifications(items)[0] ?? null, [items]);

  useEffect(() => {
    if (!active) return;
    const remaining = Math.max(0, active.enterAt - Date.now());
    const timer = setTimeout(() => enterCenter(active.id), remaining);
    return () => clearTimeout(timer);
  }, [active?.id, active?.enterAt, enterCenter, active]);

  // 登录态出现 / 切换时拉一次账户通知（失败静默忽略）。
  const userSub = useKoringAuthStore((s) => s.user?.sub ?? null);
  useEffect(() => {
    if (!userSub) return;
    let alive = true;
    launcherAccountNotifications(50)
      .then((list) => {
        if (alive) useNotificationStore.getState().ingest(list);
      })
      .catch(() => {
        /* 通知拉取失败不影响其它功能 */
      });
    return () => {
      alive = false;
    };
  }, [userSub]);

  if (!active) return null;

  const handleAction = () => {
    markRead(active.id);
    runNotificationAction(active.action);
    enterCenter(active.id);
  };

  return (
    <div className="pointer-events-none fixed right-4 top-12 z-[95] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col">
      <div className="pointer-events-auto rounded-2xl border border-border/60 bg-background/95 p-4 shadow-2xl backdrop-blur">
        {active.banner ? (
          <div className="mb-3">
            <NotificationBannerView media={active.banner} category={active.category} />
          </div>
        ) : null}

        <div className="flex items-start gap-3">
          <NotificationIconView
            media={active.icon}
            category={active.category}
            className="h-10 w-10 shrink-0 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                {NOTIFICATION_CATEGORY_LABELS[active.category]}
              </span>
              {active.isPinned ? (
                <span className="text-[10px] text-muted-foreground">置顶</span>
              ) : null}
            </div>
            <p className="mt-1 break-all text-[13px] font-semibold text-foreground">
              {active.title}
            </p>
            {active.summary ? (
              <p className="mt-0.5 line-clamp-3 break-all text-xs text-muted-foreground">
                {active.summary}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => enterCenter(active.id)}
            aria-label="关闭通知"
            className="shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {active.isProgress ? (
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-primary/10">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
          </div>
        ) : null}

        {active.action ? (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={handleAction}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              {active.action.type === "link" ? "查看" : "前往"}
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
