import { ipcInvoke, onIpcEvent } from "./ipc";
import type { ReleaseNotesResult, UpdateChannelDef, UpdateStatusPayload } from "@shared/update";
export type {
  ReleaseNotesResult, UpdateChannelDef, UpdateState, UpdateStatusPayload,
} from "@shared/update";

/** 兼容旧调用方的下载进度结构 */
export interface DownloadProgress {
  downloaded: number;
  contentLength: number;
  percent: number;
}

/**
 * 检查更新（manual=true 表示用户手动点击，前端不弹提示）
 * targetVersion：Account 版本策略要求的升级目标版本（有候选时优先选它）
 */
export const checkForUpdates = (manual = false, targetVersion?: string): Promise<UpdateStatusPayload> =>
  ipcInvoke<UpdateStatusPayload>("update:check", { manual, targetVersion });

/** 触发下载更新（进度经 update:status 事件上报）；paused 状态下调用即继续 */
export const downloadUpdate = (): Promise<null> => ipcInvoke<null>("update:download");

/** 暂停下载（中断当前请求，保留进度） */
export const pauseUpdate = (): Promise<null> => ipcInvoke<null>("update:pause");

/** 继续下载 */
export const resumeUpdate = (): Promise<null> => ipcInvoke<null>("update:resume");

/** 取消下载（清除进度，回到可重新下载状态） */
export const cancelUpdate = (): Promise<null> => ipcInvoke<null>("update:cancel");

/** 退出并安装（NSIS 静默安装，安装完成自动重启） */
export const quitAndInstall = (): Promise<null> => ipcInvoke<null>("update:quitAndInstall");

/** 兼容旧调用（VersionCard「立即更新」按钮） */
export const relaunchApp = quitAndInstall;

/** 查询当前更新状态快照 */
export const getUpdateState = (): Promise<UpdateStatusPayload> => ipcInvoke<UpdateStatusPayload>("update:getState");

/**
 * 读取指定版本（默认当前安装版本）的发布说明。
 * 主进程内部：GitHub 直连优先，失败自动切换加速源；当前版本无说明时回退最新版本。
 */
export const getReleaseNotes = (tag?: string): Promise<ReleaseNotesResult | null> =>
  ipcInvoke<ReleaseNotesResult | null>("update:getReleaseNotes", { tag });

/** 订阅更新状态变化 */
export const onUpdateStatus = (cb: (status: UpdateStatusPayload) => void): (() => void) =>
  onIpcEvent<UpdateStatusPayload>("update:status", cb);

/** 获取更新通道定义列表（UI 动态渲染，可扩展） */
export const getUpdateChannels = (): Promise<UpdateChannelDef[]> =>
  ipcInvoke<UpdateChannelDef[]>("update:getChannels");

/** 切换更新通道（woker 慢走 / runner 跑步；持久化并立即生效） */
export const setUpdateChannel = (channel: string): Promise<UpdateStatusPayload> =>
  ipcInvoke<UpdateStatusPayload>("update:setChannel", { channel });

/** 更新来源偏好：account=Account 优先（失败回落 GitHub），github=只走原 GitHub 流程 */
export type UpdateSourcePreference = "account" | "github";

/** 查询当前更新来源偏好 */
export const getUpdateSourcePreference = (): Promise<UpdateSourcePreference> =>
  ipcInvoke<UpdateSourcePreference>("update:getSourcePreference");

/** 切换更新来源偏好（持久化，下次检查更新生效） */
export const setUpdateSourcePreference = (
  preference: UpdateSourcePreference
): Promise<UpdateStatusPayload> =>
  ipcInvoke<UpdateStatusPayload>("update:setSourcePreference", { preference });

/** 开发者工具：设置测试版本号（覆盖当前识别版本） */
export const setTestVersion = (version: string): Promise<UpdateStatusPayload> =>
  ipcInvoke<UpdateStatusPayload>("update:setTestVersion", { version });

/** 开发者工具：版本比对结果 */
export interface VersionCompareResult {
  a: string;
  b: string;
  result: "a>b" | "a<b" | "a==b" | "invalid";
  detail: string;
}

/** 开发者工具：版本比对（semver） */
export const compareVersions = (a: string, b: string): Promise<VersionCompareResult> =>
  ipcInvoke<VersionCompareResult>("update:compareVersions", { a, b });
