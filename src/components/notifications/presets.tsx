import { useEffect, useState, type ComponentType } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Gift,
  Info,
  Megaphone,
  Newspaper,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
  XCircle,
} from "lucide-react";
import type {
  NotificationCategory,
  NotificationMediaRef,
} from "@/api/launcher-api";
import { resolveRemoteImage } from "@/api/image";
import { LiquidProgressIcon, type LiquidTone } from "./liquid-icon";

/**
 * 通知 v2 的 preset 目录（与 koring-account/lib/validations 中的 id 保持一致）。
 * 图标是启动器内置的 lucide 图标；banner 预留内容用渐变 + 类别图标渲染。
 */
export const NOTIFICATION_ICON_PRESETS = {
  info: Info,
  news: Newspaper,
  update: RefreshCw,
  account: UserRound,
  ad: Megaphone,
  gift: Gift,
  warning: AlertTriangle,
  shield: ShieldCheck,
  sparkles: Sparkles,
  success: CheckCircle2,
  error: XCircle,
} satisfies Record<string, ComponentType<{ className?: string }>>;

export type NotificationIconPresetKey = keyof typeof NOTIFICATION_ICON_PRESETS;

export const DEFAULT_ICON_BY_CATEGORY: Record<NotificationCategory, NotificationIconPresetKey> = {
  touse: "sparkles",
  news: "news",
  update: "update",
  account: "account",
  ad: "ad",
};

export const NOTIFICATION_BANNER_PRESETS: Record<
  string,
  { label: string; className: string; icon: ComponentType<{ className?: string }> }
> = {
  news: {
    label: "公告",
    className: "from-sky-500/80 via-blue-600/70 to-indigo-600/80",
    icon: Newspaper,
  },
  update: {
    label: "更新",
    className: "from-emerald-500/80 via-teal-600/70 to-cyan-600/80",
    icon: RefreshCw,
  },
  account: {
    label: "账户",
    className: "from-violet-500/80 via-purple-600/70 to-fuchsia-600/80",
    icon: UserRound,
  },
  ad: {
    label: "活动",
    className: "from-orange-500/80 via-rose-500/70 to-red-600/80",
    icon: Megaphone,
  },
  event: {
    label: "特别活动",
    className: "from-pink-500/80 via-rose-500/70 to-orange-500/80",
    icon: Sparkles,
  },
};

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  touse: "通知",
  news: "公告",
  update: "更新",
  account: "账户",
  ad: "Koring Ad",
};

function presetIconName(
  media: NotificationMediaRef | null,
  category: NotificationCategory
): NotificationIconPresetKey {
  // 用自有属性判断：服务端下发 "constructor" / "valueOf" 这类原型链上的名字时，
  // `in` 会命中 Object.prototype，把非组件当组件渲染而整窗白屏
  if (media?.type === "preset" && Object.prototype.hasOwnProperty.call(NOTIFICATION_ICON_PRESETS, media.value)) {
    return media.value as NotificationIconPresetKey;
  }
  return Object.prototype.hasOwnProperty.call(DEFAULT_ICON_BY_CATEGORY, category)
    ? DEFAULT_ICON_BY_CATEGORY[category]
    : "info";
}

export function presetIconOf(
  media: NotificationMediaRef | null,
  category: NotificationCategory
): ComponentType<{ className?: string }> {
  return NOTIFICATION_ICON_PRESETS[presetIconName(media, category)] ?? Info;
}

/** 远程 URL 图片经主进程图片代理加载（失败返回 null，不直连外网图站） */
export function useProxiedImage(source: string | null | undefined, maxEdge: number): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (!source) return () => { alive = false; };
    resolveRemoteImage(source, maxEdge)
      .then((res) => {
        if (alive) setUrl(res?.url ?? null);
      })
      .catch(() => {
        if (alive) setUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [source, maxEdge]);
  return url;
}

/**
 * 图标：preset 用内置 lucide 图标；URL 走图片代理。
 * 带确定进度（progressPercent）时图标固定不动，容器内液体随进度涨上来。
 */
export function NotificationIconView({
  media,
  category,
  className,
  progressPercent,
  liquidTone = "primary",
}: {
  media: NotificationMediaRef | null;
  category: NotificationCategory;
  className?: string;
  progressPercent?: number | null;
  liquidTone?: LiquidTone;
}) {
  const url = useProxiedImage(media?.type === "url" ? media.value : null, 128);
  const Icon = presetIconOf(media, category);
  const percent = typeof progressPercent === "number" ? progressPercent : undefined;
  if (media?.type === "url" && url) {
    return (
      <span className={`relative block overflow-hidden ${className ?? "h-9 w-9 rounded-lg"}`}>
        <img src={url} alt="" className="h-full w-full object-cover" />
        {percent !== undefined ? (
          <span
            className="absolute inset-x-0 bottom-0 bg-primary/45 transition-[height] duration-500 ease-out"
            style={{ height: `${Math.max(0, Math.min(100, percent))}%` }}
          />
        ) : null}
      </span>
    );
  }
  if (percent !== undefined) {
    return (
      <LiquidProgressIcon
        Icon={Icon}
        percent={percent}
        tone={liquidTone}
        className={className ?? "h-9 w-9 rounded-lg"}
        iconClassName="h-[55%] w-[55%]"
      />
    );
  }
  return (
    <span
      className={`flex items-center justify-center bg-primary/10 text-primary ${className ?? "h-9 w-9 rounded-lg"}`}
    >
      <Icon className="h-[55%] w-[55%]" />
    </span>
  );
}

/** Banner：预存内容用渐变 + 类别图标；外链走图片代理 */
export function NotificationBannerView({
  media,
  category,
}: {
  media: NotificationMediaRef | null;
  category: NotificationCategory;
}) {
  const url = useProxiedImage(media?.type === "url" ? media.value : null, 1024);
  if (!media) return null;

  if (media.type === "url") {
    if (!url) return null;
    return (
      <div className="w-full overflow-hidden rounded-lg">
        <img src={url} alt="" className="h-28 w-full object-cover" />
      </div>
    );
  }

  const preset = Object.prototype.hasOwnProperty.call(NOTIFICATION_BANNER_PRESETS, media.value)
    ? NOTIFICATION_BANNER_PRESETS[media.value]
    : undefined;
  const Icon = preset?.icon ?? presetIconOf(null, category);
  return (
    <div
      className={`relative flex h-24 w-full items-center justify-between overflow-hidden rounded-lg bg-gradient-to-br px-4 text-white ${
        preset?.className ?? "from-sky-500/80 via-blue-600/70 to-indigo-600/80"
      }`}
    >
      <div className="absolute -right-5 -top-6 h-28 w-28 rounded-full bg-white/10" />
      <span className="text-base font-semibold drop-shadow">{preset?.label ?? "通知"}</span>
      <Icon className="h-12 w-12 text-white/70" />
    </div>
  );
}
