import { useEffect, type ReactNode } from "react";
import { BackgroundLayer } from "@/components/background/BackgroundLayer";
import { SystemLayer } from "@/components/system/SystemLayer";
import { TaskPanel } from "@/components/task/TaskPanel";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UpdateNotificationBridge } from "@/components/notifications/UpdateNotificationBridge";
import { RuntimeNotices } from "@/components/RuntimeNotices";
import { NotificationRuntime } from "@/components/notifications/NotificationRuntime";
import { WidgetConsentDialog } from "@/components/widgets/WidgetConsentDialog";
import { ActivationGate } from "@/components/ActivationGate";
import { useA11yStore } from "@/stores/a11yStore";
import { useDevStore } from "@/stores/devStore";
import { useRouteStore } from "@/stores/routeStore";
import { useTerracottaStore } from "@/stores/terracottaStore";
import { useJoinNotice } from "@/pages/play-link/useJoinNotice";
import { installPointerOrigin } from "@/lib/pointer-origin";
import clsx from "clsx";
import { LazyMotion } from "motion/react";
import { loadMotionFeatures } from "@/lib/motion-features";

interface RootLayoutProps {
  children: ReactNode;
  showMinimize?: boolean;
  showMaximize?: boolean;
  showClose?: boolean;
}

export function RootLayout({
  children,
  showMinimize = true,
  showMaximize = true,
  showClose = true,
}: RootLayoutProps) {
  const { reduceMotion, reduceTransparency, highContrast, contentBlurOpacity } = useA11yStore();

  // 无文字录制模式（开发者工具临时开关）：除顶栏与开发者工具页面外，文字统一替换为方块
  const textlessMode = useDevStore((s) => s.textlessMode);
  const currentRoute = useRouteStore((s) => s.current);
  const keepTextReadable = currentRoute.startsWith("debug");

  const blurOpacity = reduceTransparency ? 0 : contentBlurOpacity;

  // 记录最近指针位置：弹层「从触发位置长出来」的 transform-origin 依赖它
  useEffect(() => {
    installPointerOrigin();
  }, []);

  // 陶瓦联机：房主态下有人加入时全局提示（不依赖当前停留在哪个页面——房主通常在游戏里）
  // 只订阅「成员数组 + 房主态」两个稳定值，避免 500ms 轮询把整个布局一起重渲染
  // 状态事件要在布局层就订阅，否则离开联机页后收不到成员变化，提示不会出现
  const listenTerracotta = useTerracottaStore((s) => s.listen);
  useEffect(() => listenTerracotta(), [listenTerracotta]);
  const terracottaProfiles = useTerracottaStore((s) => s.status.snapshot.profiles);
  const terracottaHosting = useTerracottaStore((s) => s.status.snapshot.state === "host-ok");
  useJoinNotice(terracottaProfiles, terracottaHosting);

  return (
    <div
      className={clsx(
        "relative w-screen h-screen overflow-hidden",
        reduceMotion && "reduce-motion",
        reduceTransparency && "reduce-transparency",
        highContrast && "high-contrast",
        textlessMode && "textless-mode",
      )}
      style={{ "--content-blur-opacity": `${blurOpacity / 100}` } as React.CSSProperties}
    >
      {/* Layer 0: Background */}
      <BackgroundLayer />

      {/* Layer 1: Content */}
      <div
        id="app-content-scroll"
        className="absolute z-[1] left-0 right-0 bottom-0 top-[40px] overflow-auto"
        style={{ viewTransitionName: "content" } as React.CSSProperties}
        data-textless-keep={keepTextReadable ? "" : undefined}
      >
        {children}
      </div>

      {/* Layer 100: System (titlebar + window controls) */}
      <SystemLayer
        showMinimize={showMinimize}
        showMaximize={showMaximize}
        showClose={showClose}
      />

      {/* Layer 90: 任务面板（Windows 通知中心式右侧浮层）
          LazyMotion：motion 的动画特性包在首次渲染后异步加载，不进入启动包 */}
      <LazyMotion features={loadMotionFeatures}>
        <TaskPanel />
      </LazyMotion>

      {/* Global confirm dialog */}
      <ConfirmDialog />

      {/* 小组件读取启动器数据前的授权弹窗 */}
      <WidgetConsentDialog />

      {/* 全局：更新状态 → 通知中心同条通知（横幅 + 中心，手机式） */}
      <UpdateNotificationBridge />

      {/* 运行时提示（Linux AppImage 未解包安装等） */}
      <RuntimeNotices />

      {/* 通知 v2：弹窗 → 到显示时间进入通知中心 */}
      <NotificationRuntime />

      {/* 启动通知（设备 + 版本）与激活门禁（黑名单 / 禁激活 / 强制升级） */}
      <ActivationGate />

    </div>
  );
}
