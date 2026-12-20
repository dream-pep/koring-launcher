//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import { memo, useEffect, useState } from "react";
import type { Task } from "@/types/task";
import { useTaskStore } from "@/stores/taskStore";
import { Button } from "@/components/ui/button";
import { Progress, ProgressValue } from "@/components/ui/progress";
import { FadeText } from "@/components/ui/fade-text";
import { useConfigStore } from "@/stores/configStore";
import {
  ChevronDown,
  X,
  Check,
  AlertCircle,
  Ban,
  RefreshCw,
  Pause,
  Play,
} from "lucide-react";

// 状态展示配置：覆盖 @xmcl/task 的 Idle/Running/Paused/Succeed/Failed/Cancelled
const statusConfig: Record<
  Task["status"],
  { label: string; color: string; icon: typeof Check; barColor: string }
> = {
  pending: { label: "等待中", color: "text-muted-foreground bg-muted/50", icon: RefreshCw, barColor: "bg-muted-foreground/30" },
  running: { label: "运行中", color: "text-foreground bg-foreground/10", icon: RefreshCw, barColor: "bg-primary" },
  paused: { label: "已暂停", color: "text-amber-600 dark:text-amber-400 bg-amber-500/10", icon: Pause, barColor: "bg-amber-500" },
  completed: { label: "已完成", color: "text-green-600 dark:text-green-400 bg-green-500/10", icon: Check, barColor: "bg-green-500" },
  failed: { label: "失败", color: "text-red-600 dark:text-red-400 bg-red-500/10", icon: AlertCircle, barColor: "bg-red-500" },
  cancelled: { label: "已取消", color: "text-muted-foreground bg-muted/50", icon: Ban, barColor: "bg-muted-foreground/30" },
  interrupted: { label: "已中断", color: "text-amber-600 dark:text-amber-400 bg-amber-500/10", icon: AlertCircle, barColor: "bg-amber-500" },
};

// @xmcl/task 状态徽标文案
const xmclStateLabels: Record<string, string> = {
  idle: "Idle",
  running: "Running",
  paused: "Paused",
  succeed: "Succeed",
  failed: "Failed",
  cancelled: "Cancelled",
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function logLevelColor(level: Task["logs"][number]["level"]): string {
  switch (level) {
    case "error": return "text-red-500";
    case "warn": return "text-amber-500";
    default: return "text-muted-foreground";
  }
}

interface TaskCardProps {
  task: Task;
  /** 表面样式：default 普通列表 / glass 通知面板（toast 同款背景） */
  surface?: "default" | "glass";
}

/**
 * 任务卡片。用 memo 包一层：任务列表里只有收到更新的那个任务对象会换引用
 * （taskStore 只替换变化的那一项），其它卡片在进度推送时直接跳过重渲染。
 */
export const TaskCard = memo(function TaskCard({ task, surface = "default" }: TaskCardProps) {
  const alwaysShowDetails = useConfigStore(
    (s) => s.config.advanced.alwaysShowInstallDetails === true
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
    (s) => s.localExecutors.has(task.id) || Boolean(task.executorName)
  );

  const sc = statusConfig[task.status];
  const isRunning = task.status === "running";
  const isPending = task.status === "pending";
  const isPaused = task.status === "paused";
  const isFinished =
    task.status === "completed" ||
    task.status === "failed" ||
    task.status === "cancelled" ||
    task.status === "interrupted";
  const canCancel = isRunning || isPending || isPaused;
  const canRetry =
    (task.status === "failed" || task.status === "interrupted") && hasExecutor;
  const hasLogs = task.logs.length > 0;
  const progressPct =
    task.progress && task.progress.total > 0
      ? Math.round((task.progress.current / task.progress.total) * 100)
      : undefined;

  return (
    <div
      className={
        surface === "glass"
          ? "notice-surface rounded-[14px] overflow-hidden"
          : "rounded-xl bg-muted/30 overflow-hidden"
      }
    >
      <div className="px-4 py-3">
        <div className="flex items-start gap-3">
          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <p className="text-sm font-medium text-foreground truncate">{task.title}</p>
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${sc.color}`}>
                <FadeText value={sc.label} />
              </span>
              {/* @xmcl/task 原始状态徽标 */}
              {task.xmclState && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium shrink-0 bg-primary/10 text-primary/80">
                  <FadeText value={xmclStateLabels[task.xmclState] ?? task.xmclState} />
                </span>
              )}
            </div>

            {task.description && (
              <p className="text-[12px] text-muted-foreground truncate mb-2">{task.description}</p>
            )}

            {/* @xmcl/task 任务路径（如 install.minecraft） */}
            {task.xmclPath && (
              <p className="text-[10px] font-mono text-primary/50 mb-1.5 truncate">{task.xmclPath}</p>
            )}

            {/* Progress */}
            {(isRunning || isPending || isPaused) && (
              <div className="mt-1">
                <Progress
                  value={progressPct ?? (isPending ? 0 : 0)}
                  className="gap-0"
                >
                  <ProgressValue className="text-[11px]" />
                </Progress>
                {task.progress && (task.progress.stage || task.progress.total > 0) && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {task.progress.stage}
                    {task.progress.total > 0 && (
                      <span className="ml-1 tabular-nums text-muted-foreground/70">
                        {task.progress.current}/{task.progress.total}
                      </span>
                    )}
                  </p>
                )}
              </div>
            )}

            {isFinished && task.finishedAt && (
              <p className="text-[11px] text-muted-foreground/50 mt-1">
                {new Date(task.finishedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 shrink-0">
            {isRunning && task.pauseSupported !== false && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => pauseTask(task.id)}
                className="h-6 w-6 text-muted-foreground hover:text-amber-500"
                title="暂停"
              >
                <Pause className="w-3.5 h-3.5" />
              </Button>
            )}
            {isPaused && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => resumeTask(task.id)}
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                title="继续"
              >
                <Play className="w-3.5 h-3.5" />
              </Button>
            )}
            {canCancel && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => cancelTask(task.id)}
                className="h-6 w-6 text-muted-foreground hover:text-destructive"
                title="取消"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
            {canRetry && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => retryTask(task.id)}
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                title="重试"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </Button>
            )}
            {isFinished && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => removeTask(task.id)}
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                title="移除"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
            {hasLogs && (
              <button
                onClick={() => setExpanded(!expanded)}
                className="p-1 rounded hover:bg-muted/50 transition-colors"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 text-muted-foreground transition-transform duration-200 ease-spring ${expanded ? "rotate-180" : ""}`}
                />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Expandable logs：grid 行高动画展开（保留 DOM，收起时也不卸载，避免高度跳变） */}
      {hasLogs && (
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-spring-soft ${
            expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden">
            <div className="px-4 py-2 max-h-[200px] overflow-y-auto bg-black/[0.03] dark:bg-white/[0.03]">
              {task.logs.map((log, i) => (
                <div key={i} className="flex items-start gap-2 py-0.5 text-[11px] leading-tight font-mono">
                  <span className="text-muted-foreground/50 shrink-0 tabular-nums">{formatTime(log.time)}</span>
                  <span className={`shrink-0 ${logLevelColor(log.level)}`}>
                    {log.level === "error" ? "ERR" : log.level === "warn" ? "WRN" : "INF"}
                  </span>
                  <span className="text-foreground/80 break-all">{log.message}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
