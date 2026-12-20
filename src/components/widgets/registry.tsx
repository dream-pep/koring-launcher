import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  CalendarDays,
  Clock3,
  ExternalLink,
  Gamepad2,
  History,
  LayoutGrid,
  ListChecks,
  RefreshCw,
  ShieldCheck,
  Timer,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { WidgetSize } from "@/api/config";
import type { Task } from "@/types/task";
import { useRouteStore } from "@/stores/routeStore";
import { useTaskPanelStore } from "@/stores/taskPanelStore";
import { useUpdateStore } from "@/stores/updateStore";
import { WidgetDataBoundary, WidgetFrame } from "./WidgetFrame";
import type { WidgetDataScope, WidgetDataSnapshot } from "./data-api";

export interface WidgetComponentProps {
  instanceId: string;
  size: WidgetSize;
  /** 开发者预置的假数据；存在时小组件直接以样貌预览，不读取真实数据。 */
  previewData?: WidgetDataSnapshot;
}

export interface WidgetDefinition {
  id: string;
  name: string;
  /** 用途说明：告诉用户它显示什么，不描述实现 */
  description: string;
  size: WidgetSize;
  icon: LucideIcon;
  scopes: WidgetDataScope[];
  /** 对外注册的快速功能，最多显示两个。 */
  quickActions?: WidgetQuickAction[];
  previewData: WidgetDataSnapshot;
  component: ComponentType<WidgetComponentProps>;
}

export interface WidgetQuickAction {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
}

function formatPlaytime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 分钟";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "不足 1 分钟";
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days} 天 ${hours % 24} 小时`;
  }
  return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

function WidgetHeading({
  icon: Icon,
  children,
  extra,
}: {
  icon: LucideIcon;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
        <Icon className="h-4 w-4" />
        <span>{children}</span>
      </div>
      {extra}
    </div>
  );
}

function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center text-center text-[13px] leading-relaxed text-muted-foreground/70">
      {children}
    </div>
  );
}

/**
 * 按整分钟刷新的当前时间：时钟、日历只显示到分钟，没必要每秒重渲染。
 * 每次都重新计算到下一个整分钟的延时（不用 setInterval），休眠唤醒或定时器漂移后也会自动对齐。
 */
function useMinuteNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      const current = new Date();
      // 多等 50ms，确保触发时已经跨过整分钟边界
      const delay = 60_000 - (current.getSeconds() * 1000 + current.getMilliseconds()) + 50;
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, delay);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

function ClockWidget() {
  const now = useMinuteNow();

  return (
    <WidgetFrame className="border-0 bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 p-4 text-white shadow-lg shadow-indigo-950/20">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-white/75">
        <Clock3 className="h-4 w-4" />
        <span>{now.toLocaleDateString("zh-CN", { weekday: "long" })}</span>
      </div>
      <div className="flex flex-1 flex-col justify-center">
        <p className="text-[clamp(2rem,4vw,3rem)] font-semibold leading-none tracking-[-0.06em] text-white tabular-nums">
          {now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
        </p>
        <p className="mt-2 text-[12.5px] text-white/75">
          {now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" })}
        </p>
      </div>
    </WidgetFrame>
  );
}

function CalendarWidget() {
  const now = useMinuteNow();

  return (
    <WidgetFrame className="border-0 bg-card shadow-md shadow-black/[0.08] dark:shadow-black/25">
      <div className="-mx-4 -mt-4 flex items-center justify-between rounded-t-[19px] bg-rose-500 px-4 py-2.5 text-white">
        <span className="text-[12px] font-semibold tracking-wide">
          {now.toLocaleDateString("zh-CN", { year: "numeric", month: "long" })}
        </span>
        <CalendarDays className="h-4 w-4 opacity-90" />
      </div>
      <div className="flex flex-1 items-center gap-3 py-2">
        <p className="text-[clamp(2.5rem,4vw,3rem)] font-semibold leading-none tracking-[-0.07em] text-rose-500 tabular-nums">
          {now.getDate()}
        </p>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-foreground">
            {now.toLocaleDateString("zh-CN", { weekday: "long" })}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
            今天
          </p>
        </div>
      </div>
    </WidgetFrame>
  );
}

function relativeLastPlayed(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "暂无记录";
  const minutes = Math.floor(Math.max(0, Date.now() - timestamp) / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function RecentPlayWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="最近游玩"
      scopes={["instance.list"]}
      previewData={previewData}
    >
      {(data) => {
        const recent = data.instanceSummary?.recent ?? [];
        return (
          <WidgetFrame className="border-0 bg-gradient-to-br from-sky-500/15 via-card to-indigo-500/15 shadow-md shadow-sky-950/[0.06] dark:from-sky-500/20 dark:via-card dark:to-indigo-500/20">
            <WidgetHeading
              icon={History}
              extra={
                <span className="text-[11px] text-muted-foreground/75">
                  最近游玩
                </span>
              }
            >
              我的游戏
            </WidgetHeading>
            {recent.length > 0 ? (
              <div className="flex flex-1 flex-col justify-center">
                {recent.slice(0, 2).map((instance, index) => (
                  <div
                    key={instance.name}
                    className={`flex min-w-0 items-center gap-2.5 py-1.5 ${
                      index > 0 ? "border-t border-border/40 dark:border-white/[0.08]" : ""
                    }`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-sm">
                      <Gamepad2 className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-foreground">
                        {instance.displayName}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                        Minecraft {instance.minecraft || "未知版本"}
                        {instance.loader ? ` · ${instance.loader}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {relativeLastPlayed(instance.lastPlayed)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyHint>启动过的实例会显示在这里。</EmptyHint>
            )}
          </WidgetFrame>
        );
      }}
    </WidgetDataBoundary>
  );
}

function PlaytimeWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="游玩时长"
      scopes={["instance.playtime"]}
      previewData={previewData}
    >
      {(data) => (
        <WidgetFrame>
          <WidgetHeading icon={Timer}>总游玩时长</WidgetHeading>
          <div className="flex flex-1 flex-col justify-center">
            <p className="text-[28px] font-semibold leading-tight tracking-tight text-foreground">
              {formatPlaytime(data.playtimeSummary?.totalMs ?? 0)}
            </p>
            <p className="mt-1.5 truncate text-[13px] text-muted-foreground">
              {data.playtimeSummary?.instances[0]
                ? `最常玩：${data.playtimeSummary.instances[0].displayName}`
                : "还没有游玩记录"}
            </p>
          </div>
        </WidgetFrame>
      )}
    </WidgetDataBoundary>
  );
}

function CurrentInstanceWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="当前实例"
      scopes={["instance.current"]}
      previewData={previewData}
    >
      {(data) => {
        const instance = data.currentInstance;
        return (
          <WidgetFrame>
            <WidgetHeading icon={Gamepad2}>当前实例</WidgetHeading>
            {instance ? (
              <div className="flex flex-1 flex-col justify-center">
                <p className="truncate text-[26px] font-semibold tracking-tight text-foreground">
                  {instance.displayName}
                </p>
                <p className="mt-1.5 truncate text-[13.5px] text-muted-foreground">
                  Minecraft {instance.minecraft}
                  {instance.loader ? ` · ${instance.loader}` : " · 原版"}
                </p>
              </div>
            ) : (
              <EmptyHint>还没有选择要启动的实例。</EmptyHint>
            )}
          </WidgetFrame>
        );
      }}
    </WidgetDataBoundary>
  );
}

function InstanceOverviewWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="实例概览"
      scopes={["instance.list", "instance.playtime"]}
      previewData={previewData}
    >
      {(data) => {
        const summary = data.instanceSummary;
        const recent = summary?.recent ?? [];
        return (
          <WidgetFrame>
            <WidgetHeading
              icon={LayoutGrid}
              extra={
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11.5px] font-medium text-primary">
                  {summary?.total ?? 0} 个实例
                </span>
              }
            >
              实例概览
            </WidgetHeading>
            <div className="flex flex-1 flex-col justify-between">
              <div className="space-y-1.5">
                {recent.length > 0 ? (
                  recent.slice(0, 3).map((instance) => (
                    <div key={instance.name} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[14px] text-foreground/85">
                        {instance.displayName}
                      </span>
                      <span className="shrink-0 text-[12px] text-muted-foreground/70">
                        {instance.minecraft}
                      </span>
                    </div>
                  ))
                ) : (
                  <EmptyHint>还没有可以展示的实例。</EmptyHint>
                )}
              </div>
              <p className="border-t border-border/30 pt-2 text-[12.5px] text-muted-foreground dark:border-white/[0.06]">
                累计游玩 {formatPlaytime(data.playtimeSummary?.totalMs ?? 0)}
              </p>
            </div>
          </WidgetFrame>
        );
      }}
    </WidgetDataBoundary>
  );
}

const taskStatusLabel: Record<Task["status"], string> = {
  pending: "等待中",
  running: "进行中",
  paused: "已暂停",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
  interrupted: "已中断",
};

function TaskWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="任务动态"
      scopes={["task.activity"]}
      previewData={previewData}
    >
      {(data) => {
        const task = data.activeTasks?.items[0];
        return (
          <WidgetFrame>
            <WidgetHeading
              icon={ListChecks}
              extra={
                <span className="text-[12.5px] text-muted-foreground/70">
                  {(data.activeTasks?.active ?? 0) + (data.activeTasks?.paused ?? 0)} 个任务
                </span>
              }
            >
              任务动态
            </WidgetHeading>
            {task ? (
              <div className="flex flex-1 flex-col justify-center">
                <p className="truncate text-[18px] font-medium text-foreground">{task.title}</p>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  {taskStatusLabel[task.status]}
                  {task.progressPercent !== null ? ` · ${task.progressPercent}%` : ""}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/[0.08] dark:bg-white/[0.1]">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${task.progressPercent ?? 8}%` }}
                  />
                </div>
              </div>
            ) : (
              <EmptyHint>当前没有进行中的任务。</EmptyHint>
            )}
          </WidgetFrame>
        );
      }}
    </WidgetDataBoundary>
  );
}

function GameAccountWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="游戏账户"
      scopes={["account.minecraft"]}
      previewData={previewData}
    >
      {(data) => (
        <WidgetFrame>
          <WidgetHeading icon={UserRound}>游戏账户</WidgetHeading>
          {data.gameAccount ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-2">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-lg font-semibold text-primary">
                {data.gameAccount.username.slice(0, 1).toUpperCase()}
              </span>
              <p className="max-w-full truncate text-[18px] font-medium text-foreground">
                {data.gameAccount.username}
              </p>
            </div>
          ) : (
            <EmptyHint>还没有登录游戏账户。</EmptyHint>
          )}
        </WidgetFrame>
      )}
    </WidgetDataBoundary>
  );
}

function updateDescription(data: WidgetDataSnapshot): string {
  const status = data.launcherStatus;
  if (!status) return "";
  switch (status.updateState) {
    case "checking":
      return "正在检查更新…";
    case "available":
      return status.updateVersion ? `发现新版本 ${status.updateVersion}` : "发现新版本";
    case "downloading":
      return `正在下载更新 ${Math.round(status.updatePercent)}%`;
    case "paused":
      return "更新下载已暂停";
    case "downloaded":
      return "更新已下载，等待安装";
    case "installing":
      return "正在安装更新…";
    case "error":
      return "更新检查失败";
    default:
      return "已是最新版本";
  }
}

function LauncherStatusWidget({ instanceId, previewData }: WidgetComponentProps) {
  return (
    <WidgetDataBoundary
      instanceId={instanceId}
      widgetName="启动器状态"
      scopes={["launcher.status"]}
      previewData={previewData}
    >
      {(data) => (
        <WidgetFrame>
          <WidgetHeading icon={ShieldCheck}>启动器状态</WidgetHeading>
          <div className="flex flex-1 items-center justify-between gap-3">
            <p className="text-[22px] font-semibold tracking-tight text-foreground">
              v{data.launcherStatus?.version || "—"}
            </p>
            <p className="max-w-[55%] text-right text-[13.5px] leading-snug text-muted-foreground">
              {updateDescription(data)}
            </p>
          </div>
        </WidgetFrame>
      )}
    </WidgetDataBoundary>
  );
}

const WIDGET_PREVIEW_DATA: WidgetDataSnapshot = {
  currentInstance: {
    name: "example-instance",
    displayName: "湖畔生存",
    minecraft: "1.21.4",
    loader: "Fabric 0.16.10",
    playtimeMs: 9_200_000,
    lastPlayed: 0,
    description: "湖畔生存整合包",
  },
  playtimeSummary: {
    totalMs: 12_600_000,
    instances: [
      {
        name: "example-instance",
        displayName: "湖畔生存",
        minecraft: "1.21.4",
        loader: "Fabric 0.16.10",
        playtimeMs: 9_200_000,
        lastPlayed: 0,
      },
    ],
  },
  instanceSummary: {
    total: 3,
    recent: [
      {
        name: "example-instance",
        displayName: "湖畔生存",
        minecraft: "1.21.4",
        loader: "Fabric 0.16.10",
        playtimeMs: 9_200_000,
        lastPlayed: Date.now() - 3_600_000,
      },
      {
        name: "example-vanilla",
        displayName: "原版冒险",
        minecraft: "1.21.4",
        loader: "",
        playtimeMs: 2_400_000,
        lastPlayed: Date.now() - 86_400_000,
      },
      {
        name: "example-modded",
        displayName: "机械工坊",
        minecraft: "1.20.1",
        loader: "Forge 47.2.0",
        playtimeMs: 1_000_000,
        lastPlayed: Date.now() - 172_800_000,
      },
    ],
  },
  activeTasks: {
    active: 1,
    paused: 1,
    items: [
      {
        id: "preview-task",
        title: "正在下载整合包内容",
        type: "install",
        status: "running",
        progressPercent: 68,
      },
    ],
  },
  gameAccount: { username: "KoringPlayer" },
  launcherStatus: {
    version: "1.3.3",
    updateState: "available",
    updateVersion: "1.4.0",
    updatePercent: 0,
  },
};

const manageInstancesAction: WidgetQuickAction = {
  id: "manage-instances",
  label: "管理实例",
  icon: LayoutGrid,
  run: () => useRouteStore.getState().navigate("gallery"),
};

const openTaskCenterAction: WidgetQuickAction = {
  id: "open-task-center",
  label: "打开任务中心",
  icon: ListChecks,
  run: () => useTaskPanelStore.getState().openPanel(),
};

const openTaskQueueAction: WidgetQuickAction = {
  id: "open-task-queue",
  label: "查看全部任务",
  icon: History,
  run: () => useRouteStore.getState().navigate("task-queue"),
};

const checkUpdateAction: WidgetQuickAction = {
  id: "check-update",
  label: "检查更新",
  icon: RefreshCw,
  run: () => {
    void useUpdateStore.getState().check();
  },
};

const openUpdatePageAction: WidgetQuickAction = {
  id: "open-update-page",
  label: "打开更新页",
  icon: ExternalLink,
  run: () => useRouteStore.getState().navigate("update"),
};

const openAccountSettingsAction: WidgetQuickAction = {
  id: "open-account-settings",
  label: "账户设置",
  icon: UserRound,
  run: () => {
    useRouteStore.getState().setSettingsSection("game-account");
    useRouteStore.getState().navigate("setting");
  },
};

export const WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "clock",
    name: "时钟",
    description: "用醒目的彩色时钟查看当前时间和星期。",
    size: "1x1",
    icon: Clock3,
    scopes: [],
    component: ClockWidget,
    previewData: WIDGET_PREVIEW_DATA,
  },
  {
    id: "calendar",
    name: "日历",
    description: "突出显示今天的日期、星期和月份。",
    size: "1x1",
    icon: CalendarDays,
    scopes: [],
    component: CalendarWidget,
    previewData: WIDGET_PREVIEW_DATA,
  },
  {
    id: "recent-play",
    name: "最近游玩",
    description: "快速浏览最近启动的实例及上次游玩时间。",
    size: "2x1",
    icon: History,
    scopes: ["instance.list"],
    component: RecentPlayWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [manageInstancesAction],
  },
  {
    id: "playtime",
    name: "游玩时长",
    description: "显示累计游玩时间和最常玩的实例。",
    size: "1x1",
    icon: Timer,
    scopes: ["instance.playtime"],
    component: PlaytimeWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [manageInstancesAction],
  },
  {
    id: "current-instance",
    name: "当前实例",
    description: "显示当前选中实例的版本与加载器。",
    size: "2x1",
    icon: Gamepad2,
    scopes: ["instance.current"],
    component: CurrentInstanceWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [manageInstancesAction],
  },
  {
    id: "task-activity",
    name: "任务动态",
    description: "显示正在运行或暂停的任务进度。",
    size: "2x1",
    icon: ListChecks,
    scopes: ["task.activity"],
    component: TaskWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [openTaskCenterAction, openTaskQueueAction],
  },
  {
    id: "launcher-status",
    name: "启动器状态",
    description: "显示启动器版本与更新状态。",
    size: "2x1",
    icon: ShieldCheck,
    scopes: ["launcher.status"],
    component: LauncherStatusWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [checkUpdateAction, openUpdatePageAction],
  },
  {
    id: "game-account",
    name: "游戏账户",
    description: "显示当前 Minecraft 游戏账户的名称。",
    size: "1x1",
    icon: UserRound,
    scopes: ["account.minecraft"],
    component: GameAccountWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [openAccountSettingsAction],
  },
  {
    id: "instance-overview",
    name: "实例概览",
    description: "显示实例数量、最近游玩的实例与累计游玩时间。",
    size: "2x2",
    icon: LayoutGrid,
    scopes: ["instance.list", "instance.playtime"],
    component: InstanceOverviewWidget,
    previewData: WIDGET_PREVIEW_DATA,
    quickActions: [manageInstancesAction],
  },
];

export const WIDGET_DEFINITION_BY_ID = new Map(
  WIDGET_DEFINITIONS.map((definition) => [definition.id, definition])
);
