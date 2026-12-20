import { useEffect } from "react";
import { RootLayout } from "./layouts/RootLayout";
import { useRouteStore } from "./stores/routeStore";
import { useTheme } from "./hooks/useTheme";
import { useConfigStore } from "./stores/configStore";
import { syncThemeFromConfig } from "./stores/themeStore";
import { syncA11yFromConfig } from "./stores/a11yStore";
import { syncBackgroundFromConfig } from "./stores/backgroundStore";
import { useAuthStore } from "./stores/authStore";
import { useKoringAuthStore } from "./stores/koringAuthStore";
import { useDeepLinkStore } from "./stores/deepLinkStore";
import type { AppConfig } from "./api/config";
import { Home } from "./pages/home";
import { Today } from "./pages/today";
import { PlayLink } from "./pages/play-link";
import { CreateRoom } from "./pages/play-link/create";
import { Setting } from "./pages/setting";
import { SettingLogin } from "./pages/setting/login";
import { AccountPage } from "./pages/account";
import { TaskQueue } from "./pages/task-queue";
import { Store } from "./pages/store";
import { InstancePage } from "./pages/instance";
import { UpdatePage } from "./pages/update";
import { ForcedUpdate } from "./pages/forced-update";
import { DeviceBlocked } from "./pages/device-blocked";
import { Debug } from "./pages/debug";
import { SplashDebug } from "./pages/debug/splash-debug";
import { DisplayDebug } from "./pages/debug/display-debug";
import { VersionCardDebug } from "./pages/debug/version-card-debug";
import { UpdateDebug } from "./pages/debug/update-debug";
import { TaskDebug } from "./pages/debug/task-debug";
import { ActivationDebug } from "./pages/debug/activation-debug";
import { CrashDebug } from "./pages/debug/crash-debug";
import { ResourceDebug } from "./pages/debug/resource-debug";
import { RoutesDebug } from "./pages/debug/routes-debug";
import { AuthDebug } from "./pages/debug/auth-debug";
import { InstanceDebug } from "./pages/debug/instance-debug";
import { ModsDebug } from "./pages/debug/mods-debug";
import { VersionPreviewDebug } from "./pages/debug/version-preview-debug";
import { TextlessDebug } from "./pages/debug/textless-debug";
import { ListToolDebug } from "./pages/debug/list-tool-debug";
import { Oobe } from "./pages/oobe";
import { OobeLanguage } from "./pages/oobe/step-language";
import { OobeSetupMode } from "./pages/oobe/setup-mode";
import { OobeDevice } from "./pages/oobe/step-device";
import { OobeAgreement } from "./pages/oobe/step-agreement";
import { OobeAgreementUser, OobeAgreementBeta } from "./pages/oobe/agreement-detail";
import { OobeCheck } from "./pages/oobe/step-check";
import { OobeKoringDevice } from "./pages/oobe/step-koring-device";
import { OobeTheme } from "./pages/oobe/step-theme";
import { OobeLogin } from "./pages/oobe/step-login";
import { OobeWelcome } from "./pages/oobe/step-welcome";
import { OobeVersion } from "./pages/oobe/step-version";
import { OobeAboutVersion } from "./pages/oobe/about-version";
import { OobeBetaTest } from "./pages/oobe/step-beta-test";
import { OobeActivation } from "./pages/oobe/step-activation";
import { OobeQuickstart } from "./pages/oobe/quickstart";
import { OobeQuickstartList } from "./pages/oobe/quickstart-list";
import { OobeQuickstartGame } from "./pages/oobe/quickstart-game";
import { OobeQuickstartCraeKote } from "./pages/oobe/quickstart-craekote";
import { OobeQuickstartEnd } from "./pages/oobe/quickstart-end";
import { OobeFinish } from "./pages/oobe/step-finish";
import { OobeLegal } from "./pages/oobe/step-legal";
import { OobeAboutInfo } from "./pages/oobe/about-info";
import { UpvpComplete } from "./pages/upvp/step-complete";
import { UpvpDevice } from "./pages/upvp/step-device";
import { UpvpVersion } from "./pages/upvp/step-version";
import { UpvpAboutVersion } from "./pages/upvp/about-version";
import { UpvpCheck } from "./pages/upvp/step-check";
import { UpvpBetaTest } from "./pages/upvp/step-beta-test";
import { UpvpActivation } from "./pages/upvp/step-activation";
import { UpvpFinish } from "./pages/upvp/step-finish";
import { VERSION } from "./lib/version";

const pageMap = {
  home: Home,
  store: Store,
  today: Today,
  "play-link": PlayLink,
  "play-link/create": CreateRoom,
  setting: Setting,
  "setting/login": SettingLogin,
  account: AccountPage,
  gallery: InstancePage,
  "task-queue": TaskQueue,
  update: UpdatePage,
  "forced-update": ForcedUpdate,
  "device-blocked": DeviceBlocked,
  oobe: Oobe,
  "oobe/language": OobeLanguage,
  "oobe/setup-mode": OobeSetupMode,
  "oobe/device": OobeDevice,
  "oobe/agreement": OobeAgreement,
  "oobe/agreement-user": OobeAgreementUser,
  "oobe/agreement-beta": OobeAgreementBeta,
  "oobe/koring-device": OobeKoringDevice,
  "oobe/check": OobeCheck,
  "oobe/theme": OobeTheme,
  "oobe/login": OobeLogin,
  "oobe/welcome": OobeWelcome,
  "oobe/version": OobeVersion,
  "oobe/about-version": OobeAboutVersion,
  "oobe/beta-test": OobeBetaTest,
  "oobe/activation": OobeActivation,
  "oobe/quickstart": OobeQuickstart,
  "oobe/quickstart-list": OobeQuickstartList,
  "oobe/quickstart-game": OobeQuickstartGame,
  "oobe/quickstart-craekote": OobeQuickstartCraeKote,
  "oobe/quickstart-end": OobeQuickstartEnd,
  "oobe/finish": OobeFinish,
  "oobe/about-info": OobeAboutInfo,
  "oobe/legal": OobeLegal,
  upvp: UpvpComplete,
  "upvp/complete": UpvpComplete,
  "upvp/device": UpvpDevice,
  "upvp/version": UpvpVersion,
  "upvp/about-version": UpvpAboutVersion,
  "upvp/check": UpvpCheck,
  "upvp/beta-test": UpvpBetaTest,
  "upvp/activation": UpvpActivation,
  "upvp/finish": UpvpFinish,
  debug: Debug,
  "debug-splash": SplashDebug,
  "debug-display": DisplayDebug,
  "debug-version-card": VersionCardDebug,
  "debug-update": UpdateDebug,
  "debug-task": TaskDebug,
  "debug-activation": ActivationDebug,
  "debug-crash": CrashDebug,
  "debug-resource": ResourceDebug,
  "debug-routes": RoutesDebug,
  "debug-auth": AuthDebug,
  "debug-instance": InstanceDebug,
  "debug-mods": ModsDebug,
  "debug-version-preview": VersionPreviewDebug,
  "debug-textless": TextlessDebug,
  "debug-list-tool": ListToolDebug,
} as const;

function App() {
  useTheme();
  const current = useRouteStore((s) => s.current);
  const Page = pageMap[current];
  const configLoaded = useConfigStore((s) => s.loaded);
  const oobePending = useConfigStore((s) => s.config.oobe);

  // koring:// 深链：浏览器点击 koring://room-join?code=… 唤醒启动器后，
  // 直接跳到联机页并交由联机页自动加入房间（引导流程中先不打断，保留待处理状态）
  useEffect(() => {
    const handlePayload = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const { code, id } = payload as { code?: unknown; id?: unknown };
      if (typeof code !== "string" || !code || typeof id !== "string" || !id) return;
      useDeepLinkStore.getState().requestRoomJoin({ code, id });
      const route = useRouteStore.getState().current;
      if (route.startsWith("oobe") || route.startsWith("upvp") || route.startsWith("forced-update")) return;
      useRouteStore.getState().navigate("play-link");
    };

    const api = window.electronAPI;
    const unsubscribe = api?.onDeepLinkRoomJoin?.(handlePayload);
    // 启动早期到达、尚无监听者时排队在主线程序列里，这里主动取一次
    void Promise.resolve(api?.consumeDeepLinks?.())
      .then((items) => {
        if (Array.isArray(items)) items.forEach(handlePayload);
      })
      .catch(() => undefined);
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    let done = false;
    let cancelled = false;

    // 配置引导（幂等，最多执行一次）：
    // 主进程的 config:preload 推送 与 config:get 兜底拉取，谁先完成谁引导，
    // 避免重复同步派生 store / 重复导航 / 重复补写版本号。
    const finishBoot = (cfg: AppConfig, isFirstLaunch: boolean) => {
      if (done || cancelled) return;
      done = true;
      useConfigStore.getState().applyPreloaded(cfg, isFirstLaunch);
      // 语言偏好 → <html lang>
      document.documentElement.lang = cfg.app?.language ?? "zh-CN";
      syncThemeFromConfig();
      syncA11yFromConfig();
      syncBackgroundFromConfig();
      useAuthStore.getState().initFromRegistry();
      useKoringAuthStore.getState().initFromDisk();

      // 首次启动 / 未完成 OOBE → OOBE
      if (isFirstLaunch || cfg.oobe) {
        useRouteStore.getState().navigate("oobe");
        return;
      }

      // 配置里没有版本记录 → 补写当前版本（新装/旧配置迁移），直接进主页
      if (!cfg.appVersion) {
        useConfigStore.getState().setAppVersion(VERSION);
        if (cfg.ui.defaultPage === "gallery") useRouteStore.getState().navigate("gallery");
        return;
      }

      // 程序版本 ≠ 配置版本 → 进入更新引导（upvp）：
      // 升级后 appVersion 仍是旧版本号（主进程不自动刷新），由 upvp 流程完成时写入新版本
      if (cfg.appVersion !== VERSION) {
        useRouteStore.getState().navigate("upvp/complete");
        return;
      }

      if (cfg.ui.defaultPage === "gallery") {
        useRouteStore.getState().navigate("gallery");
      }
    };

    const api = window.electronAPI;
    let unsub: (() => void) | undefined;
    if (api) {
      // 主进程在每次 did-finish-load（含 Ctrl+R / F5 刷新）时推送的最新权威配置
      unsub = api.onConfigPreload((data) => {
        finishBoot(data.config as AppConfig, data.isFirstLaunch);
      });

      // 兜底：config:preload 是主进程在页面加载完成后的一次性推送，
      // 若它早于本订阅到达（页面刷新/快速重载时的竞态）就会被丢弃，store 将永远停在默认值。
      // 此时主动走 config:get 拉取主进程权威配置，保证刷新后配置一定能被读到。
      if (!useConfigStore.getState().loaded) {
        useConfigStore
          .getState()
          .init()
          .then(() => {
            if (cancelled) return;
            const { config, isFirstLaunch } = useConfigStore.getState();
            finishBoot(config, isFirstLaunch);
          })
          .catch((e) => {
            console.error("[config] fallback init failed:", e);
          });
      }
    }

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  // 主进程权威配置广播 → 覆盖本地镜像并同步派生 store
  useEffect(() => {
    const unsub = window.electronAPI?.onConfigChanged((config) => {
      useConfigStore.getState().applyChanged(config as AppConfig);
      syncThemeFromConfig();
      syncA11yFromConfig();
      syncBackgroundFromConfig();
    });

    return () => { unsub?.(); };
  }, []);

  /**
   * 强制必须完成 OOBE：config.oobe 为真（OOBE 未完成）时，任何非 OOBE / UPVP /
   * 版本更新页 / 设备异常阻断页 / 调试页的路由都会被拉回 OOBE 起点。step-finish 的
   * 「前往首页」会先 setOobe(false)（本地状态立即生效）再导航，因此正常结束流程不受影响。
   */
  useEffect(() => {
    if (!configLoaded || !oobePending) return;
    if (
      current.startsWith("oobe") ||
      current.startsWith("upvp") ||
      current === "update" ||
      current === "forced-update" ||
      current === "device-blocked" ||
      current.startsWith("debug")
    ) {
      return;
    }
    useRouteStore.getState().navigate("oobe");
  }, [current, configLoaded, oobePending]);

  return (
    <RootLayout>
      <Page key={current} />
    </RootLayout>
  );
}

export default App;
