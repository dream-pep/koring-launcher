import type { ComponentType, CSSProperties } from "react";
import clsx from "clsx";
import { useA11yStore } from "@/stores/a11yStore";

/** 液体色调：与卡片状态协调（运行中主色、暂停琥珀、完成绿、失败红） */
export type LiquidTone = "primary" | "amber" | "emerald" | "red" | "muted";

const TONE_CLASSES: Record<
  LiquidTone,
  { container: string; liquid: string; wave: string; icon: string; iconOnLiquid: string }
> = {
  primary: {
    container: "bg-primary/10",
    liquid: "bg-primary",
    wave: "fill-primary",
    icon: "text-primary",
    iconOnLiquid: "text-primary-foreground",
  },
  amber: {
    container: "bg-amber-500/15",
    liquid: "bg-amber-500",
    wave: "fill-amber-500",
    icon: "text-amber-500",
    iconOnLiquid: "text-white",
  },
  emerald: {
    container: "bg-emerald-500/15",
    liquid: "bg-emerald-500",
    wave: "fill-emerald-500",
    icon: "text-emerald-500",
    iconOnLiquid: "text-white",
  },
  red: {
    container: "bg-red-500/15",
    liquid: "bg-red-500",
    wave: "fill-red-500",
    icon: "text-red-500",
    iconOnLiquid: "text-white",
  },
  muted: {
    container: "bg-muted/60",
    liquid: "bg-muted-foreground/50",
    wave: "fill-muted-foreground/50",
    icon: "text-muted-foreground",
    iconOnLiquid: "text-background",
  },
};

/**
 * 固定图标 + 液体注满效果：图标本身不动（不再旋转），容器内液体
 * 从底部随进度百分比涨上来（液面带轻微波浪），像杯子注水。
 * 图标画两层：底层是色调色，液面以下换成对比色（clip-path 按液面
 * 高度裁切），保证图标压在液体上仍可辨认。
 * 进度变化时液面平滑过渡；reduceMotion 时直接跳变、波浪静止。
 */
export function LiquidProgressIcon({
  Icon,
  percent,
  tone = "primary",
  className,
  iconClassName = "h-4 w-4",
}: {
  Icon: ComponentType<{ className?: string }>;
  /** 0-100；undefined 表示无确定进度，只显示静态图标 */
  percent?: number;
  tone?: LiquidTone;
  className?: string;
  iconClassName?: string;
}) {
  const reduceMotion = useA11yStore((s) => s.reduceMotion);
  const colors = TONE_CLASSES[tone];
  const level =
    typeof percent === "number" ? Math.max(0, Math.min(100, percent)) : undefined;
  const transition = reduceMotion
    ? undefined
    : "height 500ms ease-out, clip-path 500ms ease-out";
  const clipStyle: CSSProperties | undefined =
    level !== undefined
      ? { clipPath: `inset(${100 - level}% 0 0 0)`, transition }
      : undefined;

  return (
    <span
      className={clsx(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg",
        colors.container,
        className,
      )}
      aria-hidden
    >
      {level !== undefined ? (
        <span
          className={clsx("absolute inset-x-0 bottom-0", colors.liquid)}
          style={{ height: `${level}%`, transition }}
        >
          {/* 液面波浪：双倍宽正弦波横向循环平移；液满/液空时藏起，避免溢出圆角 */}
          {level > 2 && level < 98 ? (
            <svg
              className={clsx(
                "absolute -top-[3px] left-0 h-[4px] w-[200%]",
                !reduceMotion && "liquid-wave",
              )}
              viewBox="0 0 56 4"
              preserveAspectRatio="none"
            >
              <path
                className={colors.wave}
                d="M0 2 Q3.5 0 7 2 T14 2 T21 2 T28 2 T35 2 T42 2 T49 2 T56 2 V4 H0 Z"
              />
            </svg>
          ) : null}
        </span>
      ) : null}
      <Icon className={clsx("relative", iconClassName, colors.icon)} />
      {level !== undefined ? (
        <span
          className="absolute inset-0 flex items-center justify-center"
          style={clipStyle}
        >
          <Icon className={clsx(iconClassName, colors.iconOnLiquid)} />
        </span>
      ) : null}
    </span>
  );
}
