import { useMemo, useState } from "react";
import clsx from "clsx";
import { ArrowLeft, Bell, ChevronRight, Pin, Trash2 } from "lucide-react";
import type { NotificationCategory } from "@/api/launcher-api";
import {
  NOTIFICATION_CATEGORY_LABELS,
  NotificationBannerView,
  NotificationIconView,
} from "@/components/notifications/presets";
import { runNotificationAction } from "@/lib/notification-actions";
import { useNotificationStore, sortCenterNotifications } from "@/stores/notificationStore";
import { useRouteStore } from "@/stores/routeStore";

type FilterCategory = "all" | NotificationCategory;

const FILTERS: Array<{ key: FilterCategory; label: string }> = [
  { key: "all", label: "全部" },
  { key: "touse", label: "使用通知" },
  { key: "news", label: "公告" },
  { key: "update", label: "更新信息" },
  { key: "account", label: "账户通知" },
  { key: "ad", label: "宣传" },
];

/** 通知中心：已到显示时间的通知都集中在这里（置顶优先，其次按通知时间倒序） */
export function NotificationCenter() {
  const items = useNotificationStore((s) => s.items);
  const markRead = useNotificationStore((s) => s.markRead);
  const remove = useNotificationStore((s) => s.remove);
  const navigate = useRouteStore((s) => s.navigate);
  const [filter, setFilter] = useState<FilterCategory>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const centered = useMemo(
    () => sortCenterNotifications(items.filter((item) => item.entered && !item.deleted)),
    [items]
  );
  const filtered = useMemo(
    () => (filter === "all" ? centered : centered.filter((item) => item.category === filter)),
    [centered, filter]
  );
  const unread = centered.filter((item) => !item.read).length;

  const handleAction = (id: string, action: Parameters<typeof runNotificationAction>[0]) => {
    markRead(id);
    runNotificationAction(action);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 pb-10 pt-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate("home")}
          className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回
        </button>
        <div className="flex flex-1 items-center gap-2">
          <Bell className="h-4 w-4 text-primary" />
          <h1 className="text-base font-semibold text-foreground">通知中心</h1>
          {unread > 0 ? (
            <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              {unread} 条未读
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={clsx(
              "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
              filter === item.key
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border/60 text-muted-foreground hover:bg-foreground/[0.04]"
            )}
          >
            {item.label}
            {item.key !== "all" ? (
              <span className="ml-1 text-[10px] opacity-60">
                {centered.filter((entry) => entry.category === item.key).length}
              </span>
            ) : (
              <span className="ml-1 text-[10px] opacity-60">{centered.length}</span>
            )}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-16 text-center">
          <Bell className="h-8 w-8 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground">暂时没有通知</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((item) => (
            <article
              key={item.id}
              className={clsx(
                "rounded-2xl border border-border/60 bg-background/70 p-4 transition-shadow",
                !item.read && "ring-1 ring-primary/20"
              )}
            >
              {item.banner ? (
                <div className="mb-3">
                  <NotificationBannerView media={item.banner} category={item.category} />
                </div>
              ) : null}

              <div className="flex items-start gap-3">
                {!item.banner ? (
                  <NotificationIconView
                    media={item.icon}
                    category={item.category}
                    className="h-10 w-10 shrink-0 rounded-xl"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      {NOTIFICATION_CATEGORY_LABELS[item.category]}
                    </span>
                    {item.isPinned ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-500">
                        <Pin className="h-3 w-3" /> 置顶
                      </span>
                    ) : null}
                    <span className="ml-auto text-[10px] text-muted-foreground/60">
                      {new Date(item.notifiedAt).toLocaleString("zh-CN", { hour12: false })}
                    </span>
                  </div>

                  <h2 className="mt-1 break-all text-sm font-semibold text-foreground">
                    {item.title}
                  </h2>
                  {item.summary ? (
                    <p className="mt-1 break-all text-xs leading-relaxed text-muted-foreground">
                      {item.summary}
                    </p>
                  ) : null}

                  {item.isProgress ? (
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-primary/10">
                        {typeof item.progressPercent === "number" ? (
                          <div
                            className="h-full rounded-full bg-primary transition-[width] duration-300"
                            style={{ width: `${Math.max(0, Math.min(100, item.progressPercent))}%` }}
                          />
                        ) : (
                          <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
                        )}
                      </div>
                      {typeof item.progressPercent === "number" ? (
                        <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
                          {Math.floor(item.progressPercent)}%
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {item.content && item.content !== item.summary ? (
                    <div className="mt-2">
                      <button
                        type="button"
                        className="cursor-pointer text-[11px] text-primary hover:underline"
                        onClick={() => setExpanded(expanded === item.id ? null : item.id)}
                      >
                        {expanded === item.id ? "收起正文" : "查看正文"}
                      </button>
                      {expanded === item.id ? (
                        <p className="mt-1 whitespace-pre-wrap break-all text-xs leading-relaxed text-foreground/80">
                          {item.content}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {item.action ? (
                      <button
                        type="button"
                        onClick={() => handleAction(item.id, item.action)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                      >
                        {item.action.type === "link" ? "查看" : "前往"}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                    {item.localAction ? (
                      <button
                        type="button"
                        onClick={() => {
                          markRead(item.id);
                          item.localAction?.onClick();
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                      >
                        {item.localAction.label}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                    {!item.read ? (
                      <button
                        type="button"
                        onClick={() => markRead(item.id)}
                        className="cursor-pointer rounded-lg px-2 py-1 text-[11px] text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
                      >
                        标为已读
                      </button>
                    ) : null}
                    {item.isDeletable ? (
                      <button
                        type="button"
                        onClick={() => remove(item.id)}
                        className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" /> 删除
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
