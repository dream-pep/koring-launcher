import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChevronRight, X } from "lucide-react";
import clsx from "clsx";
import { useNotificationStore, pendingNotifications } from "@/stores/notificationStore";
import { useKoringAuthStore } from "@/stores/koringAuthStore";
import { useTaskPanelStore } from "@/stores/taskPanelStore";
import { launcherAccountNotifications } from "@/api/launcher-api";
import { runNotificationAction } from "@/lib/notification-actions";
import { originStyleFor } from "@/lib/pointer-origin";
import {
  NOTIFICATION_CATEGORY_LABELS,
  NotificationBannerView,
  NotificationIconView,
} from "./presets";

/** 与 index.css 的 notification-toast-exit-right 动画时长一致 */
const EXIT_ANIMATION_MS = 240;
/** 与 index.css 的 pop-in 动画时长一致 */
const ENTER_ANIMATION_MS = 340;
/** 向右滑动超过这个距离松手即消失 */
const SWIPE_DISMISS_PX = 72;

/**
 * 通知弹窗运行时（全局挂载）：
 *   - 从弹出队列里一次弹一条；
 *   - 弹出用 CSS 的 origin-pointer + animate-pop-in（从指针触发位置长出来）；
 *   - 到「显示时间」（enterAt）或手动关闭时，用 CSS 动画向右滑出，再进入通知中心；
 *   - 用户也可以直接把通知向右滑动消失；
 *   - 点击通知本体则打开右侧通知中心；
 *   - 登录后顺带把 Account 通知箱（category=account）并入同一 store。
 */
export function NotificationRuntime() {
  const items = useNotificationStore((s) => s.items);
  const enterCenter = useNotificationStore((s) => s.enterCenter);
  const markRead = useNotificationStore((s) => s.markRead);

  const active = useMemo(() => pendingNotifications(items)[0] ?? null, [items]);
  const activeId = active?.id ?? null;

  const [entering, setEntering] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [originStyle, setOriginStyle] = useState<CSSProperties>({});
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    horizontal: boolean;
  } | null>(null);
  const swipeRef = useRef(0);
  const movedRef = useRef(false);
  const activeIdRef = useRef<string | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  // 切换到下一条通知时重置动画 / 滑动状态（layout effect：在首帧绘制前挂上弹出动画）
  useLayoutEffect(() => {
    if (activeIdRef.current === activeId) return;
    activeIdRef.current = activeId;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    pointerRef.current = null;
    movedRef.current = false;
    swipeRef.current = 0;
    setSwipeX(0);
    setExiting(false);
    setEntering(Boolean(activeId));
  }, [activeId]);

  // 弹出动画（animate-pop-in）结束后移除类名，避免 animation-fill-mode 锁住 transform 影响滑动
  useEffect(() => {
    if (!entering) return;
    const timer = window.setTimeout(() => setEntering(false), ENTER_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [entering, activeId]);

  useEffect(
    () => () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    },
    []
  );

  // 按最近一次指针位置计算 transform-origin：弹窗从触发位置「长出来」
  useLayoutEffect(() => {
    if (!activeId || !cardRef.current) return;
    setOriginStyle(originStyleFor(cardRef.current) as CSSProperties);
  }, [activeId]);

  // 显示时间到 → 播放向右滑出的 CSS 动画 → 进入通知中心
  useEffect(() => {
    if (!active || active.sticky || exiting) return;
    const remaining = Math.max(0, active.enterAt - Date.now());
    const timer = window.setTimeout(() => startExit(), remaining);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, active?.enterAt, active?.sticky, exiting]);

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

  function startExit() {
    if (!active || exiting) return;
    setEntering(false);
    setExiting(true);
    if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      enterCenter(activeId as string);
    }, EXIT_ANIMATION_MS);
  }

  if (!active) return null;

  const hasAction = Boolean(active.action || active.localAction);
  const actionLabel =
    active.localAction?.label ?? (active.action?.type === "link" ? "查看" : "前往");

  const handleAction = () => {
    markRead(active.id);
    if (active.localAction) active.localAction.onClick();
    else runNotificationAction(active.action);
    startExit();
  };

  const handleCardClick = () => {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    if (exiting) return;
    // 点击通知本体：展开右侧通知中心（同时把这条通知标记为已读 / 已进入中心）
    markRead(active.id);
    setEntering(false);
    enterCenter(active.id);
    useTaskPanelStore.getState().openPanel();
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (exiting) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) return;
    setEntering(false);
    pointerRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      horizontal: false,
    };
    movedRef.current = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 指针捕获失败不影响后续逻辑 */
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        pointerRef.current = null;
        return;
      }
      start.horizontal = true;
    }
    if (dx <= 0) return;
    movedRef.current = true;
    const value = Math.min(dx, 420);
    swipeRef.current = value;
    setSwipeX(value);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (!start?.horizontal) {
      swipeRef.current = 0;
      setSwipeX(0);
      return;
    }
    movedRef.current = true;
    if (swipeRef.current >= SWIPE_DISMISS_PX) {
      startExit();
    } else {
      swipeRef.current = 0;
      setSwipeX(0);
    }
  };

  const handlePointerCancel = () => {
    pointerRef.current = null;
    swipeRef.current = 0;
    setSwipeX(0);
  };

  const cardStyle: CSSProperties = {
    ...originStyle,
    ...(exiting
      ? ({ "--toast-swipe-x": `${swipeX}px` } as CSSProperties)
      : swipeX > 0
        ? { transform: `translateX(${swipeX}px)` }
        : undefined),
  };

  return (
    <div className="pointer-events-none fixed right-4 top-12 z-[95] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col">
      <div
        ref={cardRef}
        data-notification-toast
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleCardClick}
        className={clsx(
          "notice-surface origin-pointer pointer-events-auto w-full rounded-2xl p-4",
          entering && "animate-pop-in",
          exiting && "notification-toast-exit-right",
          !exiting && swipeX === 0 && "cursor-pointer"
        )}
        style={{ ...cardStyle, touchAction: "pan-y" }}
      >
        {active.banner ? (
          <div className="mb-3">
            <NotificationBannerView media={active.banner} category={active.category} />
          </div>
        ) : null}

        <div className="flex items-start gap-3">
          {!active.banner ? (
            <NotificationIconView
              media={active.icon}
              category={active.category}
              className="h-10 w-10 shrink-0 rounded-xl"
            />
          ) : null}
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
            onClick={(event) => {
              event.stopPropagation();
              startExit();
            }}
            aria-label="关闭通知"
            className="shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {active.isProgress ? (
          <div className="mt-3 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-primary/10">
              {typeof active.progressPercent === "number" ? (
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${Math.max(0, Math.min(100, active.progressPercent))}%` }}
                />
              ) : (
                <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
              )}
            </div>
            {typeof active.progressPercent === "number" ? (
              <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
                {Math.floor(active.progressPercent)}%
              </span>
            ) : null}
          </div>
        ) : null}

        {hasAction ? (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                handleAction();
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              {actionLabel}
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
