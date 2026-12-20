import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * 轻量面积折线图（手写 SVG）。
 *
 * 项目里只有联机页的「连接质量」背景折线用到图表，原先为此引入 recharts（约 330 kB）。
 * 这里按原图表的实际配置复刻：
 * - 无坐标轴、无内边距：X 为等距点（首点贴左、末点贴右），Y 为线性 [0, domainMax(max)]；
 * - 单调三次插值（与 d3 curveMonotoneX 相同的算法）；面积底边为 y=0，填充不透明度 0.6；
 * - 水平网格线取原 Y 轴（tickCount=5、固定定义域）的刻度位置，外加上下边缘；
 * - 动画：首次出现时从左到右揭开（裁剪矩形），之后数据变化时按下标把旧点平滑移到新点，
 *   中途被打断则从当前可见帧继续；缓动与 recharts 的 "ease-out" 一致（cubic-bezier(0.42, 0, 0.58, 1)）。
 */

interface Point {
  x: number;
  y: number;
}

/* ---------------- 单调三次插值（d3-shape curveMonotoneX） ---------------- */

function sign(x: number) {
  return x < 0 ? -1 : 1;
}

/** 路径坐标保留 3 位小数（与 d3-path 默认精度一致） */
function r(x: number) {
  return Math.round(x * 1000) / 1000;
}

class MonotonePath {
  d = "";
  private line = NaN;
  private x0 = NaN;
  private x1 = NaN;
  private y0 = NaN;
  private y1 = NaN;
  private t0 = NaN;
  private pt = 0;

  areaStart() {
    this.line = 0;
  }
  areaEnd() {
    this.line = NaN;
  }
  lineStart() {
    this.x0 = this.x1 = this.y0 = this.y1 = this.t0 = NaN;
    this.pt = 0;
  }
  lineEnd() {
    switch (this.pt) {
      case 2:
        this.d += `L${r(this.x1)},${r(this.y1)}`;
        break;
      case 3:
        this.bezier(this.t0, this.slope2(this.t0));
        break;
    }
    if (this.line || (this.line !== 0 && this.pt === 1)) this.d += "Z";
    this.line = 1 - this.line;
  }
  point(x: number, y: number) {
    let t1 = NaN;
    if (x === this.x1 && y === this.y1) return; // 忽略重合点
    switch (this.pt) {
      case 0:
        this.pt = 1;
        this.d += `${this.line ? "L" : "M"}${r(x)},${r(y)}`;
        break;
      case 1:
        this.pt = 2;
        break;
      case 2:
        this.pt = 3;
        t1 = this.slope3(x, y);
        this.bezier(this.slope2(t1), t1);
        break;
      default:
        t1 = this.slope3(x, y);
        this.bezier(this.t0, t1);
        break;
    }
    this.x0 = this.x1;
    this.x1 = x;
    this.y0 = this.y1;
    this.y1 = y;
    this.t0 = t1;
  }
  private slope3(x2: number, y2: number) {
    const h0 = this.x1 - this.x0;
    const h1 = x2 - this.x1;
    const s0 = (this.y1 - this.y0) / (h0 || (h1 < 0 ? -0 : 0));
    const s1 = (y2 - this.y1) / (h1 || (h0 < 0 ? -0 : 0));
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  }
  private slope2(t: number) {
    const h = this.x1 - this.x0;
    return h ? ((3 * (this.y1 - this.y0)) / h - t) / 2 : t;
  }
  private bezier(t0: number, t1: number) {
    const dx = (this.x1 - this.x0) / 3;
    this.d += `C${r(this.x0 + dx)},${r(this.y0 + dx * t0)},${r(this.x1 - dx)},${r(this.y1 - dx * t1)},${r(this.x1)},${r(this.y1)}`;
  }
}

export function linePath(points: Point[]) {
  const c = new MonotonePath();
  c.lineStart();
  for (const p of points) c.point(p.x, p.y);
  c.lineEnd();
  return c.d;
}

export function areaPath(points: Point[], baseY: number) {
  const c = new MonotonePath();
  c.areaStart();
  c.lineStart();
  for (const p of points) c.point(p.x, p.y);
  c.lineEnd();
  c.lineStart();
  for (let i = points.length - 1; i >= 0; i--) c.point(points[i].x, baseY);
  c.lineEnd();
  c.areaEnd();
  return c.d;
}

/* ---------------- 刻度（与 recharts 固定定义域的 adaptive 步长一致） ---------------- */

/** 消除二进制浮点误差（原实现用十进制高精度库） */
function tidy(value: number) {
  return Number(value.toPrecision(12));
}

function adaptiveStep(roughStep: number) {
  if (roughStep <= 0) return 0;
  const digits = Math.floor(Math.log10(roughStep)) + 1;
  const unit = 10 ** digits;
  const scale = digits !== 1 ? 0.05 : 0.1;
  return tidy(Math.ceil(tidy(roughStep / unit / scale)) * scale * unit);
}

export function fixedDomainTicks(max: number, tickCount = 5) {
  if (max <= 0) return [0];
  const step = adaptiveStep(max / (tickCount - 1));
  const ticks: number[] = [];
  if (step > 0) {
    for (let i = 0; ; i++) {
      const v = tidy(i * step);
      if (v >= max) break;
      ticks.push(v);
    }
  }
  ticks.push(max);
  return ticks;
}

/* ---------------- 动画缓动（recharts 的 "ease-out" = cubic-bezier(0.42, 0, 0.58, 1)） ---------------- */

const ACCURACY = 1e-4;
function bezierEasing(x1: number, y1: number, x2: number, y2: number) {
  const coeff = (c1: number, c2: number) => [0, 3 * c1, 3 * c2 - 6 * c1, 3 * c1 - 3 * c2 + 1];
  const cx = coeff(x1, x2);
  const cy = coeff(y1, y2);
  const curveX = (t: number) => cx[1] * t + cx[2] * t * t + cx[3] * t * t * t;
  const curveY = (t: number) => cy[1] * t + cy[2] * t * t + cy[3] * t * t * t;
  const derX = (t: number) => cx[1] + 2 * cx[2] * t + 3 * cx[3] * t * t;
  return (progress: number) => {
    const target = progress > 1 ? 1 : progress;
    let x = target;
    for (let i = 0; i < 8; ++i) {
      const evalT = curveX(x) - target;
      const der = derX(x);
      // recharts 原实现写成了 Math.abs(evalT - target)（evalT 已经减过 target），这里按正确的收敛条件判断；
      // 牛顿迭代本来就会收敛，两者的差异在 1e-4 量级，看不出来
      if (Math.abs(evalT) < ACCURACY || der < ACCURACY) return curveY(x);
      x = Math.min(1, Math.max(0, x - evalT / der));
    }
    return curveY(x);
  };
}
export const easeOut = bezierEasing(0.42, 0, 0.58, 1);

/* ---------------- 组件 ---------------- */

interface AreaLineChartProps {
  /** 数据点（至少两个才画线） */
  values: number[];
  /** Y 轴上界：参数为数据最大值 */
  domainMax: (dataMax: number) => number;
  color: string;
  /** 面积渐变（<linearGradient>）的 id，由调用方保证唯一 */
  gradientId: string;
  strokeWidth?: number;
  /** 动画时长（ms） */
  animationDuration?: number;
  className?: string;
}

interface Anim {
  /** null = 首次出现（从左到右揭开） */
  from: Point[] | null;
  to: Point[];
  start: number;
  /** 0–1 的时间进度（由 rAF 推进） */
  progress: number;
}

export function AreaLineChart({
  values,
  domainMax,
  color,
  gradientId,
  strokeWidth = 2,
  animationDuration = 450,
  className,
}: AreaLineChartProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  // 与原 ResponsiveContainer 一样：量到尺寸之前不画图
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize((prev) =>
        prev && prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height },
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const ready = width > 0 && height > 0;

  const dataMax = values.length ? Math.max(...values) : 0;
  const top = domainMax(dataMax);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const target: Point[] = values.map((v, i) => ({
    x: values.length > 1 ? i * step : width / 2,
    y: top > 0 ? height - (v / top) * height : height,
  }));

  // 动画：目标点（数值或尺寸）变化时开新一轮，起点取「当前可见帧」，中途被打断也不跳变
  const animRef = useRef<Anim | null>(null);
  const visibleRef = useRef<Point[] | null>(null);
  const keyRef = useRef("");
  const targetKey = ready ? `${width}x${height}|${top}|${values.join(",")}` : "";
  if (ready && keyRef.current !== targetKey) {
    keyRef.current = targetKey;
    animRef.current = { from: visibleRef.current, to: target, start: -1, progress: 0 };
  }

  const [, setFrame] = useState(0);
  const anim = animRef.current;
  useEffect(() => {
    if (!anim || anim.progress >= 1) return;
    let raf = requestAnimationFrame(function tick(now) {
      if (anim.start < 0) anim.start = now;
      anim.progress = Math.min(1, (now - anim.start) / animationDuration);
      setFrame(now);
      if (anim.progress < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [anim, animationDuration]);

  let points: Point[] = target;
  let revealWidth: number | null = null;
  if (anim) {
    const alpha = anim.progress >= 1 ? 1 : easeOut(anim.progress);
    if (anim.from == null) {
      // 首次出现：点位直接取终点，靠裁剪矩形从左到右揭开
      if (alpha < 1 && anim.to.length > 1) {
        revealWidth = alpha * Math.abs(anim.to[0].x - anim.to[anim.to.length - 1].x);
      }
    } else if (alpha < 1) {
      const prev = anim.from;
      const factor = prev.length / anim.to.length;
      points = anim.to.map((next, i) => {
        const p = prev[Math.floor(i * factor)] ?? next;
        return { x: p.x + (next.x - p.x) * alpha, y: p.y + (next.y - p.y) * alpha };
      });
    }
    if (alpha > 0) visibleRef.current = points;
  }

  const gridYs: number[] = [];
  if (ready) {
    for (const t of fixedDomainTicks(top)) gridYs.push(height - (t / top) * height);
    if (!gridYs.includes(0)) gridYs.push(0);
    if (!gridYs.includes(height)) gridYs.push(height);
  }

  const clipId = `${gradientId}-reveal`;

  return (
    <div className={cn("flex aspect-video justify-center text-xs", className)}>
      <div ref={boxRef} className="h-full w-full min-w-0">
        {ready && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block">
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
              {revealWidth != null && (
                <clipPath id={clipId}>
                  <rect x={0} y={0} width={revealWidth} height={Math.floor(height + strokeWidth)} />
                </clipPath>
              )}
            </defs>
            <g>
              {gridYs.map((y, i) => (
                <line
                  key={i}
                  x1={0}
                  y1={y}
                  x2={width}
                  y2={y}
                  fill="none"
                  strokeOpacity={0.06}
                  className="stroke-border/50"
                />
              ))}
            </g>
            {points.length > 1 && (
              <g clipPath={revealWidth != null ? `url(#${clipId})` : undefined}>
                <path d={areaPath(points, height)} fill={`url(#${gradientId})`} fillOpacity={0.6} stroke="none" />
                <path d={linePath(points)} fill="none" stroke={color} strokeWidth={strokeWidth} />
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
