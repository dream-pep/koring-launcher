import { useCallback, useEffect, useMemo, useRef } from "react";
import type { InstanceInfo, InstanceRuntime } from "@/api/instance";
import type { Task } from "@/types/task";
import type { UpdateConfig } from "@/api/config";
import { useAuthStore } from "@/stores/authStore";
import { useConfigStore } from "@/stores/configStore";
import { useInstanceStore } from "@/stores/instanceStore";
import { useTaskStore } from "@/stores/taskStore";
import { useWidgetConsentStore } from "./widget-consent-store";

/** 未申请 task.activity 的小组件使用的空任务列表（固定引用，不随任务推送变化） */
const NO_TASKS: Task[] = [];

export type WidgetDataScope =
  | "instance.current"
  | "instance.playtime"
  | "instance.list"
  | "task.activity"
  | "account.minecraft"
  | "launcher.status";

export const WIDGET_DATA_SCOPE_INFO: Record<
  WidgetDataScope,
  { label: string; description: string }
> = {
  "instance.current": {
    label: "当前实例",
    description: "用于在小组件里显示当前选中实例的名称、游戏版本与加载器。",
  },
  "instance.playtime": {
    label: "游玩时长",
    description: "用于在小组件里汇总各实例的游玩时长。",
  },
  "instance.list": {
    label: "实例概览",
    description: "用于在小组件里显示实例数量和最近游玩的实例。",
  },
  "task.activity": {
    label: "任务进度",
    description: "用于在小组件里显示正在运行或暂停的任务名称与进度。",
  },
  "account.minecraft": {
    label: "游戏账户",
    description: "用于在小组件里显示当前 Minecraft 游戏账户的名称。",
  },
  "launcher.status": {
    label: "启动器状态",
    description: "用于在小组件里显示启动器版本与更新状态。",
  },
};

export interface WidgetInstanceSummary {
  name: string;
  displayName: string;
  minecraft: string;
  loader: string;
  playtimeMs: number;
  lastPlayed: number;
}

export interface WidgetCurrentInstance extends WidgetInstanceSummary {
  description: string;
}

export interface WidgetTaskSummary {
  active: number;
  paused: number;
  items: Array<{
    id: string;
    title: string;
    type: Task["type"];
    status: Task["status"];
    progressPercent: number | null;
  }>;
}

export interface WidgetDataSnapshot {
  currentInstance?: WidgetCurrentInstance | null;
  playtimeSummary?: {
    totalMs: number;
    instances: WidgetInstanceSummary[];
  };
  instanceSummary?: {
    total: number;
    recent: WidgetInstanceSummary[];
  };
  activeTasks?: WidgetTaskSummary;
  gameAccount?: { username: string } | null;
  launcherStatus?: {
    version: string;
    updateState: string;
    updateVersion: string;
    updatePercent: number;
  };
}

interface WidgetDataSource {
  instances: InstanceInfo[];
  currentInstance: InstanceInfo | null;
  tasks: Task[];
  username: string | null;
  /** 未申请 launcher.status 时为 null */
  update: UpdateConfig | null;
  appVersion: string;
}

function loaderLabel(runtime: InstanceRuntime | undefined): string {
  if (!runtime) return "";
  const labels: string[] = [];
  if (runtime.fabricLoader) labels.push(`Fabric ${runtime.fabricLoader}`);
  if (runtime.quiltLoader) labels.push(`Quilt ${runtime.quiltLoader}`);
  if (runtime.forge) labels.push(`Forge ${runtime.forge}`);
  if (runtime.neoForged) labels.push(`NeoForge ${runtime.neoForged}`);
  if (runtime.optifine) labels.push(`OptiFine ${runtime.optifine}`);
  return labels.join(" + ");
}

function summarizeInstance(instance: InstanceInfo): WidgetInstanceSummary {
  return {
    name: instance.name,
    displayName: instance.config.name || instance.config.description || instance.name,
    minecraft: instance.config.runtime?.minecraft ?? "",
    loader: loaderLabel(instance.config.runtime),
    playtimeMs: Math.max(0, Number(instance.config.playtime) || 0),
    lastPlayed: Number(instance.config.lastPlayedDate) || 0,
  };
}

function buildWidgetData(
  source: WidgetDataSource,
  scopes: WidgetDataScope[]
): WidgetDataSnapshot {
  const wanted = new Set(scopes);
  const summaries = source.instances.map(summarizeInstance);
  const data: WidgetDataSnapshot = {};

  if (wanted.has("instance.current")) {
    data.currentInstance = source.currentInstance
      ? {
          ...summarizeInstance(source.currentInstance),
          description: source.currentInstance.config.description ?? "",
        }
      : null;
  }

  if (wanted.has("instance.playtime")) {
    const sorted = [...summaries].sort((a, b) => b.playtimeMs - a.playtimeMs);
    data.playtimeSummary = {
      totalMs: summaries.reduce((total, item) => total + item.playtimeMs, 0),
      instances: sorted.slice(0, 3),
    };
  }

  if (wanted.has("instance.list")) {
    data.instanceSummary = {
      total: summaries.length,
      recent: [...summaries]
        .sort((a, b) => b.lastPlayed - a.lastPlayed)
        .slice(0, 4),
    };
  }

  if (wanted.has("task.activity")) {
    const active = source.tasks.filter(
      (task) => task.status === "pending" || task.status === "running"
    );
    const paused = source.tasks.filter((task) => task.status === "paused");
    data.activeTasks = {
      active: active.length,
      paused: paused.length,
      items: [...active, ...paused].slice(0, 4).map((task) => {
        const progress = task.progress;
        return {
          id: task.id,
          title: task.title,
          type: task.type,
          status: task.status,
          progressPercent:
            progress && progress.total > 0
              ? Math.max(0, Math.min(100, Math.round((progress.current / progress.total) * 100)))
              : null,
        };
      }),
    };
  }

  if (wanted.has("account.minecraft")) {
    data.gameAccount = source.username ? { username: source.username } : null;
  }

  if (wanted.has("launcher.status")) {
    data.launcherStatus = {
      version: source.appVersion || "",
      updateState: source.update?.state || "idle",
      updateVersion: source.update?.version || "",
      updatePercent: Number(source.update?.percent) || 0,
    };
  }

  return data;
}

/**
 * 只读数据接口：只有对应小组件实例已经获得这些 scope 的授权时才返回快照。
 * 需要随数据实时刷新时使用 useWidgetData。
 */
export function readWidgetData(
  instanceId: string,
  scopes: WidgetDataScope[]
): WidgetDataSnapshot | null {
  const config = useConfigStore.getState().config;
  if (permissionStatus(config.widgets.permissions[instanceId], scopes) !== "granted") {
    return null;
  }
  return buildWidgetData(
    {
      instances: useInstanceStore.getState().instances,
      currentInstance: useInstanceStore.getState().currentInstance,
      tasks: useTaskStore.getState().tasks,
      username: useAuthStore.getState().user?.username ?? null,
      update: config.update,
      appVersion: config.appVersion,
    },
    scopes
  );
}

function permissionStatus(
  permission: { scopes: string[]; state: "granted" | "denied" } | undefined,
  scopes: WidgetDataScope[]
): "prompt" | "granted" | "denied" {
  if (scopes.length === 0) return "granted";
  if (!permission) return "prompt";
  if (permission.state === "denied") return "denied";
  return scopes.every((scope) => permission.scopes.includes(scope))
    ? "granted"
    : "prompt";
}

/** 打开授权弹窗并把用户选择写回该小组件实例的权限记录。 */
export async function requestWidgetAccess(
  instanceId: string,
  widgetName: string,
  scopes: WidgetDataScope[]
): Promise<boolean> {
  const granted = await useWidgetConsentStore.getState().requestConsent({
    instanceId,
    widgetName,
    scopes,
  });
  const stillExists = useConfigStore
    .getState()
    .config.widgets.items.some((item) => item.id === instanceId);
  if (stillExists) {
    const widgets = useConfigStore.getState().config.widgets;
    useConfigStore.getState().setWidgets({
      permissions: {
        ...widgets.permissions,
        [instanceId]: {
          scopes: [...new Set(scopes)],
          state: granted ? "granted" : "denied",
          decidedAt: Date.now(),
        },
      },
    });
  }
  return granted;
}

/**
 * 小组件读取数据的唯一入口：先确定授权状态，未授权时不返回数据。
 * 授权通过后随 store 更新自动重新计算快照。
 */
export function useWidgetData(
  instanceId: string,
  widgetName: string,
  scopes: WidgetDataScope[]
) {
  const permission = useConfigStore((s) => s.config.widgets.permissions[instanceId]);
  // 只订阅授权范围用得到的数据：任务进度、更新下载进度推送频繁，
  // 不需要它们的小组件（最近游玩、账户等）不应跟着一起重渲染。
  const wantsTasks = scopes.includes("task.activity");
  const wantsUpdate = scopes.includes("launcher.status");
  const instances = useInstanceStore((s) => s.instances);
  const currentInstance = useInstanceStore((s) => s.currentInstance);
  const tasks = useTaskStore((s) => (wantsTasks ? s.tasks : NO_TASKS));
  const user = useAuthStore((s) => s.user);
  const updateConfig = useConfigStore((s) => (wantsUpdate ? s.config.update : null));
  const appVersion = useConfigStore((s) => s.config.appVersion);

  const scopesKey = scopes.join("|");
  const status = permissionStatus(permission, scopes);
  const requestedRef = useRef<string | null>(null);

  const requestAccess = useCallback(async (): Promise<boolean> => {
    return requestWidgetAccess(instanceId, widgetName, scopes);
  }, [instanceId, widgetName, scopesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== "prompt") {
      requestedRef.current = null;
      return;
    }
    const key = `${instanceId}:${scopesKey}`;
    if (requestedRef.current === key) return;
    requestedRef.current = key;
    void requestAccess();
  }, [status, instanceId, scopesKey, requestAccess]);

  const data = useMemo(() => {
    if (status !== "granted") return null;
    return buildWidgetData(
      {
        instances,
        currentInstance,
        tasks,
        username: user?.username ?? null,
        update: updateConfig,
        appVersion,
      },
      scopes
    );
  }, [status, instances, currentInstance, tasks, user, updateConfig, appVersion, scopesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return { status, data, requestAccess };
}
