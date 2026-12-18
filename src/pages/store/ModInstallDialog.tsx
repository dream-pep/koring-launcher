//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import { useEffect, useMemo, useState } from "react";
import { Button } from "@heroui/react";
import { X, Loader2, Download, FolderOpen, Package } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ModSearchResult, ModVersionResult } from "@/api/mods";
import { useModsStore } from "@/stores/modsStore";
import { useInstanceStore } from "@/stores/instanceStore";
import { useConfigStore } from "@/stores/configStore";
import { useTaskStore } from "@/stores/taskStore";
import { Modal } from "@/components/ui/modal";
import { ManagedImage } from "@/resources/ManagedImage";

interface ModInstallDialogProps {
  mod: ModSearchResult | null;
  gameVersion?: string;
  loader?: string;
  onClose: () => void;
}

export function ModInstallDialog({ mod, gameVersion, loader, onClose }: ModInstallDialogProps) {
  const { modVersions, getVersions, loading, error, clearError } = useModsStore();
  const {
    instances,
    fetchInstances,
    loading: instancesLoading,
    error: instancesError,
  } = useInstanceStore();
  const gameDir = useConfigStore((s) => s.config.game.gameDir);
  const addSidecarTask = useTaskStore((s) => s.addSidecarTask);

  // 关闭时父组件立刻把 mod 置 null，这里保留最后一份数据，让退场动画期间内容不消失
  const [displayMod, setDisplayMod] = useState(mod);
  useEffect(() => {
    if (mod) setDisplayMod(mod);
  }, [mod]);
  const activeMod = mod ?? displayMod;

  const [selectedVersion, setSelectedVersion] = useState<ModVersionResult | null>(null);
  const [selectedInstance, setSelectedInstance] = useState<string>("");
  const [queueing, setQueueing] = useState(false);

  useEffect(() => {
    if (!mod) return;
    setSelectedVersion(null);
    setQueueing(false);
    clearError();
    getVersions(mod.id, gameVersion, loader, mod.source);
  }, [mod, gameVersion, loader, getVersions, clearError]);

  useEffect(() => {
    if (!mod) return;
    fetchInstances(gameDir);
  }, [mod, gameDir, fetchInstances]);

  useEffect(() => {
    if (!selectedInstance && instances.length > 0) {
      setSelectedInstance(instances[0].name);
    }
  }, [instances, selectedInstance]);

  useEffect(() => {
    if (!selectedVersion && modVersions.length > 0) {
      setSelectedVersion(modVersions[0]);
    }
  }, [modVersions, selectedVersion]);

  const visibleVersions = useMemo(() => {
    if (!gameVersion && !loader) return modVersions;
    return modVersions.filter((v) => {
      const matchVersion = !gameVersion || v.gameVersions.includes(gameVersion);
      const matchLoader = !loader || v.loaders.includes(loader);
      return matchVersion && matchLoader;
    });
  }, [modVersions, gameVersion, loader]);

  if (!activeMod) return null;

  const handleInstall = () => {
    if (!selectedVersion) { toast.warning("请先选择一个 Mod 版本"); return; }
    if (!selectedInstance) { toast.warning("请先选择一个目标实例"); return; }
    const target = instances.find((i) => i.name === selectedInstance);
    if (!target) { toast.warning("目标实例不存在"); return; }

    setQueueing(true);
    addSidecarTask({
      type: "install",
      title: `安装 Mod：${activeMod.name}`,
      description: `${selectedVersion.versionNumber || selectedVersion.name} → ${target.config.description || target.name}`,
      executorName: "install-mod",
      pauseSupported: false,
      params: {
        projectId: activeMod.id,
        versionId: selectedVersion.id,
        gamePath: target.path,
        source: activeMod.source,
      },
    });
    toast.success("安装任务已加入队列，可在任务面板查看进度");
    setQueueing(false);
    onClose();
  };

  return (
    <Modal
      open={Boolean(mod)}
      onClose={onClose}
      labelledBy="mod-install-title"
      className="max-w-xl"
    >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border/30 dark:border-white/[0.04]">
          <div className="flex items-center gap-3 min-w-0">
            {activeMod.iconUrl ? (
              <ManagedImage
                source={activeMod.iconUrl}
                maxDimension={96}
                alt={activeMod.name}
                className="w-9 h-9 rounded-lg object-cover shrink-0"
                errorFallback={
                  <div className="w-9 h-9 rounded-lg bg-foreground/[0.05] dark:bg-white/[0.05] flex items-center justify-center shrink-0">
                    <Package className="w-4.5 h-4.5 text-muted-foreground/50" />
                  </div>
                }
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-foreground/[0.05] dark:bg-white/[0.05] flex items-center justify-center shrink-0">
                <Package className="w-4.5 h-4.5 text-muted-foreground/50" />
              </div>
            )}
            <div className="min-w-0">
              <h2 id="mod-install-title" className="text-base font-semibold text-foreground truncate">{activeMod.name}</h2>
              <p className="text-[11px] text-muted-foreground truncate">{activeMod.description}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-foreground/[0.06] transition-colors shrink-0"><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>
        <div className="px-6 py-5 space-y-5 max-h-[55vh] overflow-y-auto scroll-area">
          <div>
            <p className="text-sm font-medium text-foreground mb-2.5">选择版本</p>
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground/70 text-sm">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在加载兼容版本…
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <p className="text-sm text-destructive" role="alert">版本列表加载失败：{error}</p>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => mod && getVersions(mod.id, gameVersion, loader, mod.source)}
                >
                  重试
                </Button>
              </div>
            ) : modVersions.length === 0 ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground/60 text-sm">此资源暂无可用版本</div>
            ) : visibleVersions.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-muted-foreground">没有匹配的版本</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto scroll-area pr-1">
                {visibleVersions.slice(0, 12).map((v) => {
                  const active = selectedVersion?.id === v.id;
                  return (
                    <button key={v.id} onClick={() => setSelectedVersion(v)}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-all ${active ? "border-primary bg-primary/10" : "border-border/40 dark:border-white/[0.06] hover:border-primary/30"}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[13px] font-medium truncate ${active ? "text-primary" : "text-foreground"}`}>{v.versionNumber || v.name}</span>
                        {v.loaders.length > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-foreground/[0.05] text-muted-foreground shrink-0">{v.loaders.join("/")}</span>}
                      </div>
                      {v.gameVersions.length > 0 && <p className="text-[10.5px] text-muted-foreground/70 mt-0.5 truncate">支持: {v.gameVersions.slice(0, 6).join(", ")}</p>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div>
            <p className="text-sm font-medium text-foreground mb-2.5">安装到实例</p>
            {instancesError && (
              <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">
                <span>实例列表加载失败：{instancesError}</span>
                <Button size="sm" variant="ghost" onPress={() => fetchInstances(gameDir)}>
                  重试
                </Button>
              </div>
            )}
            {instancesLoading && instances.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-muted-foreground/60 text-[13px]">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在加载实例…
              </div>
            ) : instances.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-muted-foreground/60 text-[13px]"><FolderOpen className="w-4 h-4" />暂无实例</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {instances.map((inst) => {
                  const active = selectedInstance === inst.name;
                  return (
                    <button key={inst.name} onClick={() => setSelectedInstance(inst.name)}
                      className={`text-left px-3 py-2 rounded-lg border transition-all ${active ? "border-primary bg-primary/10" : "border-border/40 dark:border-white/[0.06] hover:border-primary/30"}`}>
                      <p className={`text-[13px] font-medium truncate ${active ? "text-primary" : "text-foreground"}`}>{inst.config.description || inst.name}</p>
                      <p className="text-[10.5px] text-muted-foreground/70 mt-0.5 truncate">{inst.config.runtime.minecraft} · {inst.name}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between px-6 py-4 border-t border-border/30 dark:border-white/[0.04]">
          <p className="text-[12px] text-muted-foreground/70">{selectedVersion?.files[0]?.filename ? `文件: ${selectedVersion.files[0].filename}` : "选择版本后点击安装"}</p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onPress={onClose}>取消</Button>
            <Button onPress={handleInstall} isDisabled={queueing || !selectedVersion || !selectedInstance || loading || Boolean(error)}>
              {queueing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              加入安装队列
            </Button>
          </div>
        </div>
    </Modal>
  );
}
