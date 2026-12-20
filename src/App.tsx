import { Suspense, use, useEffect, useState, type ComponentType } from "react";
import { RootLayout } from "./layouts/RootLayout";
import { setRoutePageResolver, useRouteStore, type RouteKey } from "./stores/routeStore";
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
import { VERSION } from "./lib/version";

type PageComponent = ComponentType;

/**
 * 路由页面按需加载：除首页外每个页面单独成块，第一次进入时才加载。
 *
 * 路由切换使用 View Transition（先给旧画面拍快照，再切换状态）。为了不把空白的加载占位
 * 拍进转场，routeStore 的 navigate/goBack 会先等目标页面模块加载完成再开始转场
 * （见 setRoutePageResolver）；渲染时直接从已加载缓存里取组件，不会在转场里挂起。
 */
const pageLoaders: Record<RouteKey, () => Promise<PageComponent>> = {
  home: () => Promise.resolve(Home),
  store: () => import("./pages/store").then((m) => m.Store),
  today: () => import("./pages/today").then((m) => m.Today),
  "play-link": () => import("./pages/play-link").then((m) => m.PlayLink),
  "play-link/create": () => import("./pages/play-link/create").then((m) => m.CreateRoom),
  setting: () => import("./pages/setting").then((m) => m.Setting),
  "setting/login": () => import("./pages/setting/login").then((m) => m.SettingLogin),
  account: () => import("./pages/account").then((m) => m.AccountPage),
  gallery: () => import("./pages/instance").then((m) => m.InstancePage),
  "task-queue": () => import("./pages/task-queue").then((m) => m.TaskQueue),
  update: () => import("./pages/update").then((m) => m.UpdatePage),
  "forced-update": () => import("./pages/forced-update").then((m) => m.ForcedUpdate),
  "device-blocked": () => import("./pages/device-blocked").then((m) => m.DeviceBlocked),
  oobe: () => import("./pages/oobe").then((m) => m.Oobe),
  "oobe/language": () => import("./pages/oobe/step-language").then((m) => m.OobeLanguage),
  "oobe/setup-mode": () => import("./pages/oobe/setup-mode").then((m) => m.OobeSetupMode),
  "oobe/device": () => import("./pages/oobe/step-device").then((m) => m.OobeDevice),
  "oobe/agreement": () => import("./pages/oobe/step-agreement").then((m) => m.OobeAgreement),
  "oobe/agreement-user": () => import("./pages/oobe/agreement-detail").then((m) => m.OobeAgreementUser),
  "oobe/agreement-beta": () => import("./pages/oobe/agreement-detail").then((m) => m.OobeAgreementBeta),
  "oobe/koring-device": () => import("./pages/oobe/step-koring-device").then((m) => m.OobeKoringDevice),
  "oobe/check": () => import("./pages/oobe/step-check").then((m) => m.OobeCheck),
  "oobe/theme": () => import("./pages/oobe/step-theme").then((m) => m.OobeTheme),
  "oobe/login": () => import("./pages/oobe/step-login").then((m) => m.OobeLogin),
  "oobe/welcome": () => import("./pages/oobe/step-welcome").then((m) => m.OobeWelcome),
  "oobe/version": () => import("./pages/oobe/step-version").then((m) => m.OobeVersion),
  "oobe/about-version": () => import("./pages/oobe/about-version").then((m) => m.OobeAboutVersion),
  "oobe/beta-test": () => import("./pages/oobe/step-beta-test").then((m) => m.OobeBetaTest),
  "oobe/activation": () => import("./pages/oobe/step-activation").then((m) => m.OobeActivation),
  "oobe/quickstart": () => import("./pages/oobe/quickstart").then((m) => m.OobeQuickstart),
  "oobe/quickstart-list": () => import("./pages/oobe/quickstart-list").then((m) => m.OobeQuickstartList),
  "oobe/quickstart-game": () => import("./pages/oobe/quickstart-game").then((m) => m.OobeQuickstartGame),
  "oobe/quickstart-craekote": () => import("./pages/oobe/quickstart-craekote").then((m) => m.OobeQuickstartCraeKote),
  "oobe/quickstart-end": () => import("./pages/oobe/quickstart-end").then((m) => m.OobeQuickstartEnd),
  "oobe/finish": () => import("./pages/oobe/step-finish").then((m) => m.OobeFinish),
  "oobe/about-info": () => import("./pages/oobe/about-info").then((m) => m.OobeAboutInfo),
  "oobe/legal": () => import("./pages/oobe/step-legal").then((m) => m.OobeLegal),
  upvp: () => import("./pages/upvp/step-complete").then((m) => m.UpvpComplete),
  "upvp/complete": () => import("./pages/upvp/step-complete").then((m) => m.UpvpComplete),
  "upvp/device": () => import("./pages/upvp/step-device").then((m) => m.UpvpDevice),
  "upvp/version": () => import("./pages/upvp/step-version").then((m) => m.UpvpVersion),
  "upvp/about-version": () => import("./pages/upvp/about-version").then((m) => m.UpvpAboutVersion),
  "upvp/check": () => import("./pages/upvp/step-check").then((m) => m.UpvpCheck),
  "upvp/beta-test": () => import("./pages/upvp/step-beta-test").then((m) => m.UpvpBetaTest),
  "upvp/activation": () => import("./pages/upvp/step-activation").then((m) => m.UpvpActivation),
  "upvp/finish": () => import("./pages/upvp/step-finish").then((m) => m.UpvpFinish),
  debug: () => import("./pages/debug").then((m) => m.Debug),
  "debug-splash": () => import("./pages/debug/splash-debug").then((m) => m.SplashDebug),
  "debug-display": () => import("./pages/debug/display-debug").then((m) => m.DisplayDebug),
  "debug-version-card": () => import("./pages/debug/version-card-debug").then((m) => m.VersionCardDebug),
  "debug-update": () => import("./pages/debug/update-debug").then((m) => m.UpdateDebug),
  "debug-task": () => import("./pages/debug/task-debug").then((m) => m.TaskDebug),
  "debug-activation": () => import("./pages/debug/activation-debug").then((m) => m.ActivationDebug),
  "debug-crash": () => import("./pages/debug/crash-debug").then((m) => m.CrashDebug),
  "debug-resource": () => import("./pages/debug/resource-debug").then((m) => m.ResourceDebug),
  "debug-routes": () => import("./pages/debug/routes-debug").then((m) => m.RoutesDebug),
  "debug-auth": () => import("./pages/debug/auth-debug").then((m) => m.AuthDebug),
  "debug-instance": () => import("./pages/debug/instance-debug").then((m) => m.InstanceDebug),
  "debug-mods": () => import("./pages/debug/mods-debug").then((m) => m.ModsDebug),
  "debug-version-preview": () => import("./pages/debug/version-preview-debug").then((m) => m.VersionPreviewDebug),
  "debug-textless": () => import("./pages/debug/textless-debug").then((m) => m.TextlessDebug),
  "debug-list-tool": () => import("./pages/debug/list-tool-debug").then((m) => m.ListToolDebug),
};

const loadedPages = new Map<RouteKey, PageComponent>([["home", Home]]);
const pendingPages = new Map<RouteKey, Promise<PageComponent>>();

function loadPage(key: RouteKey): Promise<PageComponent> {
  let pending = pendingPages.get(key);
  if (!pending) {
    pending = pageLoaders[key]().then((Page) => {
      loadedPages.set(key, Page);
      return Page;
    });
    // 加载失败（例如安装文件损坏）时允许下次重试
    pending.catch(() => pendingPages.delete(key));
    pendingPages.set(key, pending);
  }
  return pending;
}

// 已加载返回 null（可立即切换），否则返回加载中的 Promise
setRoutePageResolver((key) => (loadedPages.has(key) ? null : loadPage(key)));

/** 启动后空闲时预取的主导航页面 */
const PREFETCH_PAGES: RouteKey[] = ["store", "gallery", "setting", "play-link", "today"];

/** 兜底：路由已切换但页面尚未加载（正常导航不会走到这里），挂起直到加载完成 */
function PendingPage({ routeKey }: { routeKey: RouteKey }) {
  const Page = use(loadPage(routeKey));
  return <Page />;
}

/** 启动兜底时长：超过它仍未拿到配置就按默认配置显示首页 */
const BOOT_TIMEOUT = 5000;

function App() {
  useTheme();
  const current = useRouteStore((s) => s.current);
  const Page = loadedPages.get(current);
  // 启动去向（OOBE / 更新引导 / 实例页 / 首页）确定之前不渲染页面：
  // 否则首页会先按默认配置挂载并跑一遍副作用（读取实例列表等），随后又被立即切走。
  // 这段时间主窗口仍被启动画面（splash，至少 1.5 秒）遮住，用户看不到差别。
  // 没有 electronAPI（纯浏览器调试）时不会有配置推送，直接渲染。
  const [booted, setBooted] = useState(() => !window.electronAPI);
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

    // 启动去向已确定：目标页加载完成后直接切过去（此前内容区留空，没有可转场的旧画面），然后才渲染页面
    const bootTo = (target: RouteKey | null) => {
      if (!target) {
        setBooted(true);
        return;
      }
      void useRouteStore
        .getState()
        .navigate(target, { instant: true })
        .finally(() => setBooted(true));
    };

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
        bootTo("oobe");
        return;
      }

      // 配置里没有版本记录 → 补写当前版本（新装/旧配置迁移），直接进主页
      if (!cfg.appVersion) {
        useConfigStore.getState().setAppVersion(VERSION);
        bootTo(cfg.ui.defaultPage === "gallery" ? "gallery" : null);
        return;
      }

      // 程序版本 ≠ 配置版本 → 进入更新引导（upvp）：
      // 升级后 appVersion 仍是旧版本号（主进程不自动刷新），由 upvp 流程完成时写入新版本
      if (cfg.appVersion !== VERSION) {
        bootTo("upvp/complete");
        return;
      }

      bootTo(cfg.ui.defaultPage === "gallery" ? "gallery" : null);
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
            // 拿不到配置时不能一直留空：按默认配置显示首页（与之前的表现一致）
            if (!cancelled) setBooted(true);
          });
      }
    }

    // 兜底：配置迟迟没有到达（IPC 异常）时也不要一直留空
    const bootTimeout = window.setTimeout(() => setBooted(true), BOOT_TIMEOUT);

    return () => {
      cancelled = true;
      window.clearTimeout(bootTimeout);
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

  // 首屏完成后空闲时预取主导航页面，首次切换时无需等待加载
  useEffect(() => {
    if (!booted) return;
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 200));
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(() => {
      for (const key of PREFETCH_PAGES) loadPage(key).catch(() => undefined);
    });
    return () => cancelIdle(handle);
  }, [booted]);

  return (
    <RootLayout>
      {booted &&
        (Page ? (
          <Page key={current} />
        ) : (
          <Suspense key={current} fallback={null}>
            <PendingPage routeKey={current} />
          </Suspense>
        ))}
    </RootLayout>
  );
}

export default App;
