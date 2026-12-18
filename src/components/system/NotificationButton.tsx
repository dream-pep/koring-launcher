import { Bell } from "lucide-react";
import clsx from "clsx";
import { useNotificationStore } from "@/stores/notificationStore";
import { useRouteStore } from "@/stores/routeStore";

/** 标题栏的通知中心入口：未读（已进入通知中心且未读）数量角标 */
export function NotificationButton() {
  const navigate = useRouteStore((s) => s.navigate);
  const current = useRouteStore((s) => s.current);
  const unread = useNotificationStore(
    (s) => s.items.filter((item) => item.entered && !item.deleted && !item.read).length
  );

  return (
    <button
      type="button"
      onClick={() => navigate("notifications")}
      aria-label="通知中心"
      title="通知中心"
      className={clsx(
        "relative flex items-center justify-center w-[25px] h-[25px] rounded transition-colors cursor-default hover:bg-black/10 dark:hover:bg-white/15 text-black/70 dark:text-white/70 hover:text-black dark:hover:text-white",
        current === "notifications" && "bg-black/10 dark:bg-white/15"
      )}
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      <Bell className="w-3.5 h-3.5" />
      {unread > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-3 min-w-3 items-center justify-center rounded-full bg-red-500 px-0.5 text-[8px] font-semibold leading-none text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </button>
  );
}
