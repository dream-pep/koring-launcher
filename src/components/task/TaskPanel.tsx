//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import {
  cloneElement,
  createContext,
  isValidElement,
  memo,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import clsx from "clsx";
import { AnimatePresence, MotionConfig, m } from "motion/react";
import {
  Inbox,
  Trash2,
  ExternalLink,
  Pin,
  ArrowDown,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Download,
  Package,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  Sparkles,
  UserRound,
  CheckCheck,
  X,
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
  NotificationBannerView,
  NotificationIconView,
} from "@/components/notifications/presets";
import { runNotificationAction } from "@/lib/notification-actions";
import { formatNotificationTime } from "@/lib/format-notification-time";
import {
  ProgressRing,
  StaticStatusIcon,
  type ProgressTone,
} from "@/components/notifications/progress-ring";
import { refreshNotifications } from "@/lib/refresh-notifications";
import { useRouteStore } from "@/stores/routeStore";
import { useA11yStore } from "@/stores/a11yStore";
import { useConfigStore } from "@/stores/configStore";
import { useConfirmDialogStore } from "@/stores/confirmDialogStore";
import { Button } from "@/components/ui/button";
import { FadeText } from "@/components/ui/fade-text";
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


// 通知中心下拉刷新
const PULL_REFRESH_THRESHOLD = 56;
const PULL_REFRESH_MAX = 96;
const PULL_REFRESH_HOLD = 52;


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
 * 卡内动作按钮：统一用 shadcn Button（ui/button），小号 xs。
 * 主动作 default（实心主色）、中性 secondary、危险 destructive（淡红）。
 */
function CardActionButton({
  label,
  onClick,
  tone = "primary",
  icon,
}: {
  label: string;
  onClick: () => void;
  tone?: "primary" | "neutral" | "danger";
  icon?: ReactNode;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant={tone === "primary" ? "default" : tone === "danger" ? "destructive" : "secondary"}
      onClick={onClick}
      className="cursor-pointer"
    >
      {icon}
      {label}
    </Button>
  );
}

interface SwipeAction {
  key: string;
  label: string;
  icon: typeof Check;
  tone: "neutral" | "danger" | "primary" | "amber";
  onClick: () => void;
}

/** 同一时间只允许一张卡处于左滑露出状态（iOS 通知中心行为） */
const SwipeOpenContext = createContext<{
  openId: string | null;
  setOpenId: (id: string | null) => void;
}>({ openId: null, setOpenId: () => undefined });

/** 左滑操作块宽度：克制的窄块（iOS 比例），不要又宽又高喧宾夺主 */
const SWIPE_ACTION_WIDTH = 54;
/** 操作按钮之间的间距 */
const SWIPE_ACTION_GAP = 8;
/** 卡片右边缘与第一个操作按钮之间的间隙：露出时不要贴着卡片 */
const SWIPE_CARD_GAP = 10;
/** 滑过卡宽这个比例松手 = 滑到底，直接执行删除（仅可删除项） */
const FULL_SWIPE_RATIO = 0.55;

/**
 * 左滑操作块用 shadcn Button 承载，表面是与卡片同一套磨砂玻璃
 * （index.css 的 .swipe-glass-*：半透明色调 + backdrop blur）：
 * 已读中性玻璃、移除红色玻璃、主动作主色玻璃、暂停琥珀玻璃。
 * variant 用 ghost 只借按钮的交互/焦点样式，背景由玻璃类给；
 * 滑到底拉伸时类不变，玻璃质感保持。
 */
const SWIPE_TONE_CLASS: Record<SwipeAction["tone"], string> = {
  neutral: "swipe-glass swipe-glass-neutral",
  danger: "swipe-glass swipe-glass-danger",
  primary: "swipe-glass swipe-glass-primary",
  amber: "swipe-glass swipe-glass-amber",
};

/**
 * iOS 式左滑行：左滑露出右侧独立的圆角操作按钮块（跟手拖动、松手吸附），
 * 可删除项滑到底（>55% 卡宽）松手直接删除，危险按钮随滑动拉伸填满露出区。
 * 进行中任务不设 fullSwipe，滑到底只停在露出操作状态，防误触取消。
 * 鼠标/触摸都可用；横向意图判定避免与纵向滚动、下拉刷新冲突；
 * 已露出时点击卡片先收回（不触发卡内动作）。
 */
function SwipeRow({
  id,
  actions,
  onFullSwipe,
  children,
}: {
  id: string;
  actions: SwipeAction[];
  /** 滑到底直接执行的删除/移除；不传则滑到底只露出操作 */
  onFullSwipe?: () => void;
  children: ReactNode;
}) {
  const { openId, setOpenId } = useContext(SwipeOpenContext);
  const reduceMotion = useA11yStore((s) => s.reduceMotion);
  const open = openId === id;
  // 露出宽度含卡片与第一个按钮之间的间隙：吸附停住时两者不贴着；
  // 滑过露出宽度后危险按钮拉伸，间隙保持不变（见下方 stretch 计算）
  const revealWidth =
    actions.length > 0
      ? SWIPE_CARD_GAP +
        actions.length * SWIPE_ACTION_WIDTH +
        (actions.length - 1) * SWIPE_ACTION_GAP
      : 0;

  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(false);
  const offsetRef = useRef(0);
  const widthRef = useRef(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{
    x: number;
    y: number;
    startOffset: number;
    horizontal: boolean;
  } | null>(null);
  const movedRef = useRef(false);
  const removeTimerRef = useRef<number | null>(null);

  const setOffsetValue = useCallback((value: number) => {
    offsetRef.current = value;
    setOffset(value);
  }, []);

  const close = useCallback(() => {
    setOffsetValue(0);
    if (openId === id) setOpenId(null);
  }, [id, openId, setOpenId, setOffsetValue]);

  // 别的卡被滑开时，自己收回；动作集合变化（如已读后少一个按钮）时贴合新宽度
  useEffect(() => {
    if (dragging || removing) return;
    if (open) setOffsetValue(-revealWidth);
    else if (offsetRef.current !== 0) setOffsetValue(0);
  }, [open, revealWidth, dragging, removing, setOffsetValue]);

  useEffect(
    () => () => {
      if (removeTimerRef.current !== null) window.clearTimeout(removeTimerRef.current);
    },
    [],
  );

  const runFullSwipe = () => {
    if (!onFullSwipe || removing) return;
    setRemoving(true);
    setOffsetValue(-Math.max(widthRef.current, revealWidth));
    removeTimerRef.current = window.setTimeout(onFullSwipe, reduceMotion ? 0 : 190);
  };

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (actions.length === 0 || removing) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) return;
    widthRef.current = wrapRef.current?.clientWidth ?? 0;
    startRef.current = {
      x: event.clientX,
      y: event.clientY,
      startOffset: offsetRef.current,
      horizontal: false,
    };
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
    const max = onFullSwipe ? Math.max(widthRef.current, revealWidth) : revealWidth + 24;
    setOffsetValue(Math.min(0, Math.max(start.startOffset + dx, -max)));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = startRef.current;
    startRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (!start?.horizontal) return;
    const magnitude = Math.abs(offsetRef.current);
    if (onFullSwipe && widthRef.current > 0 && magnitude >= widthRef.current * FULL_SWIPE_RATIO) {
      runFullSwipe();
    } else if (magnitude > revealWidth / 2) {
      setOffsetValue(-revealWidth);
      setOpenId(id);
    } else {
      close();
    }
  };

  const cancelDrag = () => {
    startRef.current = null;
    setDragging(false);
    if (open) setOffsetValue(-revealWidth);
    else setOffsetValue(0);
  };

  // 已露出时点击卡片先收回；拖动后的 click 一律吞掉，避免误触卡内动作/展开
  const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-swipe-action]")) return;
    if (movedRef.current) {
      movedRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  const magnitude = Math.abs(offset);
  // 滑过露出宽度后，最右侧（危险）按钮拉伸填满多露出的区域（iOS 清除按钮行为）
  const stretch = onFullSwipe ? Math.max(0, magnitude - revealWidth) : 0;

  // 滑动 transform 必须加在卡片元素自身（notice-surface 所在元素），
  // 不能加在外层包裹 div：祖先 transform 会让子元素的 backdrop-filter
  // 失效，卡片磨砂玻璃就没了。原版通知卡也是 transform 与
  // notice-surface 同元素。静止（offset=0）时不写 transform。
  const cardStyle: CSSProperties = {
    transform: offset !== 0 ? `translateX(${offset}px)` : undefined,
    transition:
      !dragging && !reduceMotion ? "transform 200ms ease-out" : undefined,
  };
  const card = isValidElement(children)
    ? cloneElement(children as ReactElement<{ style?: CSSProperties }>, {
        style: {
          ...(children as ReactElement<{ style?: CSSProperties }>).props.style,
          ...cardStyle,
        },
      })
    : children;

  return (
    // 行本身不做 overflow 裁切：左滑时卡片可以溢出列表（滑进列表左右
    // padding 区，像 iOS），横向裁切交给外层滚动区（贴面板内壁）+
    // 面板 overflow-hidden，卡片左端在面板边缘被裁、不会伸到面板外。
    <div
      ref={wrapRef}
      className="relative"
      style={{ touchAction: "pan-y" }}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={cancelDrag}
      onClickCapture={handleClickCapture}
    >
      {actions.length > 0 && magnitude > 0 ? (
        <div className="absolute inset-y-0 right-0 flex" style={{ gap: SWIPE_ACTION_GAP }}>
          {actions.map((action, index) => {
            const isLast = index === actions.length - 1;
            const Icon = action.icon;
            return (
              <Button
                key={action.key}
                type="button"
                size="xs"
                variant="ghost"
                data-swipe-action
                aria-label={action.label}
                onFocus={() => {
                  if (!removing) {
                    setOffsetValue(-revealWidth);
                    setOpenId(id);
                  }
                }}
                onClick={() => {
                  if (action.tone === "danger" && onFullSwipe) runFullSwipe();
                  else {
                    action.onClick();
                    close();
                  }
                }}
                className={clsx(
                  "h-full cursor-pointer flex-col gap-0.5 rounded-[14px] px-0 text-[11px]",
                  SWIPE_TONE_CLASS[action.tone],
                )}
                style={
                  action.tone === "danger"
                    ? {
                        // 红色磨砂饱和度高，视觉上比中性块大一圈：在 54px
                        // 槽位内四边内缩 2px（宽 50px、上下各留 2px），
                        // 与已读块视觉等大；可点区域仍约 50px 宽。
                        width: SWIPE_ACTION_WIDTH - 4 + (isLast ? stretch : 0),
                        margin: "2px",
                        height: "calc(100% - 4px)",
                      }
                    : {
                        width: SWIPE_ACTION_WIDTH + (isLast ? stretch : 0),
                      }
                }
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="whitespace-nowrap">{action.label}</span>
              </Button>
            );
          })}
        </div>
      ) : null}
      {card}
    </div>
  );
}

/**
 * 任务行（与通知同款卡片样式）：memo 后只有自身任务对象换了引用才重渲染。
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
      <TaskNoticeRow task={task} />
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
// - iOS 式左滑：露出「已读」「移除」按钮块；可删除项滑到底直接移除。
//   打开面板不再自动全部已读，未读靠左滑已读、点击卡片或头部「全部已读」消除。
function NoticeRow({ notice }: { notice: NotificationRecord }) {
  const removeNotice = useNotificationStore((s) => s.remove);
  const markRead = useNotificationStore((s) => s.markRead);

  const hasLongText = Boolean(notice.content && notice.content !== notice.summary);
  const [expanded, setExpanded] = useState(false);

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select")) return;
    markRead(notice.id);
    if (hasLongText) setExpanded((value) => !value);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    markRead(notice.id);
    if (hasLongText) setExpanded((value) => !value);
  };

  const displayedText = expanded && hasLongText ? notice.content ?? "" : notice.summary;

  const swipeActions: SwipeAction[] = [];
  if (!notice.read) {
    swipeActions.push({
      key: "read",
      label: "已读",
      icon: CheckCheck,
      tone: "neutral",
      onClick: () => markRead(notice.id),
    });
  }
  if (notice.isDeletable) {
    swipeActions.push({
      key: "remove",
      label: "移除",
      icon: Trash2,
      tone: "danger",
      onClick: () => removeNotice(notice.id),
    });
  }

  return (
    <SwipeRow
      id={`notice:${notice.id}`}
      actions={swipeActions}
      onFullSwipe={notice.isDeletable ? () => removeNotice(notice.id) : undefined}
    >
      <div
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role="button"
        tabIndex={0}
        aria-expanded={hasLongText ? expanded : undefined}
        className="notice-surface cursor-pointer rounded-[14px] px-3.5 py-2.5"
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
              progressPercent={notice.isProgress ? notice.progressPercent ?? null : undefined}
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
              {!notice.read ? (
                <span className="shrink-0 text-[10px] font-medium text-primary">未读</span>
              ) : null}
              <span className="shrink-0 text-[10px] text-muted-foreground/40">
                {formatNotificationTime(notice.notifiedAt)}
              </span>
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
              <div className="mt-2">
                <CardActionButton
                  label={
                    notice.localAction?.label ??
                    (notice.action?.type === "link" ? "查看详情" : "前往")
                  }
                  icon={<ExternalLink className="size-3" />}
                  onClick={() => {
                    markRead(notice.id);
                    if (notice.localAction) notice.localAction.onClick();
                    else runNotificationAction(notice.action);
                  }}
                />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </SwipeRow>
  );
}

/** 任务状态文案（摘要行文字表达，不再用徽标） */
const TASK_STATUS_LABELS: Record<Task["status"], string> = {
  pending: "等待中",
  running: "运行中",
  paused: "已暂停",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
  interrupted: "已中断",
};

function taskIcon(task: Task): { Icon: typeof Check; tone: ProgressTone } {
  switch (task.status) {
    case "completed":
      return { Icon: Check, tone: "emerald" };
    case "failed":
      return { Icon: AlertCircle, tone: "red" };
    case "cancelled":
      return { Icon: Ban, tone: "muted" };
    case "interrupted":
      return { Icon: AlertTriangle, tone: "amber" };
    case "paused":
      return { Icon: Pause, tone: "amber" };
    case "pending":
      return { Icon: Clock, tone: "muted" };
    default:
      break;
  }
  const byType: Record<Task["type"], typeof Check> = {
    install: Package,
    download: Download,
    update: RefreshCw,
    launch: Rocket,
    auth: UserRound,
    sync: RefreshCw,
    custom: Sparkles,
  };
  return { Icon: byType[task.type] ?? Sparkles, tone: "primary" };
}

function formatLogTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * 任务卡片（通知中心内）：与通知卡同一套样式——notice-surface、左侧图标、
 * 标题 + 日期、摘要/状态行、真实进度条、shadcn 按钮动作，左滑露出操作块。
 * 状态用摘要行文字 + 图标颜色表达，不再堆状态/xmcl 徽标。
 * 功能与原 TaskCard 一致：暂停/继续/取消/重试/移除、日志展开
 * （alwaysShowInstallDetails 配置照常生效）。
 */
function TaskNoticeRow({ task }: { task: Task }) {
  const alwaysShowDetails = useConfigStore(
    (s) => s.config.advanced.alwaysShowInstallDetails === true,
  );
  const [expanded, setExpanded] = useState(alwaysShowDetails);
  useEffect(() => {
    if (alwaysShowDetails) setExpanded(true);
  }, [alwaysShowDetails]);
  const cancelTask = useTaskStore((s) => s.cancelTask);
  const pauseTask = useTaskStore((s) => s.pauseTask);
  const resumeTask = useTaskStore((s) => s.resumeTask);
  const removeTask = useTaskStore((s) => s.removeTask);
  const retryTask = useTaskStore((s) => s.retryTask);
  const hasExecutor = useTaskStore(
    (s) => s.localExecutors.has(task.id) || Boolean(task.executorName),
  );

  const isRunning = task.status === "running";
  const isPending = task.status === "pending";
  const isPaused = task.status === "paused";
  const isFinished =
    task.status === "completed" ||
    task.status === "failed" ||
    task.status === "cancelled" ||
    task.status === "interrupted";
  const canCancel = isRunning || isPending || isPaused;
  const canRetry = (task.status === "failed" || task.status === "interrupted") && hasExecutor;
  const hasLogs = task.logs.length > 0;
  const progressPct =
    task.progress && task.progress.total > 0
      ? Math.max(0, Math.min(100, (task.progress.current / task.progress.total) * 100))
      : undefined;
  const { Icon, tone: iconTone } = taskIcon(task);
  const time = task.finishedAt ?? task.startedAt ?? task.createdAt;

  const summaryParts = [
    TASK_STATUS_LABELS[task.status],
    task.description,
    (isRunning || isPending || isPaused) && task.progress?.stage
      ? task.progress.stage
      : undefined,
    (isRunning || isPending || isPaused) && task.progress && task.progress.total > 0
      ? `${task.progress.current}/${task.progress.total}`
      : undefined,
  ].filter(Boolean);

  // 卡内动作（shadcn 按钮）：进行中任务的常用控制直接可见；「移除」只放左滑
  const actions: Array<{
    label: string;
    onClick: () => void;
    tone: "primary" | "neutral" | "danger";
  }> = [];
  if (isRunning && task.pauseSupported !== false)
    actions.push({ label: "暂停", onClick: () => pauseTask(task.id), tone: "neutral" });
  if (isPaused)
    actions.push({ label: "继续", onClick: () => resumeTask(task.id), tone: "primary" });
  if (canRetry)
    actions.push({ label: "重试", onClick: () => retryTask(task.id), tone: "primary" });
  if (canCancel)
    actions.push({ label: "取消", onClick: () => cancelTask(task.id), tone: "danger" });
  if (hasLogs)
    actions.push({
      label: expanded ? "收起日志" : "查看日志",
      onClick: () => setExpanded((v) => !v),
      tone: "neutral",
    });

  // 左滑动作（iOS 式按钮块）：已结束任务「重试/移除」（滑到底直接移除）；
  // 进行中/已暂停「暂停/继续 + 取消」，不设滑到底，防误触取消。
  const swipeActions: SwipeAction[] = [];
  if (isRunning && task.pauseSupported !== false)
    swipeActions.push({
      key: "pause",
      label: "暂停",
      icon: Pause,
      tone: "amber",
      onClick: () => pauseTask(task.id),
    });
  if (isPaused)
    swipeActions.push({
      key: "resume",
      label: "继续",
      icon: Play,
      tone: "primary",
      onClick: () => resumeTask(task.id),
    });
  if (canRetry)
    swipeActions.push({
      key: "retry",
      label: "重试",
      icon: RefreshCw,
      tone: "primary",
      onClick: () => retryTask(task.id),
    });
  if (canCancel)
    swipeActions.push({
      key: "cancel",
      label: "取消",
      icon: X,
      tone: "danger",
      onClick: () => cancelTask(task.id),
    });
  if (isFinished)
    swipeActions.push({
      key: "remove",
      label: "移除",
      icon: Trash2,
      tone: "danger",
      onClick: () => removeTask(task.id),
    });

  return (
    <SwipeRow
      id={`task:${task.id}`}
      actions={swipeActions}
      onFullSwipe={isFinished ? () => removeTask(task.id) : undefined}
    >
    <div className="notice-surface overflow-hidden rounded-[14px] px-3.5 py-2.5">
      <div className="flex items-start gap-2">
        {/* 带进度的任务不放 logo 图标，直接圆圈加载进度（与更新卡一致）；
            已结束任务保持静态状态图标 */}
        {isFinished ? (
          <StaticStatusIcon Icon={Icon} tone={iconTone} className="h-7 w-7 rounded-lg" />
        ) : (
          <ProgressRing
            percent={progressPct}
            tone={isPaused ? "amber" : isPending ? "muted" : "primary"}
            centerIcon={isPaused ? Pause : undefined}
            className="h-7 w-7"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
              {task.title}
            </p>
            <span className="shrink-0 text-[10px] text-muted-foreground/40">
              {formatNotificationTime(time)}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 break-all text-[12px] leading-relaxed text-muted-foreground/80">
            <FadeText value={summaryParts.join(" · ")} />
          </p>
          {(isRunning || isPending || isPaused) && (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-primary/10">
                {progressPct !== undefined ? (
                  <div
                    className={clsx(
                      "h-full rounded-full transition-[width] duration-300",
                      isPaused ? "bg-amber-500" : "bg-primary",
                    )}
                    style={{ width: `${progressPct}%` }}
                  />
                ) : (
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
                )}
              </div>
              {progressPct !== undefined ? (
                <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
                  {Math.floor(progressPct)}%
                </span>
              ) : null}
            </div>
          )}
          {actions.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {actions.map((action) => (
                <CardActionButton
                  key={action.label}
                  label={action.label}
                  tone={action.tone}
                  onClick={action.onClick}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {hasLogs && (
        <div
          className={clsx(
            "grid transition-[grid-template-rows,opacity] duration-300 ease-spring-soft",
            expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="overflow-hidden">
            <div className="mt-2 max-h-[200px] overflow-y-auto rounded-lg bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.03]">
              {task.logs.map((log, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 py-0.5 font-mono text-[11px] leading-tight"
                >
                  <span className="shrink-0 tabular-nums text-muted-foreground/50">
                    {formatLogTime(log.time)}
                  </span>
                  <span
                    className={clsx(
                      "shrink-0",
                      log.level === "error"
                        ? "text-red-500"
                        : log.level === "warn"
                          ? "text-amber-500"
                          : "text-muted-foreground",
                    )}
                  >
                    {log.level === "error" ? "ERR" : log.level === "warn" ? "WRN" : "INF"}
                  </span>
                  <span className="break-all text-foreground/80">{log.message}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
    </SwipeRow>
  );
}

/**
 * 更新下载兜底卡（与通知卡同款样式）：更新通知行已在中心时不渲染（去重，
 * 见上一轮方案 a）；通知行被删或还没收进中心（横幅阶段）时兜底显示，
 * 作为混排列表里的一张普通卡，不再是独立分区。
 */
function UpdateDownloadRow() {
  const installed = useUpdateStore((s) => s.installed);
  const progress = useUpdateStore((s) => s.progress);
  const update = useUpdateStore((s) => s.update);
  const percent = installed ? 100 : Math.max(0, Math.min(100, progress?.percent ?? 0));
  return (
    <div className="notice-surface rounded-[14px] px-3.5 py-2.5">
      <div className="flex items-start gap-2">
        {/* 圆圈加载进度：弧随下载百分比走；下载完成满圈绿色打勾 */}
        <ProgressRing
          percent={percent}
          tone={installed ? "emerald" : "primary"}
          centerIcon={installed ? Check : undefined}
          className="h-7 w-7"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-foreground">
            {installed ? "更新已下载" : "正在下载更新"}
            {update?.version ? ` v${update.version}` : ""}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground/80">
            {installed ? "下载完成，点击前往安装。" : `正在后台下载更新 · ${Math.floor(percent)}%`}
          </p>
          {!installed && (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-primary/10">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
                {Math.floor(percent)}%
              </span>
            </div>
          )}
          <div className="mt-2">
            <CardActionButton
              label={installed ? "前往安装" : "查看进度"}
              icon={<ExternalLink className="size-3" />}
              onClick={() => useRouteStore.getState().navigate("update")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}


/**
 * 任务面板：Windows 通知中心式右侧浮层。
 * 任务与通知同款卡片样式、混排在同一个列表：置顶通知与进行中/已暂停
 * 任务优先，其余任务（含历史）与过往通知按时间倒序混排，不再分区。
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

  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  // 只在面板挂载（打开或正在滑出）期间订阅任务列表；收起后进度推送不再让面板重渲染
  const tasks = useTaskStore((s) => (mounted ? s.tasks : NO_TASKS));
  const [visible, setVisible] = useState(false);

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

  // 打开面板不再自动全部已读（否则左滑「已读」无事可做）：未读靠左滑已读、
  // 点击卡片或头部「全部已读」消除，顶栏角标随之减少。
  useEffect(() => {
    if (!open) setOpenSwipeId(null);
  }, [open]);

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

  const activeTasks = tasks.filter((t) => t.status === "pending" || t.status === "running");
  const completedTasks = tasks.filter(
    (t) =>
      t.status === "completed" ||
      t.status === "failed" ||
      t.status === "cancelled" ||
      t.status === "interrupted",
  );
  const unreadCount = systemNotices.filter((item) => !item.read).length;
  const layoutKey = taskLayoutKey(tasks);
  const hasClearable = completedTasks.length > 0;

  // 更新下载兜底卡去重：更新通知行已在中心时不重复显示（见 UpdateDownloadRow）
  const updateNoticeInCenter = systemNotices.some((item) =>
    item.id.startsWith("local:update:"),
  );
  const showUpdateRow = (updateDownloading || updateInstalled) && !updateNoticeInCenter;

  // 任务与通知混排：置顶通知、进行中/已暂停任务（含更新下载兜底卡）优先，
  // 其余任务与过往通知按时间倒序混在同一个列表里一起展示。
  type CenterEntry =
    | { kind: "task"; key: string; time: number; priority: boolean; task: Task }
    | { kind: "notice"; key: string; time: number; priority: boolean; notice: NotificationRecord }
    | { kind: "update"; key: string; time: number; priority: boolean };
  const centerEntries: CenterEntry[] = [
    ...(showUpdateRow
      ? [{ kind: "update" as const, key: "update-download", time: Date.now(), priority: true }]
      : []),
    ...tasks.map((task) => ({
      kind: "task" as const,
      key: `task:${task.id}`,
      time: task.finishedAt ?? task.startedAt ?? task.createdAt,
      priority:
        task.status === "pending" || task.status === "running" || task.status === "paused",
      task,
    })),
    ...systemNotices.map((notice) => ({
      kind: "notice" as const,
      key: `notice:${notice.id}`,
      time: notice.notifiedAt,
      priority: notice.isPinned,
      notice,
    })),
  ].sort((a, b) => Number(b.priority) - Number(a.priority) || b.time - a.time);

  const isEmpty = centerEntries.length === 0;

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
          // 磨砂面板：背景 45% + blur 18px，壁纸透进来模糊，卡片再叠一层半透明才有玻璃感
          "bg-background/45 backdrop-blur-[18px] backdrop-saturate-150",
          "border border-[color:var(--titlebar-border)]",
          "shadow-lg shadow-black/5 dark:shadow-black/20",
          // 静止时不留 transform/will-change：祖先常驻 transform 会
          // 压住子卡片的 backdrop-filter，磨砂玻璃出不来
          "transition-transform duration-[220ms] ease-spring-soft",
          visible ? undefined : "translate-x-full",
        )}
      >
        {/* 面板头部：固定不滚动 */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[color:var(--titlebar-border)] px-4">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-[13px] font-semibold text-foreground/80">通知中心</h2>
            <AnimatePresence initial={false}>
              {unreadCount > 0 && (
                <m.span
                  key="unread-count"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={blockTransition}
                  className="text-[11px] tabular-nums text-muted-foreground"
                >
                  {unreadCount}未读
                </m.span>
              )}
              {activeTasks.length > 0 && (
                <m.span
                  key="active-count"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={blockTransition}
                  className="text-[11px] tabular-nums text-muted-foreground"
                >
                  {activeTasks.length}进行中
                </m.span>
              )}
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-1">
          <AnimatePresence initial={false}>
            {unreadCount > 0 && (
              <m.div
                key="all-read"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={blockTransition}
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={markAllRead}
                  title="全部标为已读"
                  aria-label="全部标为已读"
                  className="cursor-pointer text-muted-foreground hover:text-foreground"
                >
                  <CheckCheck className="size-4" />
                </Button>
              </m.div>
            )}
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
                  size="icon-sm"
                  onClick={handleClearAll}
                  title="清空历史任务"
                  aria-label="清空历史任务"
                  className="cursor-pointer text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </Button>
              </m.div>
            )}
          </AnimatePresence>
          </div>
        </header>

        {/* 内容区：所有分区块统一走 AnimatePresence，条目退出动画播完再移除 */}
        {/* overflow-x-hidden：横向裁切边界贴面板内壁——左滑卡片可溢出
            列表 padding，但不出通知中心，也不产生横向滚动条 */}
        <div
          ref={scrollRef}
          className="relative flex-1 overflow-x-hidden overflow-y-auto scroll-area"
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
            <SwipeOpenContext.Provider
              value={{ openId: openSwipeId, setOpenId: setOpenSwipeId }}
            >
            <div className="flex flex-col gap-2.5">
              <AnimatePresence initial={false}>
                {centerEntries.map((entry, i) =>
                  entry.kind === "task" ? (
                    <TaskItem
                      key={entry.key}
                      task={entry.task}
                      index={i}
                      layoutKey={layoutKey}
                    />
                  ) : (
                    <AnimatedItem key={entry.key} index={i}>
                      {entry.kind === "update" ? (
                        <UpdateDownloadRow />
                      ) : (
                        <NoticeRow notice={entry.notice} />
                      )}
                    </AnimatedItem>
                  ),
                )}
              </AnimatePresence>
            </div>
            </SwipeOpenContext.Provider>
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
