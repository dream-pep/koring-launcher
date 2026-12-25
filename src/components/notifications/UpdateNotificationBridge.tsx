import { useEffect, useRef } from "react";
import {
  getUpdateState,
  onUpdateStatus,
  quitAndInstall,
  resumeUpdate,
  type UpdateStatusPayload,
} from "@/api/update";
import { useNotificationStore } from "@/stores/notificationStore";
import { useRouteStore } from "@/stores/routeStore";
import { useConfigStore } from "@/stores/configStore";
import { VERSION } from "@/lib/version";

/**
 * 更新通知桥接（无 UI，RootLayout 挂载）：
 * 原「发现新版本」模态大弹窗已取消，更新全生命周期改为手机系统通知式——
 * 同一条本地通知（id = local:update:<version>）原地演进，不刷屏：
 *   available   → 右上角横幅（8 秒 / 滑动关闭后进通知中心，不消失）
 *   downloading → 同一条原地更新真实进度；已进中心则只在中心静默更新
 *   paused      → 摘要改已暂停，动作「继续下载」
 *   downloaded  → 重新弹横幅并常驻，动作「立即安装」
 *   error       → 同一条改失败提示，动作「查看详情」
 *
 * 规则：
 * - config.update.notifyNewVersion=false：不弹横幅，只进通知中心（铃铛未读仍可见）。
 * - 当前在版本更新页（route=update）：不弹横幅，直接进中心（页面本身已有进度）。
 * - 手动检查（manual=true）与原弹窗行为一致：不在更新页时照样弹横幅；
 *   在更新页手动检查则静默进中心，避免自己点的检查再弹自己。
 */

const BANNER_SECONDS = 8;

function updateNotificationId(version: string): string {
  return `local:update:${version || "unknown"}`;
}

function goUpdatePage() {
  void useRouteStore.getState().navigate("update");
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

function progressSummary(status: UpdateStatusPayload, paused: boolean): string {
  const percent = Math.floor(status.percent ?? 0);
  const size =
    status.total && status.total > 0
      ? ` · ${formatBytes(status.transferred)} / ${formatBytes(status.total)}`
      : "";
  const speed =
    !paused && status.bytesPerSecond && status.bytesPerSecond > 0
      ? ` · ${formatBytes(status.bytesPerSecond)}/s`
      : "";
  return paused
    ? `下载已暂停 · ${percent}%${size}`
    : `正在后台下载更新 · ${percent}%${size}${speed}`;
}

/** 开发者工具预览：直接推一条「版本更新可用」横幅（不走真实更新状态） */
export function previewUpdateNotification(version: string): void {
  const target = version || "9.9.9";
  useNotificationStore.getState().pushLocal({
    id: updateNotificationId(target),
    category: "update",
    iconPreset: "update",
    title: `版本更新可用 v${target}`,
    description: `当前版本 v${VERSION}，发现新版本 v${target}。建议尽快更新以获得最新功能与修复。`,
    displaySeconds: BANNER_SECONDS,
    unread: true,
    localAction: { label: "立即更新", onClick: goUpdatePage },
  });
}

export function dismissUpdateNotificationPreview(version: string): void {
  useNotificationStore.getState().enterCenter(updateNotificationId(version || "9.9.9"));
}

export function UpdateNotificationBridge() {
  const prevStateRef = useRef<string>("idle");
  const currentIdRef = useRef<string | null>(null);
  const versionRef = useRef<string>("");

  useEffect(() => {
    const handle = (status: UpdateStatusPayload) => {
      const prev = prevStateRef.current;
      prevStateRef.current = status.state;
      const store = useNotificationStore.getState();
      const notify = useConfigStore.getState().config.update.notifyNewVersion !== false;
      const onUpdatePage = useRouteStore.getState().current === "update";
      const canBanner = notify && !onUpdatePage;
      const version = status.version || versionRef.current;
      if (status.version) versionRef.current = status.version;
      const id = updateNotificationId(version);

      // 目标版本变了：旧版本那条通知撤掉，避免中心里躺两条更新
      if (currentIdRef.current && currentIdRef.current !== id && status.version) {
        store.remove(currentIdRef.current);
        currentIdRef.current = null;
      }

      const exists = store.items.some((item) => item.id === id && !item.deleted);
      const ensure = (
        input: Parameters<typeof store.pushLocal>[0],
        patch: Parameters<typeof store.updateLocal>[1],
        options?: Parameters<typeof store.updateLocal>[2]
      ) => {
        currentIdRef.current = id;
        if (exists) store.updateLocal(id, patch, options);
        else store.pushLocal(input);
      };

      switch (status.state) {
        case "available": {
          if (prev === "available" && exists) return; // 同状态重复广播不刷
          const title = `版本更新可用 v${version}`;
          const description = `当前版本 v${status.currentVersion || VERSION}，发现新版本 v${version}。建议尽快更新以获得最新功能与修复。`;
          const action = { label: "立即更新", onClick: goUpdatePage };
          ensure(
            {
              id, category: "update", iconPreset: "update", title, description,
              displaySeconds: BANNER_SECONDS, silent: !canBanner, unread: true,
              localAction: action,
            },
            {
              title, description, iconPreset: "update", category: "update",
              isProgress: false, progressPercent: null, sticky: false, localAction: action,
            },
            // 手动检查且允许弹：哪怕已进中心也重新弹一次（与原弹窗一致）；
            // 自动检查重复发现同版本则只静默更新，不反复打扰
            status.manual && canBanner
              ? { reopen: true, displaySeconds: BANNER_SECONDS }
              : undefined
          );
          break;
        }
        case "downloading":
        case "paused": {
          const paused = status.state === "paused";
          const title = paused ? `更新下载已暂停 v${version}` : `正在下载更新 v${version}`;
          const description = progressSummary(status, paused);
          const action = paused
            ? { label: "继续下载", onClick: () => void resumeUpdate().catch(() => {}) }
            : { label: "查看进度", onClick: goUpdatePage };
          const patch = {
            title, description, iconPreset: "update", category: "update" as const,
            isProgress: true, progressPercent: status.percent ?? 0,
            sticky: false, localAction: action,
          };
          if (exists) {
            // 进度 tick 原地更新：已进中心就只在中心动，横幅还在就横幅上动；
            // 仅状态跳变（刚开始下载/刚暂停）时延长横幅停留
            store.updateLocal(
              id, patch,
              prev !== status.state ? { extendBannerSeconds: BANNER_SECONDS } : undefined
            );
            currentIdRef.current = id;
          } else {
            // 快照直达下载中（自动下载先于 available 被处理）：新推一条
            store.pushLocal({
              id, category: "update", iconPreset: "update", title, description,
              isProgress: true, progressPercent: status.percent ?? 0,
              displaySeconds: BANNER_SECONDS, silent: !canBanner, unread: true,
              localAction: action,
            });
            currentIdRef.current = id;
          }
          break;
        }
        case "downloaded": {
          if (prev === "downloaded" && exists) return;
          const title = `更新已下载完成 v${version}`;
          const description = `v${version} 已准备好，重启后完成安装。`;
          const action = {
            label: "立即安装",
            onClick: () => void quitAndInstall().catch(() => {}),
          };
          ensure(
            {
              id, category: "update", iconPreset: "success", title, description,
              // 完成态仍走进度图标：100% 渲染为满圈绿色环 + 中心打勾
              isProgress: true, progressPercent: 100,
              displaySeconds: BANNER_SECONDS, sticky: canBanner, silent: !canBanner,
              unread: true, localAction: action,
            },
            {
              title, description, iconPreset: "success", category: "update",
              isProgress: true, progressPercent: 100, sticky: canBanner, localAction: action,
            },
            // 关键节点：哪怕已进中心也重新弹横幅并常驻（关提醒/在更新页时不弹）
            canBanner ? { reopen: true, displaySeconds: BANNER_SECONDS } : undefined
          );
          break;
        }
        case "installing": {
          if (exists) {
            store.updateLocal(id, {
              title: `正在安装更新 v${version}`,
              description: "安装完成后将自动重启。",
              isProgress: true, progressPercent: null, sticky: false, localAction: null,
            });
          }
          break;
        }
        case "error": {
          if (prev === "error") return;
          // 只在「确有更新流程」时提示：无目标版本且本会话没推过更新通知的
          // 检查失败不打扰（更新页/设置里仍能看到错误）
          if (!exists && !status.version) return;
          const title = version ? `更新失败 v${version}` : "更新失败";
          const description = (status.error || "更新过程中出现错误，请稍后重试。").slice(0, 160);
          const action = { label: "查看详情", onClick: goUpdatePage };
          ensure(
            {
              id, category: "update", iconPreset: "error", title, description,
              displaySeconds: BANNER_SECONDS, silent: !canBanner, unread: true,
              localAction: action,
            },
            {
              title, description, iconPreset: "error", category: "update",
              isProgress: false, progressPercent: null, sticky: false, localAction: action,
            },
            canBanner ? { reopen: true, displaySeconds: BANNER_SECONDS } : undefined
          );
          break;
        }
        case "not-available": {
          // 已是最新：撤掉之前那条「有更新」通知
          if (currentIdRef.current) {
            store.remove(currentIdRef.current);
            currentIdRef.current = null;
          }
          versionRef.current = "";
          break;
        }
        default:
          break;
      }
    };

    const unsub = onUpdateStatus(handle);
    // 兜底快照：启动静默检查的广播可能早于本组件订阅
    getUpdateState().then(handle).catch(() => {});
    return unsub;
  }, []);

  return null;
}
