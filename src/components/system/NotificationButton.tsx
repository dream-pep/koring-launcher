import {
  Bell,
  Megaphone,
  RefreshCw,
  Sparkles,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import clsx from "clsx";
import { useNotificationStore } from "@/stores/notificationStore";
import { useTaskPanelStore } from "@/stores/taskPanelStore";
import { useUpdateStore } from "@/stores/updateStore";
import type { NotificationCategory } from "@/api/launcher-api";

/**
 * 标题栏的通知中心入口：打开右侧的通知中心弹出栏（TaskPanel）。
 *
 * 收到对应类别的未读通知时，图标变成带类别的实心圆状态：
 *   update  → 蓝色圆 + 循环刷新图标
 *   news    → 红色圆 + 铃铛
 *   account → 紫色圆 + 账户图标
 *   touse   → 青色圆 + 星光图标
 *   ad      → 橙色圆 + 喇叭
 * 优先级：update > news > account > touse > ad；没有未读通知时恢复普通铃铛。
 * 更新正在下载或已下载时，update 图标会常驻，直到更新结束。
 */
const SPECIAL_STATES: Record<
  NotificationCategory,
  { className: string; badgeClassName: string; icon: LucideIcon; label: string }
> = {
  update: {
    className: "bg-blue-500 text-white",
    badgeClassName: "bg-white text-blue-600",
    icon: RefreshCw,
    label: "有更新通知",
  },
  news: {
    className: "bg-red-500 text-white",
    badgeClassName: "bg-white text-red-600",
    icon: Bell,
    label: "有公告通知",
  },
  account: {
    className: "bg-violet-500 text-white",
    badgeClassName: "bg-white text-violet-600",
    icon: UserRound,
    label: "有账户通知",
  },  
  touse: {
    className: "bg-teal-500 text-white",
    badgeClassName: "bg-white text-teal-600",
    icon: Sparkles,
    label: "有使用通知",
  },
  ad: {
    className: "bg-amber-500 text-white",
    badgeClassName: "bg-white text-amber-600",
    icon: Megaphone,
    label: "有宣传通知",
  },
};

const CATEGORY_PRIORITY: NotificationCategory[] = [
  "update",
  "news",
  "account",
  "touse",
  "ad",
];

export function NotificationButton() {
  const items = useNotificationStore((s) => s.items);
  const open = useTaskPanelStore((s) => s.open);
  const togglePanel = useTaskPanelStore((s) => s.togglePanel);
  const updateDownloading = useUpdateStore((s) => s.downloading);
  const updateInstalled = useUpdateStore((s) => s.installed);

  const activeItems = items.filter((item) => !item.deleted);
  const unreadItems = activeItems.filter((item) => !item.read);
  const unreadCount = unreadItems.length;
  const updatePersistent = updateDownloading || updateInstalled;
  const activeCategory = updatePersistent
    ? "update"
    : CATEGORY_PRIORITY.find((category) =>
        unreadItems.some((item) => item.category === category)
      );
  const special = activeCategory ? SPECIAL_STATES[activeCategory] : null;
  const Icon = special?.icon ?? Bell;

  return (
    <button
      type="button"
      data-task-panel-trigger
      onClick={togglePanel}
      aria-label={special ? `通知中心（${special.label}）` : "通知中心"}
      aria-pressed={open}
      title={special ? `通知中心 · ${special.label}` : "通知中心"}
      className={clsx(
        "relative flex h-[25px] w-[25px] cursor-default items-center justify-center transition-[scale,background-color,color,transform] duration-150 active:scale-90",
        special
          ? "hover:brightness-110"
          : "rounded text-black/70 hover:bg-black/10 hover:text-black dark:text-white/70 dark:hover:bg-white/15 dark:hover:text-white",
        open && !special && "bg-black/10 dark:bg-white/15"
      )}
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      {special ? (
        // 特殊状态用 21px 的小圆（比原始 25px 小、留出边框间距）；点击热区仍是 25px。
        <span
          className={clsx(
            "flex h-[21px] w-[21px] items-center justify-center rounded-full shadow-sm",
            special.className
          )}
        >
          <Icon className="h-3 w-3" />
        </span>
      ) : (
        <Bell className="h-3.5 w-3.5" />
      )}
      {!special && unreadCount > 0 ? (
        <span
          className={clsx(
            "absolute -right-0.5 -top-0.5 flex h-3 min-w-3 items-center justify-center rounded-full px-0.5 text-[8px] font-semibold leading-none",
            "bg-red-500 text-white"
          )}
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </button>
  );
}
