import { create } from "zustand";
import { runViewTransition, type TransitionDirection } from "@/lib/view-transition";

export type { TransitionDirection };

export type RouteKey =
  | "home"
  | "store"
  | "today"
  | "play-link"
  | "play-link/create"
  | "setting"
  | "setting/login"
  | "account"
  | "gallery"
  | "task-queue"
  | "update"
  | "forced-update"
  | "device-blocked"
  | "oobe"
  | "oobe/language"
  | "oobe/setup-mode"
  | "oobe/agreement"
  | "oobe/agreement-user"
  | "oobe/agreement-beta"
  | "oobe/koring-device"
  | "oobe/check"
  | "oobe/theme"
  | "oobe/device"
  | "oobe/version"
  | "oobe/about-version"
  | "oobe/beta-test"
  | "oobe/activation"
  | "oobe/quickstart"
  | "oobe/quickstart-list"
  | "oobe/quickstart-game"
  | "oobe/quickstart-craekote"
  | "oobe/quickstart-end"
  | "oobe/login"
  | "oobe/welcome"
  | "oobe/finish"
  | "oobe/about-info"
  | "oobe/legal"
  | "upvp"
  | "upvp/complete"
  | "upvp/device"
  | "upvp/version"
  | "upvp/about-version"
  | "upvp/check"
  | "upvp/beta-test"
  | "upvp/activation"
  | "upvp/finish"
  | "debug"
  | "debug-splash"
  | "debug-display"
  | "debug-version-card"
  | "debug-update"
  | "debug-task"
  | "debug-activation"
  | "debug-resource"
  | "debug-crash"
  | "debug-routes"
  | "debug-auth"
  | "debug-instance"
  | "debug-mods"
  | "debug-version-preview"
  | "debug-textless"
  | "debug-list-tool";
export type TitleBarMode = "default" | "sub" | "window" | "oobe" | "blocked";

/**
 * 转场方向语义（由“用户从哪来、往哪去”决定）：
 * - forward  ：进入更深层级 / 往空间顺序的后方切换（新页从右侧渐入，旧页向左渐出）；
 * - backward ：返回更浅层级 / 往空间顺序的前方切换（镜像）；
 * - sibling  ：没有明确空间关系的同层级切换，只做纯渐隐渐现。
 * OOBE / UPVP 向导属于同一流程，按步骤先后使用 forward / backward。
 */

interface RouteItem {
  key: RouteKey;
  label: string;
  path: string;
  hidden?: boolean;
  backable?: boolean;
}

export const routes: RouteItem[] = [
  { key: "home", label: "首页", path: "/home" },
  { key: "gallery", label: "实例", path: "/gallery" },
  { key: "store", label: "资源", path: "/store" },
  { key: "play-link", label: "联机", path: "/play-link" },
  { key: "setting", label: "设置", path: "/setting" },
];

export const allRoutes: RouteItem[] = [
  ...routes,
  // 资讯页：已从顶栏胶囊菜单移除（页面保留），需要时仍可用 navigate("today") 进入
  { key: "today", label: "资讯", path: "/today", hidden: true, backable: true },
  // 账户页：已从顶栏胶囊菜单移除头像入口（页面保留），需要时仍可用 navigate("account") 进入
  { key: "account", label: "账户", path: "/account", hidden: true, backable: true },
  { key: "setting/login", label: "登录", path: "/setting/login", hidden: true, backable: true },
  // 创建房间：联机页的二级子页（进入后自动匹配「对局域网开放」的实例）
  { key: "play-link/create", label: "创建房间", path: "/play-link/create", hidden: true, backable: true },
  { key: "task-queue", label: "任务队列", path: "/task-queue", hidden: true },
  { key: "update", label: "更新日志", path: "/update", hidden: true, backable: true },
  // 强制升级页：随版本策略出现，顶栏用 OOBE 样式（无返回、无主导航）
  { key: "forced-update", label: "强制升级", path: "/forced-update", hidden: true },
  { key: "device-blocked", label: "设备异常", path: "/device-blocked", hidden: true },
  { key: "oobe", label: "OOBE", path: "/oobe", hidden: true },
  { key: "oobe/language", label: "语言设置", path: "/oobe/language", hidden: true },
  { key: "oobe/setup-mode", label: "开始方式", path: "/oobe/setup-mode", hidden: true },
  { key: "oobe/agreement", label: "同意协议", path: "/oobe/agreement", hidden: true },
  { key: "oobe/agreement-user", label: "用户协议与免责声明", path: "/oobe/agreement/user", hidden: true },
  { key: "oobe/agreement-beta", label: "Beta 测试协议", path: "/oobe/agreement/beta", hidden: true },
  { key: "oobe/koring-device", label: "KoringDevice 服务", path: "/oobe/koring-device", hidden: true },
  { key: "oobe/check", label: "激活校验", path: "/oobe/check", hidden: true },
  { key: "oobe/theme", label: "外观模式", path: "/oobe/theme", hidden: true },
  { key: "oobe/device", label: "设备校验", path: "/oobe/device", hidden: true },
  { key: "oobe/version", label: "当前版本", path: "/oobe/version", hidden: true },
  { key: "oobe/about-version", label: "关于此版本", path: "/oobe/about-version", hidden: true },
  { key: "oobe/beta-test", label: "测试协议", path: "/oobe/beta-test", hidden: true },
  { key: "oobe/activation", label: "版本激活", path: "/oobe/activation", hidden: true },
  { key: "oobe/quickstart", label: "快速上手", path: "/oobe/quickstart", hidden: true },
  { key: "oobe/quickstart-list", label: "快速上手 · List", path: "/oobe/quickstart/list", hidden: true },
  { key: "oobe/quickstart-game", label: "快速上手 · 启动", path: "/oobe/quickstart/game", hidden: true },
  { key: "oobe/quickstart-craekote", label: "快速上手 · 直觉操作", path: "/oobe/quickstart/craekote", hidden: true },
  { key: "oobe/quickstart-end", label: "快速上手 · 完成", path: "/oobe/quickstart/end", hidden: true },
  { key: "oobe/login", label: "登录", path: "/oobe/login", hidden: true },
  { key: "oobe/welcome", label: "欢迎", path: "/oobe/welcome", hidden: true },
  { key: "oobe/finish", label: "完成", path: "/oobe/finish", hidden: true },
  { key: "oobe/about-info", label: "关于信息", path: "/oobe/about-info", hidden: true, backable: true },
  { key: "oobe/legal", label: "法律信息", path: "/oobe/legal", hidden: true },
  { key: "upvp", label: "更新引导", path: "/upvp", hidden: true },
  { key: "upvp/complete", label: "更新已完成", path: "/upvp/complete", hidden: true },
  { key: "upvp/device", label: "设备校验", path: "/upvp/device", hidden: true },
  { key: "upvp/version", label: "当前版本", path: "/upvp/version", hidden: true },
  { key: "upvp/about-version", label: "关于此版本", path: "/upvp/about-version", hidden: true },
  { key: "upvp/check", label: "检查版本", path: "/upvp/check", hidden: true },
  { key: "upvp/beta-test", label: "测试协议", path: "/upvp/beta-test", hidden: true },
  { key: "upvp/activation", label: "版本激活", path: "/upvp/activation", hidden: true },
  { key: "upvp/finish", label: "完成", path: "/upvp/finish", hidden: true },
  { key: "debug", label: "调试", path: "/debug", hidden: true },
  { key: "debug-splash", label: "启动动画调试", path: "/debug/splash", hidden: true },
  { key: "debug-display", label: "显示效果调试", path: "/debug/display", hidden: true },
  { key: "debug-version-card", label: "版本卡片调试", path: "/debug/version-card", hidden: true },
  { key: "debug-update", label: "更新功能测试", path: "/debug/update", hidden: true },
  { key: "debug-task", label: "任务队列调试", path: "/debug/task", hidden: true },
  { key: "debug-activation", label: "激活校验测试", path: "/debug/activation", hidden: true },
  { key: "debug-resource", label: "资源与内存", path: "/debug/resource", hidden: true },
  { key: "debug-crash", label: "崩溃测试", path: "/debug/crash", hidden: true },
  { key: "debug-routes", label: "页面跳转", path: "/debug/routes", hidden: true },
  { key: "debug-auth", label: "账号认证调试", path: "/debug/auth", hidden: true },
  { key: "debug-instance", label: "实例与启动调试", path: "/debug/instance", hidden: true },
  { key: "debug-mods", label: "资源搜索调试", path: "/debug/mods", hidden: true },
  {
    key: "debug-version-preview",
    label: "临时版本信息",
    path: "/debug/version-preview",
    hidden: true,
  },
  { key: "debug-textless", label: "无文字录制模式", path: "/debug/textless", hidden: true },
  { key: "debug-list-tool", label: "List 工具", path: "/debug/list-tool", hidden: true },
];

const topLevelKeys = new Set(routes.map((r) => r.key));

function getRouteTitleBarMode(key: RouteKey): TitleBarMode {
  // 设备异常页：顶栏只保留品牌与窗口控制（无胶囊菜单、无任务按钮、无返回）
  if (key === "device-blocked") return "blocked";
  // 强制升级页：复用 OOBE 顶栏（品牌 + 信息胶囊 + 窗口控制，无返回）
  if (key === "forced-update") return "oobe";
  // OOBE/UPVP 流程页统一 OOBE 顶栏；协议子页（agreement-user/beta/legal）backable=false，
  // 因此不显示返回箭头，返回由页内「返回协议列表」按钮完成。
  if (key === "oobe" || key.startsWith("oobe/") || key === "upvp" || key.startsWith("upvp/")) return "oobe";
  return topLevelKeys.has(key) ? "default" : "sub";
}

/** 页面层级：0 = 顶栏主导航页，1 = 二级页（设置子页/更新/任务/调试/流程入口），2 = 三级页或向导步骤 */
const LEVEL_ONE_KEYS = new Set<RouteKey>([
  "setting/login",
  "update",
  "forced-update",
  "task-queue",
  "device-blocked",
  "debug",
  "oobe",
  "upvp",
]);

function getRouteDepth(key: RouteKey): number {
  if (topLevelKeys.has(key)) return 0;
  if (LEVEL_ONE_KEYS.has(key)) return 1;
  return 2;
}

/** 同一向导流程内的步骤顺序：步骤前进/后退必须带方向，而不是同级交叉淡化 */
const FLOW_STEPS: Partial<Record<RouteKey, number>> = {
  // 实际流程：language → setup-mode → agreement（协议全部折叠，可跳子页查看）
  //           → koring-device（是否开启 KoringDevice 服务）
  //           → 直接使用：quickstart；详细配置：theme → login → quickstart
  //           → quickstart-list → quickstart-game → quickstart-craekote → quickstart-end → finish
  // 不在流程内（页面保留、仅可手动导航）：check / device / version / about-version / beta-test / activation / welcome
  oobe: 0,
  "oobe/language": 1,
  "oobe/setup-mode": 2,
  "oobe/agreement": 3,
  "oobe/agreement-user": 4,
  "oobe/agreement-beta": 5,
  "oobe/legal": 6,
  "oobe/koring-device": 7,
  "oobe/check": 8,
  "oobe/theme": 9,
  "oobe/login": 10,
  "oobe/quickstart": 11,
  "oobe/quickstart-list": 12,
  "oobe/quickstart-game": 13,
  "oobe/quickstart-craekote": 14,
  "oobe/quickstart-end": 15,
  "oobe/finish": 16,
  "oobe/about-info": 17,
  "oobe/device": 18,
  "oobe/version": 19,
  "oobe/about-version": 20,
  "oobe/beta-test": 21,
  "oobe/activation": 22,
  "oobe/welcome": 23,
  // UPVP 正常流程：complete → device → version → about-version → check
  // →（测试版）beta-test → finish；activation 页面保留，但不进入正常流程。
  upvp: 0,
  "upvp/complete": 1,
  "upvp/device": 2,
  "upvp/version": 3,
  "upvp/about-version": 4,
  "upvp/check": 5,
  "upvp/beta-test": 6,
  "upvp/activation": 7,
  "upvp/finish": 8,
};

function getFlow(key: RouteKey): "oobe" | "upvp" | null {
  if (key === "oobe" || key.startsWith("oobe/")) return "oobe";
  if (key === "upvp" || key.startsWith("upvp/")) return "upvp";
  return null;
}

/** 根据「出发页 → 目标页」的层级关系决定转场方向 */
function getTransitionDirection(from: RouteKey, to: RouteKey): TransitionDirection {
  // 同一向导流程：按步骤先后决定方向（向导内部是线性推进，不是同级切换）
  const fromFlow = getFlow(from);
  if (fromFlow && fromFlow === getFlow(to)) {
    const a = FLOW_STEPS[from] ?? 0;
    const b = FLOW_STEPS[to] ?? 0;
    if (b > a) return "forward";
    if (b < a) return "backward";
    return "sibling";
  }

  const fromDepth = getRouteDepth(from);
  const toDepth = getRouteDepth(to);
  if (toDepth > fromDepth) return "forward";
  if (toDepth < fromDepth) return "backward";

  // 顶层导航之间：方向跟随顶栏胶囊的空间顺序（向右切换 → 从右侧进入，向左切换 → 反之），
  // 与用户手指/鼠标在顶栏上的移动方向一致。
  if (fromDepth === 0 && toDepth === 0) {
    const fromIndex = routes.findIndex((r) => r.key === from);
    const toIndex = routes.findIndex((r) => r.key === to);
    if (toIndex > fromIndex) return "forward";
    if (toIndex < fromIndex) return "backward";
  }

  // 其余同层级（不同二级页之间、调试子页之间）：没有明确的空间关系，用交叉淡化
  return "sibling";
}

/** 反向转场：返回时沿进入路径原路返回 */
function reverseDirection(dir: TransitionDirection): TransitionDirection {
  if (dir === "forward") return "backward";
  if (dir === "backward") return "forward";
  return "sibling";
}

/**
 * 哪些路由会渲染「版本卡片」（VersionCard）：
 * - setting：设置主页 / 关于页各有一张卡；
 * - update：更新日志页顶部有一张卡。
 * 路由转场时只有来往两侧都是这两类页面，卡片才应作为共享元素参与转场。
 */
function hasVersionCard(route: RouteKey): boolean {
  return route === "setting" || route === "update";
}

export interface NavigateOptions {
  /** 不做 View Transition，直接切换（例如启动时内容区还是空白，没有可转场的旧画面） */
  instant?: boolean;
}

/**
 * 页面模块按需加载的协调：由 App 注册。返回 null 表示目标页已加载、可立即切换；
 * 否则返回加载中的 Promise。导航会先等它完成再开始 View Transition，
 * 避免把空白的加载占位拍进转场快照。
 */
type RoutePageResolver = (key: RouteKey) => Promise<unknown> | null;
let resolveRoutePage: RoutePageResolver = () => null;

export function setRoutePageResolver(resolver: RoutePageResolver) {
  resolveRoutePage = resolver;
}

/** 导航序号：等待页面加载期间又发起了新的导航时，旧的那次作废（以最后一次意图为准） */
let navigationSeq = 0;
/** 正在等待页面加载的前进导航：重复导航到同一目标时并入同一次，不重复排队 */
let pendingNavigate: { key: RouteKey; promise: Promise<void> } | null = null;

/** 作废正在等待页面加载的导航（用户最后一次点击的是当前页，不应再跳走） */
function cancelPendingNavigation() {
  navigationSeq++;
  pendingNavigate = null;
}

function whenRouteReady(key: RouteKey, run: () => void, kind: "navigate" | "back"): Promise<void> {
  if (kind === "navigate" && pendingNavigate?.key === key) return pendingNavigate.promise;
  const seq = ++navigationSeq;
  const apply = () => {
    if (seq === navigationSeq) run();
  };
  const pending = resolveRoutePage(key);
  if (!pending) {
    pendingNavigate = null;
    apply();
    return Promise.resolve();
  }
  const promise: Promise<void> = pending
    .then(apply, (e) => {
      // 加载失败也照常切换：页面渲染处会再尝试加载并按原有方式报错
      console.error(`[route] 页面加载失败: ${key}`, e);
      apply();
    })
    .finally(() => {
      if (pendingNavigate?.promise === promise) pendingNavigate = null;
    });
  pendingNavigate = kind === "navigate" ? { key, promise } : null;
  return promise;
}

interface RouteState {
  current: RouteKey;
  titleBarMode: TitleBarMode;
  direction: TransitionDirection;
  history: RouteKey[];
  /** 资源中心选中的分类（原版游戏 / MOD / 整合包） */
  storeSection: "game" | "mod" | "modpack";
  /** 下次进入设置页时要直接打开的二级分区（一次性消费，如「账户」） */
  settingsSection: string | null;
  /**
   * 切换路由。目标页面模块尚未加载时先等待加载完成，再开始转场（返回的 Promise 在切换
   * 被提交——或被更新的导航取代——后完成）。instant：跳过转场直接切换（启动引导用）。
   */
  navigate: (key: RouteKey, options?: NavigateOptions) => Promise<void>;
  setTitleBarMode: (mode: TitleBarMode) => void;
  setStoreSection: (section: "game" | "mod" | "modpack") => void;
  setSettingsSection: (section: string | null) => void;
  goBack: () => Promise<void>;
}

export const useRouteStore = create<RouteState>((set, get) => ({
  current: "home",
  titleBarMode: "default",
  direction: "forward",
  history: [],
  storeSection: "game",
  settingsSection: null,
  navigate: (key, options) => {
    if (get().current === key) {
      cancelPendingNavigation();
      return Promise.resolve();
    }
    return whenRouteReady(key, () => {
      // 等待加载期间当前页可能已变化：以切换时刻的状态为准
      const prev = get().current;
      if (prev === key) return;
      // 方向由页面层级决定：进入二级页 → forward；回到顶部页 → backward；同级 → sibling
      const direction = getTransitionDirection(prev, key);
      const update = () => {
        set({
          current: key,
          titleBarMode: getRouteTitleBarMode(key),
          direction,
          history: [...get().history, prev],
        });
      };
      if (options?.instant) {
        update();
        return;
      }
      runViewTransition(direction, update, { cardPair: hasVersionCard(prev) && hasVersionCard(key) });
    }, "navigate");
  },
  setTitleBarMode: (mode) => set({ titleBarMode: mode }),
  setStoreSection: (section) => set({ storeSection: section }),
  setSettingsSection: (section) => set({ settingsSection: section }),
  goBack: () => {
    const { history } = get();
    if (history.length === 0) {
      cancelPendingNavigation();
      return Promise.resolve();
    }
    return whenRouteReady(history[history.length - 1], () => {
      const { history, current } = get();
      if (history.length === 0) return;
      const prev = history[history.length - 1];
      // 返回 = 反向重放来时的转场（深层→浅层 exact backwards，同级仍是交叉淡化）
      const direction = reverseDirection(getTransitionDirection(prev, current));
      runViewTransition(
        direction,
        () => {
          set({
            current: prev,
            titleBarMode: getRouteTitleBarMode(prev),
            history: history.slice(0, -1),
            direction,
          });
        },
        { cardPair: hasVersionCard(current) && hasVersionCard(prev) },
      );
    }, "back");
  },
}));
