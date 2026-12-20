import { BUILD_MODE, LOGO_SVG } from "@/lib/mode";
import { VERSION } from "@/lib/version";
import { BUILD_COMMIT, BUILD_ID } from "@/lib/buildInfo";
import { useUpdateStore } from "@/stores/updateStore";
import { useRouteStore } from "@/stores/routeStore";
import { useDevStore } from "@/stores/devStore";
import { FadeText } from "@/components/ui/fade-text";
import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

// Silk 只是装饰层：按需加载，不进入启动包（VersionCard 经由全局更新弹窗在启动时就被引用）
const Silk = lazy(() => import("@/components/silk/Silk"));

const modeColors: Record<string, string> = {
  dev: "#F59E0B",
  beta: "#10B981",
  run: "#3B82F6",
};

const modeGradients: Record<string, string> = {
  dev: "linear-gradient(135deg, #F59E0B, #D97706)",
  beta: "linear-gradient(135deg, #10B981, #059669)",
  run: "linear-gradient(135deg, #3B82F6, #2563EB)",
};

const modeLabels: Record<string, string> = {
  dev: "开发版",
  beta: "测试版",
  run: "正式版",
};

type UpdateState = "latest" | "hasUpdate" | "installed";

/** 自定义模式颜色时，用它生成渐变的深色端（与内置渐变同为「主色 → 更暗的主色」） */
function darkenHex(hex: string, amount = 0.18): string {
  const matched = hex.trim().replace("#", "").match(/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!matched) return hex;
  const raw = matched[1];
  const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
  const num = parseInt(full, 16);
  const r = Math.round(((num >> 16) & 0xff) * (1 - amount));
  const g = Math.round(((num >> 8) & 0xff) * (1 - amount));
  const b = Math.round((num & 0xff) * (1 - amount));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

interface VersionCardProps {
  className?: string;
  overrideMode?: string | null;
  overrideState?: UpdateState | null;
  simple?: boolean;
  /** OOBE 模式：仅展示样式，不显示「查看更新」入口 */
  oobe?: boolean;
  /**
   * 设置页模式（设置主页 / 关于页）：整卡可点击跳转更新页，
   * 并显示「查看更新」小字提示；其他页面为 false
   */
  isSettingPage?: boolean;
  /**
   * 关闭共享元素过渡（view-transition-name）：弹窗/浮层里复用 VersionCard 时开启，
   * 避免与页面上的 VersionCard 重名导致路由切换过渡失效
   */
  noViewTransition?: boolean;
}

export function VersionCard({
  className,
  overrideMode,
  overrideState,
  simple = false,
  oobe = false,
  isSettingPage = false,
  noViewTransition = false,
}: VersionCardProps) {
  // 开发者工具的临时覆盖（不写配置，重启恢复）：版本号 / 模式颜色 / 版本名称 / 更新状态。
  // 覆盖值对所有 VersionCard 生效，因此设置页、更新页、弹窗里对外显示的信息会同步变化。
  const previewVersion = useDevStore((s) => s.previewVersion);
  const previewModeColor = useDevStore((s) => s.previewModeColor);
  const previewVersionLabel = useDevStore((s) => s.previewVersionLabel);
  const previewUpdateState = useDevStore((s) => s.previewUpdateState);

  const modeKey = overrideMode ?? BUILD_MODE;
  const color = previewModeColor ?? modeColors[modeKey] ?? modeColors.run;
  const gradient = previewModeColor
    ? `linear-gradient(135deg, ${previewModeColor}, ${darkenHex(previewModeColor)})`
    : modeGradients[modeKey] ?? modeGradients.run;
  const label = previewVersionLabel ?? modeLabels[modeKey] ?? modeLabels.run;
  const versionText = previewVersion ?? VERSION;

  const { update, installed } = useUpdateStore();

  const current = useRouteStore((s) => s.current);
  const navigate = useRouteStore((s) => s.navigate);

  const effectiveState: UpdateState =
    overrideState ??
    previewUpdateState ??
    (installed ? "installed" : update ? "hasUpdate" : "latest");

  // 设置页：整卡可点击，跳转检查更新页面（更新日志页自身不触发）
  const clickable = isSettingPage && !oobe && current !== "update";
  const handleCardClick = () => {
    if (clickable) navigate("update");
  };

  // 卡片可见性：设置子页 keep-alive 后隐藏页仍挂在 DOM（仅 `hidden`），
  // 用 IntersectionObserver 按可见性决定是否挂载 Silk（隐藏/滚出视野即暂停 GPU/rAF），
  // 同时作为共享元素过渡名的占用依据（隐藏卡片不占名）。
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (simple || !cardRef.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) setVisible(en.isIntersecting);
      },
      { root: null, threshold: 0.02 },
    );
    io.observe(cardRef.current);
    return () => io.disconnect();
  }, [simple]);

  // 共享元素过渡名：同一页面同一时刻只允许一个元素持有 "version-card"。
  // 设置页 keep-alive 会同时保活「主页」「关于」两张卡，因此由设置页把非活动卡片
  // 传成 noViewTransition（只让当前子页的卡片带名字），避免重名导致转场被浏览器中止、
  // 卡片快照叠影/穿模。更新页、OOBE 等页面各自只有一张卡，保持默认带名。
  // 名字由 CSS 类 .vt-card 承载（而非内联 style），这样路由层可以在「来往两侧只有一侧
  // 有卡片」时通过 html[data-vt-card-pair="off"] 统一关掉命名。
  const sharedTransition = !noViewTransition;

  // Silk 的静态帧：WebGL 画面在 View Transition 快照里容易变黑，所以转场期间隐藏
  // WebGL、改用这帧静态图（丝绸质感得以保留，不会退化成纯色渐变）。
  const [silkFrame, setSilkFrame] = useState<string | null>(null);

  return (
    <div
      ref={cardRef}
      className={clsx(
        // isolate：为 Silk 的 mix-blend-soft-light 建立独立 stacking context，避免与页面背景/相邻卡片串色
        // overflow-clip：裁剪 Silk 画布，防止其溢出圆角
        "group isolate relative overflow-clip rounded-xl border border-white/10 min-h-[200px]",
        sharedTransition && "vt-card",
        clickable &&
          "cursor-pointer hover:scale-[1.01] active:scale-[0.99] transition-[scale,transform] duration-200 ease-spring",
        className,
      )}
      onClick={handleCardClick}
    >
      {/* 背景层 */}
      <div className="absolute inset-0" style={{ background: gradient }} />

      {/* Silk 动画层 (非 simple 模式；仅卡片可见时挂载，隐藏即暂停)
          pointer-events-none：不拦截整卡点击；transition-hide：转场期间隐藏 WebGL 画面（避免快照变黑） */}
      {!simple && visible && (
        <Suspense fallback={null}>
          <div className="absolute inset-0 opacity-60 mix-blend-soft-light pointer-events-none transition-hide">
            <Silk
              speed={3}
              scale={1.2}
              color={color}
              noiseIntensity={1.2}
              rotation={0.3}
              onSnapshot={setSilkFrame}
            />
          </div>
        </Suspense>
      )}

      {/* 转场专用的 Silk 静态帧（仅 html[data-transitioning] 时可见），保持共享元素快照里的丝绸质感 */}
      {!simple && silkFrame && (
        <img
          src={silkFrame}
          alt=""
          aria-hidden
          draggable={false}
          className="silk-snapshot absolute inset-0 h-full w-full object-cover opacity-60 mix-blend-soft-light pointer-events-none"
        />
      )}

      {/* 内容 */}
      <div className="relative z-10 flex flex-col items-center justify-center px-6 py-10 gap-4">
        <span className="text-[11px] font-bold tracking-wider text-white/70">{label}</span>
        <img
          src={LOGO_SVG}
          alt="Koring"
          className="w-40 h-auto drop-shadow-lg"
          style={{ filter: "brightness(0) invert(1)" }}
        />
        <p className="text-shadow-overlay text-sm text-white/70 font-medium">
          <FadeText value={`v${versionText}`} />
        </p>

        {/* 构建来源（CI 构建时写入；本地开发不显示） */}
        {(BUILD_COMMIT || BUILD_ID !== "local") && (
          <p className="text-[11px] text-white/50 font-mono leading-none">
            {BUILD_COMMIT && `commit ${BUILD_COMMIT}`}
            {BUILD_COMMIT && BUILD_ID !== "local" && " · "}
            {BUILD_ID !== "local" && `#${BUILD_ID}`}
          </p>
        )}

        {/* 更新状态提示（仅信息，不提供按钮；下载/安装操作在更新页底部完成） */}
        {effectiveState !== "latest" && (
          <p className="text-[12px] text-white/80">
            <FadeText value={effectiveState === "hasUpdate" ? "有新的版本可用" : "更新已下载"} />
          </p>
        )}

        {/* 设置页：整卡可点击跳转更新页，显示入口小字 */}
        {clickable && (
          <span className="inline-flex items-center gap-0.5 text-[11px] text-white/60 transition-[color,background-color,scale] group-hover:text-white">
            查看更新
            <ChevronRight className="w-3 h-3" />
          </span>
        )}
      </div>
    </div>
  );
}
