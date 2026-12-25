import type { ComponentType } from "react";
import clsx from "clsx";
import { useA11yStore } from "@/stores/a11yStore";

/** 圆圈进度色调：与卡片状态协调（运行中主色、暂停琥珀、完成绿、失败红） */
export type ProgressTone = "primary" | "amber" | "emerald" | "red" | "muted";

const TONE_CLASSES: Record<ProgressTone, { ring: string; container: string; icon: string }> = {
  primary: { ring: "text-primary", container: "bg-primary/10", icon: "text-primary" },
  amber: { ring: "text-amber-500", container: "bg-amber-500/15", icon: "text-amber-500" },
  emerald: { ring: "text-emerald-500", container: "bg-emerald-500/15", icon: "text-emerald-500" },
  red: { ring: "text-red-500", container: "bg-red-500/15", icon: "text-red-500" },
  muted: { ring: "text-muted-foreground", container: "bg-muted/60", icon: "text-muted-foreground" },
};

/**
 * 圆圈加载进度（原更新下载卡 CircularProgress 样式）：环形进度弧随
 * 百分比走，圈中心放百分比小字（或状态小图标，如暂停/完成打勾）。
 * percent 为 undefined 表示无确定进度：显示一段弧缓慢旋转（reduceMotion
 * 时静止）。进度变化时弧线平滑过渡，reduceMotion 时直接跳变。
 */
export function ProgressRing({
  percent,
  tone = "primary",
  centerIcon: CenterIcon,
  className = "h-7 w-7",
  centerClassName = "text-[9px]",
}: {
  /** 0-100；undefined = 无确定进度 */
  percent?: number;
  tone?: ProgressTone;
  /** 圈中心状态图标；不传则显示百分比数字（无确定进度时留空） */
  centerIcon?: ComponentType<{ className?: string }>;
  className?: string;
  centerClassName?: string;
}) {
  const reduceMotion = useA11yStore((s) => s.reduceMotion);
  const size = 36;
  const strokeWidth = 3;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped =
    typeof percent === "number" ? Math.max(0, Math.min(100, percent)) : undefined;
  const arc = clamped !== undefined ? clamped / 100 : 0.25;

  return (
    <span
      className={clsx("relative block shrink-0", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped !== undefined ? Math.round(clamped) : undefined}
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className={clsx(
          "h-full w-full -rotate-90",
          TONE_CLASSES[tone].ring,
          clamped === undefined && !reduceMotion && "animate-spin [animation-duration:1.6s]",
        )}
        aria-hidden
      >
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
          strokeDashoffset={circumference * (1 - arc)}
          className={reduceMotion ? undefined : "transition-[stroke-dashoffset] duration-300 ease-out"}
        />
      </svg>
      <span
        className={clsx(
          "absolute inset-0 flex items-center justify-center font-semibold tabular-nums text-foreground/70",
          centerClassName,
        )}
        aria-hidden
      >
        {CenterIcon ? (
          <CenterIcon className="h-[45%] w-[45%]" />
        ) : clamped !== undefined ? (
          Math.round(clamped)
        ) : null}
      </span>
    </span>
  );
}

/** 无进度时的静态图标容器（已结束任务 / 普通通知），与圆圈进度同尺寸占位 */
export function StaticStatusIcon({
  Icon,
  tone = "primary",
  className = "h-7 w-7 rounded-lg",
  iconClassName = "h-4 w-4",
}: {
  Icon: ComponentType<{ className?: string }>;
  tone?: ProgressTone;
  className?: string;
  iconClassName?: string;
}) {
  const colors = TONE_CLASSES[tone];
  return (
    <span
      className={clsx(
        "flex shrink-0 items-center justify-center",
        colors.container,
        className,
      )}
      aria-hidden
    >
      <Icon className={clsx(iconClassName, colors.icon)} />
    </span>
  );
}
