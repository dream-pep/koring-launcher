//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { AnimatePresence, MotionConfig, m } from "motion/react";
import {
  Inbox,
  Trash2,
  ChevronDown,
  ExternalLink,
  Pin,
  ArrowDown,
  Loader2,
  CheckCircle2,
  ChevronRight,
} from "lucide-react";
import { useTaskStore } from "@/stores/taskStore";
import { useTaskPanelStore } from "@/stores/taskPanelStore";
import { useUpdateStore } from "@/stores/updateStore";
import {
  useNotificationStore,
  sortCenterNotifications,
  type NotificationRecord,
} from "@/stores/notificationStore";
import {
  NOTIFICATION_CATEGORY_LABELS,
  NotificationBannerView,
  NotificationIconView,
} from "@/components/notifications/presets";
import { runNotificationAction } from "@/lib/notification-actions";
import { refreshNotifications } from "@/lib/refresh-notifications";
import { useRouteStore } from "@/stores/routeStore";
import { useA11yStore } from "@/stores/a11yStore";
import { useConfigStore } from "@/stores/configStore";
import { useConfirmDialogStore } from "@/stores/confirmDialogStore";
import { Button } from "@/components/ui/button";
import { FadeText } from "@/components/ui/fade-text";
import { TaskCard } from "./TaskCard";
import type { Task } from "@/types/task";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";

// 退场动画时长（与 duration 保持一致）
const EXIT_DURATION = 220;

// 与 index.css 的 --ease-spring-soft / --ease-ios 保持一致，供 motion 复用
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN: [number, number, number, number] = [0.4, 0, 1, 1];

// 列表项：进入时上浮淡入，退出时向右滑出；布局变化（如清空后补位）用 position 动画
const itemTransition = {
  duration: 0.26,
  ease: EASE_OUT,
  layout: { duration: 0.22, ease: EASE_OUT },
};

const exitTransition = { duration: 0.16, ease: EASE_IN };

// 分区/空态整体进出场
const blockTransition = { duration: 0.22, ease: EASE_OUT };

/** 面板里的分区（进行中 / 已暂停 / 通知 …）共用的进出场与布局动画 */
const SECTION_MOTION = {
  layout: "position" as const,
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8, transition: exitTransition },
  transition: blockTransition,
  className: "flex flex-col gap-2.5",
};

// 通知中心下拉刷新
const PULL_REFRESH_THRESHOLD = 56;
const PULL_REFRESH_MAX = 96;
const PULL_REFRESH_HOLD = 52;

// 分区标题（右侧可带数量徽标）
function SectionHeader({
  title,
  tone = "muted",
  count,
}: {
  title: string;
  tone?: "muted" | "amber";
  count?: number;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <h3
        className={clsx(
          "text-[11px] font-semibold uppercase tracking-wider",
          tone === "amber" ? "text-amber-500/70" : "text-foreground/30",
        )}
      >
        {title}
      </h3>
      {count !== undefined && count > 0 && (
        <span className="rounded-full bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground/50">
          {count}
        </span>
      )}
    </div>
  );
}

/**
 * 列表项进出场包装：
 * - 新条目（新通知 / 新任务）从下方轻微上浮淡入
 * - 清空 / 移除时向右滑出淡出（AnimatePresence 负责保留 DOM 直到退出完成）
 * - layout="position" 让剩余条目在补位时平滑移动，而不是瞬间跳一格
 */
function AnimatedItem({ children, index = 0 }: { children: ReactNode; index?: number }) {
  return (
    <m.div
      layout="position"
      initial={{ opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 26, scale: 0.98, transition: exitTransition }}
      transition={{ ...itemTransition, delay: Math.min(index * 0.03, 0.15) }}
    >
      {children}
    </m.div>
  );
}

/**
 * 任务行：memo 后只有自身任务对象换了引用才重渲染。
 * 进度推送时只有那一个任务变化，其余行（以及它们 layout 动画的布局测量）全部跳过。
 * layoutKey 汇总了会改变行高/排列的字段：它一变，所有行照旧一起重渲染，
 * 保证补位时剩余条目仍能做 position 平滑动画。
 */
const TaskItem = memo(function TaskItem({
  task,
  index,
}: {
  task: Task;
  index: number;
  /** 只参与 memo 的浅比较，不在渲染中使用 */
  layoutKey: string;
}) {
  return (
    <AnimatedItem index={index}>
      <TaskCard task={task} surface="glass" />
    </AnimatedItem>
  );
});

/** 面板未挂载时使用的空任务列表（固定引用，任务进度推送不会唤醒已关闭的面板） */
const NO_TASKS: Task[] = [];

/** 会影响任务行高度或分组的字段（日志条数只计到日志区被 max-height 封顶为止） */
function taskLayoutKey(tasks: Task[]): string {
  return tasks
    .map((t) => {
      const progressLine = t.progress && (t.progress.stage || t.progress.total > 0) ? t.progress.stage || "#" : "";
      return `${t.id}:${t.status}:${t.xmclPath ? 1 : 0}:${progressLine}:${Math.min(t.logs.length, 12)}`;
    })
    .join("|");
}

// 系统通知卡片（通知 v2）
// - 有长文本时：点击卡片在「简介 ⇄ 长文本」之间切换（用 .fade-text 的原地文字动画）
// - 可删除的通知：左滑（鼠标/触摸）达到阈值即删除，类似 Apple 通知中心
function NoticeRow({ notice }: { notice: NotificationRecord }) {
  const removeNotice = useNotificationStore((s) => s.remove);
  const markRead = useNotificationStore((s) => s.markRead);
  const reduceMotion = useA11yStore((s) => s.reduceMotion);

  const hasLongText = Boolean(notice.content && notice.content !== notice.summary);
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(false);
  const offsetRef = useRef(0);
  const startRef = useRef<{ x: number; y: number; horizontal: boolean } | null>(null);
  const movedRef = useRef(false);
  const deleteTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
    },
    []
  );

  const setOffsetValue = (value: number) => {
    offsetRef.current = value;
    setOffset(value);
  };

  const removeBySwipe = () => {
    if (removing) return;
    setRemoving(true);
    setOffsetValue(-440);
    deleteTimerRef.current = window.setTimeout(
      () => removeNotice(notice.id),
      reduceMotion ? 0 : 180
    );
  };

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!notice.isDeletable || removing) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) return;
    startRef.current = { x: event.clientX, y: event.clientY, horizontal: false };
    movedRef.current = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 指针捕获失败不影响后续逻辑 */
    }
  };

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = startRef.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        startRef.current = null;
        return;
      }
      start.horizontal = true;
      setDragging(true);
    }
    movedRef.current = true;
    setOffsetValue(Math.min(0, Math.max(dx, -440)));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = startRef.current;
    startRef.current = null;
    setDragging(false);
    if (!start?.horizontal) {
      setOffsetValue(0);
      return;
    }
    movedRef.current = true;
    if (offsetRef.current <= -72) {
      removeBySwipe();
    } else {
      setOffsetValue(0);
    }
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const cancelDrag = () => {
    startRef.current = null;
    setDragging(false);
    setOffsetValue(0);
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) return;
    if (!hasLongText) return;
    markRead(notice.id);
    setExpanded((value) => !value);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!hasLongText) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    markRead(notice.id);
    setExpanded((value) => !value);
  };

  const displayedText = expanded && hasLongText ? notice.content ?? "" : notice.summary;

  return (
    <div className="relative overflow-hidden rounded-[14px]" style={{ touchAction: "pan-y" }}>
      {notice.isDeletable ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-end gap-1 bg-red-500 px-3 text-[11px] font-medium text-white"
          style={{ opacity: Math.min(1, Math.abs(offset) / 60) }}
        >
          <Trash2 className="h-3.5 w-3.5" /> 删除
        </div>
      ) : null}

      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={cancelDrag}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role={hasLongText ? "button" : undefined}
        tabIndex={hasLongText ? 0 : undefined}
        aria-expanded={hasLongText ? expanded : undefined}
        className={clsx(
          // 静止时卡片与外层容器同半径；滑动/回弹中靠外层 overflow-hidden 统一裁剪，
          // 卡片自身不再带圆角，否则左边缘上下两个角会和裁剪区错位。
          "notice-surface px-3.5 py-2.5",
          offset === 0 && "rounded-[14px]",
          hasLongText && "cursor-pointer",
          !dragging && "transition-transform duration-200 ease-out"
        )}
        style={{ transform: `translateX(${offset}px)` }}
      >
        {notice.banner ? (
          <div className="mb-2">
            <NotificationBannerView media={notice.banner} category={notice.category} />
          </div>
        ) : null}
        <div className="flex items-start gap-2">
          {!notice.banner ? (
            <NotificationIconView
              media={notice.icon}
              category={notice.category}
              className="h-7 w-7 shrink-0 rounded-lg"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {notice.isPinned ? (
                <Pin className="h-3 w-3 shrink-0 text-amber-500" />
              ) : null}
              <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                {notice.title}
              </p>
              <span className="shrink-0 text-[10px] text-muted-foreground/40">
                {new Date(notice.notifiedAt).toLocaleDateString("zh-CN")}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground/60">
              <span>{NOTIFICATION_CATEGORY_LABELS[notice.category]}</span>
              {!notice.read ? <span className="text-primary/70">未读</span> : null}
            </div>
            {displayedText ? (
              <div
                className={clsx(
                  "mt-1 break-all text-[12px] leading-relaxed text-muted-foreground/80",
                  expanded && hasLongText ? "whitespace-pre-wrap" : "line-clamp-2"
                )}
              >
                <FadeText value={displayedText} />
              </div>
            ) : null}
            {notice.isProgress ? (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-primary/10">
                  {typeof notice.progressPercent === "number" ? (
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300"
                      style={{
                        width: `${Math.max(0, Math.min(100, notice.progressPercent))}%`,
                      }}
                    />
                  ) : (
                    <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
                  )}
                </div>
                {typeof notice.progressPercent === "number" ? (
                  <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
                    {Math.floor(notice.progressPercent)}%
                  </span>
                ) : null}
              </div>
            ) : null}
            {notice.action || notice.localAction ? (
              <button
                type="button"
                onClick={() => {
                  markRead(notice.id);
                  if (notice.localAction) notice.localAction.onClick();
                  else runNotificationAction(notice.action);
                }}
                className="mt-1.5 inline-flex cursor-pointer items-center gap-1 text-[11px] text-primary hover:underline"
              >
                <ExternalLink className="w-3 h-3" />
                {notice.localAction?.label ??
                  (notice.action?.type === "link" ? "查看详情" : "前往")}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** 圆形进度条（更新下载） */
function CircularProgress({ percent }: { percent: number }) {
  const size = 36;
  const strokeWidth = 3;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <div className="relative h-9 w-9 shrink-0">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90 text-primary">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="opacity-15"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[9px] font-semibold tabular-nums text-foreground/70">
        {Math.round(clamped)}
      </span>
    </div>
  );
}

/**
 * 更新下载进度（后台下载时也显示在通知中心）：
 * 左侧圆形进度条，右侧「正在下载更新」+ 版本 / 百分比。
 *
 * 去重：更新全生命周期已由 UpdateNotificationBridge 推成同一条通知
 * （local:update:<version>）进入通知中心，通知行自带标题/摘要/真实进度/
 * 动作按钮。通知行已在中心时不再渲染这张下载卡，避免两张更新卡重复；
 * 通知行被用户删掉、或还没收进中心（横幅阶段）时，这张卡照常兜底显示。
 */
function UpdateDownloadNotice() {
  const downloading = useUpdateStore((s) => s.downloading);
  const installed = useUpdateStore((s) => s.installed);
  const progress = useUpdateStore((s) => s.progress);
  const update = useUpdateStore((s) => s.update);
  const updateNoticeInCenter = useNotificationStore((s) =>
    s.items.some(
      (item) => item.id.startsWith("local:update:") && item.entered && !item.deleted,
    ),
  );

  if (!downloading && !installed) return null;
  if (updateNoticeInCenter) return null;

  const percent = installed ? 100 : Math.max(0, Math.min(100, progress?.percent ?? 0));
  return (
    <div className="flex flex-col gap-2.5">
      <SectionHeader title="下载任务" count={1} />
      <button
        type="button"
        onClick={() => useRouteStore.getState().navigate("update")}
        className="notice-surface flex items-center gap-3 rounded-[14px] px-3.5 py-2.5 text-left transition-colors hover:bg-foreground/[0.03]"
        aria-label="打开更新页"
      >
        {installed ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
            <CheckCircle2 className="h-4 w-4" />
          </span>
        ) : (
          <CircularProgress percent={percent} />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-foreground">
            {installed ? "更新已下载" : "正在下载更新"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {update?.version ? `v${update.version} · ` : ""}
            {installed ? "点击前往安装" : `${percent.toFixed(0)}%`}
          </p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
      </button>
    </div>
  );
}

/**
 * 任务面板：Windows 通知中心式右侧浮层。
 * 内容优先级：进行中的任务 → 通知（统一 v2 结构）→ 历史任务（默认折叠）。
 * 软件内部的 toast 也写入同一个 notificationStore（category=touse），不再有第二套样式。
 * - 无遮罩，点击面板外部或按 Esc 关闭
 * - 打开时从右侧滑入，关闭时滑出后再卸载
 * - 新条目入场动画；清空通知 / 历史任务时条目滑出后再消失
 */
export function TaskPanel() {
  const open = useTaskPanelStore((s) => s.open);
  const closePanel = useTaskPanelStore((s) => s.closePanel);
  const reduceMotion = useA11yStore((s) => s.reduceMotion);

  const clearHistory = useTaskStore((s) => s.clearHistory);

  const notificationRecords = useNotificationStore((s) => s.items);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const systemNotices = sortCenterNotifications(
    notificationRecords.filter((item) => item.entered && !item.deleted),
  );
  const updateDownloading = useUpdateStore((s) => s.downloading);
  const updateInstalled = useUpdateStore((s) => s.installed);

  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  // 只在面板挂载（打开或正在滑出）期间订阅任务列表；收起后进度推送不再让面板重渲染
  const tasks = useTaskStore((s) => (mounted ? s.tasks : NO_TASKS));
  const [visible, setVisible] = useState(false);
  // 历史任务记录默认折叠；每次打开面板都回到折叠态
  const [historyOpen, setHistoryOpen] = useState(false);

  // 下拉刷新（在滚动到顶部时继续向下拉）
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const pullDistanceRef = useRef(0);
  const [pulling, setPulling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const pullStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  // 收起面板时清理未完成的下拉手势，避免下次打开残留下拉距离
  useEffect(() => {
    if (open) return;
    pullStartRef.current = null;
    setPulling(false);
    if (!refreshingRef.current) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  }, [open]);

  // 页面发生跳转（navigate / goBack / 通知里的页面或功能跳转）时，自动收起侧边通知中心。
  useEffect(() => {
    return useRouteStore.subscribe((state, prev) => {
      if (state.current !== prev.current && useTaskPanelStore.getState().open) {
        useTaskPanelStore.getState().closePanel();
      }
    });
  }, []);

  // 挂载 / 进出场动画：打开时等两帧（确保初始位移已绘制）再滑入；关闭时先滑出再卸载
  useEffect(() => {
    if (open) {
      setMounted(true);
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    if (!mounted) return;
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), EXIT_DURATION);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  // 每次重新打开面板，历史任务恢复到默认折叠
  useEffect(() => {
    if (open) setHistoryOpen(false);
  }, [open]);

  // 打开通知中心即视为看到：未读标记自动消除；新进入中心的通知也会立即标记已读。
  useEffect(() => {
    if (!open) return;
    if (notificationRecords.some((item) => !item.deleted && !item.read)) {
      markAllRead();
    }
  }, [open, notificationRecords, markAllRead]);

  // 历史任务被清空后复位折叠态，避免下次出现历史记录时自动展开
  const hasCompletedTasks = tasks.some(
    (t) =>
      t.status === "completed" ||
      t.status === "failed" ||
      t.status === "cancelled" ||
      t.status === "interrupted",
  );
  useEffect(() => {
    if (!hasCompletedTasks) setHistoryOpen(false);
  }, [hasCompletedTasks]);

  // 关闭交互：点击面板外部 / 按 Esc
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      // 面板内部点击不关闭
      if (panelRef.current?.contains(target)) return;
      // 顶栏任务按钮由自身 toggle 处理，避免「关闭 → 再次打开」的竞态
      if (target.closest("[data-task-panel-trigger]")) return;
      closePanel();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, closePanel]);

  // 清空：历史任务（进行中 / 已暂停 / 通知保留）。
  // 条目会先播放滑出动画，AnimatePresence 播完后才真正从视图移除。
  const handleClearAll = useCallback(() => {
    if (useConfigStore.getState().config.ui.skipNonEssentialWarnings) {
      clearHistory();
      return;
    }
    useConfirmDialogStore.getState().openDialog({
      title: "清空历史任务？",
      description: "只会移除已结束的任务记录，不会影响正在进行的任务和通知。",
      confirmLabel: "清空",
      onConfirm: () => clearHistory(),
    });
  }, [clearHistory]);

  const startPull = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (refreshingRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const el = scrollRef.current;
    if (!el || el.scrollTop > 0) return;
    pullStartRef.current = { x: event.clientX, y: event.clientY, active: false };
  };

  const movePull = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pullStartRef.current;
    if (!start || refreshingRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop > 0) {
      pullStartRef.current = null;
      setPulling(false);
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }
    const dy = event.clientY - start.y;
    const dx = event.clientX - start.x;
    if (!start.active) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
        pullStartRef.current = null;
        return;
      }
      start.active = true;
      setPulling(true);
    }
    const distance = Math.min(PULL_REFRESH_MAX, Math.max(0, dy * 0.5));
    pullDistanceRef.current = distance;
    setPullDistance(distance);
  };

  const finishPull = () => {
    const start = pullStartRef.current;
    pullStartRef.current = null;
    setPulling(false);
    if (!start?.active) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    if (refreshingRef.current || pullDistanceRef.current < PULL_REFRESH_THRESHOLD) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }

    refreshingRef.current = true;
    setRefreshing(true);
    pullDistanceRef.current = PULL_REFRESH_HOLD;
    setPullDistance(PULL_REFRESH_HOLD);
    void refreshNotifications()
      .catch(() => undefined)
      .finally(() => {
        refreshingRef.current = false;
        setRefreshing(false);
        pullDistanceRef.current = 0;
        setPullDistance(0);
      });
  };

  const cancelPull = () => {
    pullStartRef.current = null;
    setPulling(false);
    if (refreshingRef.current) return;
    pullDistanceRef.current = 0;
    setPullDistance(0);
  };

  // 在滚动区域外松开指针也能正确结束下拉（全局 pointerup 兜底）
  useEffect(() => {
    const handleUp = () => {
      if (pullStartRef.current) finishPull();
    };
    const handleCancel = () => {
      if (pullStartRef.current) cancelPull();
    };
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
    return () => {
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScrollClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  if (!mounted) return null;

  // 任务分组
  const activeTasks = tasks.filter((t) => t.status === "pending" || t.status === "running");
  const pausedTasks = tasks.filter((t) => t.status === "paused");
  const completedTasks = tasks.filter(
    (t) =>
      t.status === "completed" ||
      t.status === "failed" ||
      t.status === "cancelled" ||
      t.status === "interrupted",
  );

  const layoutKey = taskLayoutKey(tasks);

  const hasClearable = completedTasks.length > 0;
  const isEmpty =
    activeTasks.length === 0 &&
    pausedTasks.length === 0 &&
    systemNotices.length === 0 &&
    !updateDownloading &&
    !updateInstalled &&
    completedTasks.length === 0;

  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "never"}>
      <div
        ref={panelRef}
        role="region"
        aria-label="通知中心"
        className={clsx(
          // 圆角卡片浮起：四周留出间距，不贴边
          "fixed right-4 top-[52px] bottom-4 w-[440px] max-w-[calc(100vw-2rem)] z-[90] flex flex-col overflow-hidden",
          "rounded-2xl",
          // 与启动游戏按钮一致的模糊磨砂背景（blur 值很小，配合 will-change 不拖慢动画）
          "bg-background/60 backdrop-blur-[5px]",
          "border border-[color:var(--titlebar-border)]",
          "shadow-lg shadow-black/5 dark:shadow-black/20",
          // 提升为独立合成层，保证 transform 动画走 GPU 合成
          "will-change-transform",
          "transition-transform duration-[220ms] ease-spring-soft",
          visible ? "translate-x-0" : "translate-x-full",
        )}
      >
        {/* 面板头部：固定不滚动 */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[color:var(--titlebar-border)] px-4">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-[13px] font-semibold text-foreground/80">通知中心</h2>
            <AnimatePresence initial={false}>
              {activeTasks.length > 0 && (
                <m.span
                  key="active-badge"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={blockTransition}
                  className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-primary"
                >
                  {activeTasks.length} 进行中
                </m.span>
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence initial={false}>
            {hasClearable && (
              <m.div
                key="clear"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={blockTransition}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearAll}
                  title="清空历史任务"
                  className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="w-3 h-3" />
                  清空
                </Button>
              </m.div>
            )}
          </AnimatePresence>
        </header>

        {/* 内容区：所有分区块统一走 AnimatePresence，条目退出动画播完再移除 */}
        <div
          ref={scrollRef}
          className="relative flex-1 overflow-y-auto scroll-area"
          style={{ overscrollBehavior: "contain" }}
          onPointerDown={startPull}
          onPointerMove={movePull}
          onPointerUp={finishPull}
          onPointerCancel={cancelPull}
          onClickCapture={handleScrollClickCapture}
        >
          {/* 下拉刷新提示：height 由下拉距离驱动，松手过阈值后进入刷新态 */}
          <div
            className={clsx(
              "flex items-center justify-center gap-1.5 overflow-hidden text-[11px] text-muted-foreground",
              !pulling && "transition-[height] duration-200 ease-out"
            )}
            style={{ height: pullDistance }}
            aria-hidden={pullDistance === 0 && !refreshing}
          >
            {refreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowDown
                className="h-3.5 w-3.5 transition-transform duration-200"
                style={{
                  transform: pullDistance >= PULL_REFRESH_THRESHOLD ? "rotate(180deg)" : undefined,
                }}
              />
            )}
            <span>
              {refreshing
                ? "正在刷新…"
                : pullDistance >= PULL_REFRESH_THRESHOLD
                  ? "松开刷新"
                  : "下拉刷新"}
            </span>
          </div>
          <div className="px-4 py-4">
            <div className="flex flex-col gap-5">
              <UpdateDownloadNotice />
              <AnimatePresence initial={false}>
                {/* 1. 进行中的任务（最高优先级） */}
                {activeTasks.length > 0 && (
                  <m.section key="active" {...SECTION_MOTION}>
                    <SectionHeader title="进行中" count={activeTasks.length} />
                    <AnimatePresence initial={false}>
                      {activeTasks.map((t, i) => (
                        <TaskItem key={t.id} task={t} index={i} layoutKey={layoutKey} />
                      ))}
                    </AnimatePresence>
                  </m.section>
                )}

                {/* 已暂停 */}
                {pausedTasks.length > 0 && (
                  <m.section key="paused" {...SECTION_MOTION}>
                    <SectionHeader title="已暂停" tone="amber" count={pausedTasks.length} />
                    <AnimatePresence initial={false}>
                      {pausedTasks.map((t, i) => (
                        <TaskItem key={t.id} task={t} index={i} layoutKey={layoutKey} />
                      ))}
                    </AnimatePresence>
                  </m.section>
                )}

                {/* 2. 系统通知（服务端下发的全局公告） */}
                {systemNotices.length > 0 && (
                  <m.section key="notices" {...SECTION_MOTION}>
                    <SectionHeader title="通知" count={systemNotices.length} />
                    <AnimatePresence initial={false}>
                      {systemNotices.map((n, i) => (
                        <AnimatedItem key={n.id} index={i}>
                          <NoticeRow notice={n} />
                        </AnimatedItem>
                      ))}
                    </AnimatePresence>
                  </m.section>
                )}

                {/* 3. 历史任务（最低优先级，默认折叠） */}
                {completedTasks.length > 0 && (
                  <m.section key="history" {...SECTION_MOTION}>
                    <button
                      type="button"
                      onClick={() => setHistoryOpen((v) => !v)}
                      aria-expanded={historyOpen}
                      className="group flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <ChevronDown
                          className={clsx(
                            "w-3 h-3 shrink-0 text-muted-foreground/50 transition-transform duration-200 ease-spring-soft",
                            historyOpen && "rotate-180",
                          )}
                        />
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground/30">
                          历史任务
                        </h3>
                        <span className="rounded-full bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground/50">
                          {completedTasks.length}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground/30 transition-colors group-hover:text-muted-foreground/60">
                        {historyOpen ? "收起" : "展开"}
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {historyOpen && (
                        <m.div
                          key="history-list"
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={blockTransition}
                          className="flex flex-col gap-2.5"
                        >
                          <AnimatePresence initial={false}>
                            {completedTasks.map((t, i) => (
                              <TaskItem key={t.id} task={t} index={i} layoutKey={layoutKey} />
                            ))}
                          </AnimatePresence>
                        </m.div>
                      )}
                    </AnimatePresence>
                  </m.section>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* 空态：绝对居中，避免与正在退场的分区叠在一起造成高度跳动 */}
          <AnimatePresence initial={false}>
            {isEmpty && (
              <m.div
                key="empty"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={blockTransition}
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-muted-foreground"
              >
                <Inbox className="w-10 h-10 mb-3 opacity-30" />
                <p className="text-sm">暂无内容</p>
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
