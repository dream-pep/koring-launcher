import { useEffect, useMemo, useState } from "react";
import { Download, FolderOpen, Loader2, Package, X } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ModProjectType, ModSearchResult, ModVersionResult } from "@/api/mods";
import { useModsStore } from "@/stores/modsStore";
import { useInstanceStore } from "@/stores/instanceStore";
import { useConfigStore } from "@/stores/configStore";
import { useTaskStore } from "@/stores/taskStore";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { ManagedImage } from "@/resources/ManagedImage";

export interface ModpackDraft {
  project: ModSearchResult;
  version: ModVersionResult;
}

interface ResourceInstallDialogProps {
  project: ModSearchResult | null;
  projectType: ModProjectType;
  gameVersion?: string;
  loader?: string;
  onClose: () => void;
  /** 整合包选择版本后，继续到新建实例弹窗 */
  onModpackContinue?: (draft: ModpackDraft) => void;
}

const NO_VERSIONS: ModVersionResult[] = [];

const TYPE_LABEL: Record<ModProjectType, string> = {
  mod: "Mod",
  resourcepack: "资源包",
  shader: "光影",
  modpack: "整合包",
};

export function ResourceInstallDialog({
  project,
  projectType,
  gameVersion,
  loader,
  onClose,
  onModpackContinue,
}: ResourceInstallDialogProps) {
  const { modVersions: storeVersions, versionsProjectId, getVersions, loading, error, clearError } = useModsStore();
  const { instances, fetchInstances, loading: instancesLoading, error: instancesError } =
    useInstanceStore();
  const gameDir = useConfigStore((s) => s.config.game.gameDir);
  const addSidecarTask = useTaskStore((s) => s.addSidecarTask);
  const typeLabel = TYPE_LABEL[projectType];

  const [displayProject, setDisplayProject] = useState(project);
  useEffect(() => {
    if (project) setDisplayProject(project);
  }, [project]);
  const activeProject = project ?? displayProject;
  // 只用属于当前项目的版本列表：快速关掉 A 再打开 B 时，A 的列表不能被当成 B 的
  const modVersions = versionsProjectId === activeProject?.id ? storeVersions : NO_VERSIONS;

  const [selectedVersion, setSelectedVersion] = useState<ModVersionResult | null>(null);
  const [selectedInstance, setSelectedInstance] = useState("");

  useEffect(() => {
    if (!project) return;
    setSelectedVersion(null);
    clearError();
    getVersions(project.id, gameVersion, loader, project.source);
  }, [project, gameVersion, loader, getVersions, clearError]);

  useEffect(() => {
    if (!project) return;
    fetchInstances(gameDir);
  }, [project, gameDir, fetchInstances]);

  useEffect(() => {
    if (!selectedInstance && instances.length > 0) setSelectedInstance(instances[0].name);
  }, [instances, selectedInstance]);

  useEffect(() => {
    if (modVersions.length === 0) return;
    if (!selectedVersion || !modVersions.includes(selectedVersion)) setSelectedVersion(modVersions[0]);
  }, [modVersions, selectedVersion]);

  const visibleVersions = useMemo(() => {
    if (!gameVersion && !loader) return modVersions;
    return modVersions.filter((version) => {
      const matchVersion = !gameVersion || version.gameVersions.includes(gameVersion);
      const matchLoader = !loader || version.loaders.includes(loader);
      return matchVersion && matchLoader;
    });
  }, [modVersions, gameVersion, loader]);

  if (!activeProject) return null;

  const handleInstall = () => {
    if (!selectedVersion || !modVersions.includes(selectedVersion)) {
      toast.warning("请先选择一个版本");
      return;
    }

    if (projectType === "modpack") {
      if (!onModpackContinue) return;
      onModpackContinue({ project: activeProject, version: selectedVersion });
      onClose();
      return;
    }

    if (!selectedInstance) {
      toast.warning("请先选择一个目标实例");
      return;
    }
    const target = instances.find((instance) => instance.name === selectedInstance);
    if (!target) {
      toast.warning("目标实例不存在");
      return;
    }

    addSidecarTask({
      type: "install",
      title: `安装${typeLabel}：${activeProject.name}`,
      description: `${selectedVersion.versionNumber || selectedVersion.name} → ${target.config.description || target.name}`,
      executorName: "install-content",
      pauseSupported: false,
      params: {
        projectId: activeProject.id,
        versionId: selectedVersion.id,
        gamePath: target.path,
        source: activeProject.source,
        projectType,
      },
    });
    toast.success("安装任务已加入队列，可在任务队列查看进度");
    onClose();
  };

  const noInstances = !instancesLoading && instances.length === 0;
  const canInstall = Boolean(selectedVersion) && (projectType === "modpack" || Boolean(selectedInstance));

  return (
    <Modal
      open={Boolean(project)}
      onClose={onClose}
      labelledBy="resource-install-title"
      className="max-w-xl"
    >
      <div className="flex items-center justify-between border-b border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <div className="flex min-w-0 items-center gap-3">
          {activeProject.iconUrl ? (
            <ManagedImage
              source={activeProject.iconUrl}
              maxDimension={96}
              alt={activeProject.name}
              className="h-9 w-9 shrink-0 rounded-lg object-cover"
              errorFallback={
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] dark:bg-white/[0.05]">
                  <Package className="h-4.5 w-4.5 text-muted-foreground/50" />
                </div>
              }
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] dark:bg-white/[0.05]">
              <Package className="h-4.5 w-4.5 text-muted-foreground/50" />
            </div>
          )}
          <div className="min-w-0">
            <h2 id="resource-install-title" className="truncate text-base font-semibold text-foreground">
              安装{typeLabel} · {activeProject.name}
            </h2>
            <p className="truncate text-[11px] text-muted-foreground">{activeProject.description}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="关闭">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="max-h-[55vh] space-y-5 overflow-y-auto scroll-area px-6 py-5">
        <div>
          <p className="mb-2.5 text-sm font-medium text-foreground">选择版本</p>
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground/70">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在加载兼容版本…
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <p className="text-sm text-destructive" role="alert">
                版本列表加载失败：{error}
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => project && getVersions(project.id, gameVersion, loader, project.source)}
              >
                重试
              </Button>
            </div>
          ) : visibleVersions.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground/60">
              {modVersions.length === 0 ? "此资源暂无可用版本" : "这个筛选条件下没有可用版本"}
            </div>
          ) : (
            <div className="space-y-1.5">
              {visibleVersions.slice(0, 12).map((version) => {
                const active = selectedVersion?.id === version.id;
                return (
                  <button
                    key={version.id}
                    type="button"
                    onClick={() => setSelectedVersion(version)}
                    className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? "border-primary bg-primary/10"
                        : "border-border/40 hover:border-primary/30 dark:border-white/[0.06]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`truncate text-[13px] font-medium ${active ? "text-primary" : "text-foreground"}`}>
                        {version.versionNumber || version.name}
                      </span>
                      {version.loaders.length > 0 && (
                        <span className="shrink-0 rounded bg-foreground/[0.05] px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {version.loaders.join("/")}
                        </span>
                      )}
                    </div>
                    {version.gameVersions.length > 0 && (
                      <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground/70">
                        支持 {version.gameVersions.slice(0, 6).join(", ")}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {projectType === "modpack" ? (
          <p className="rounded-lg border border-border/40 bg-muted/20 px-3 py-2 text-[12px] text-muted-foreground">
            接下来会为这个整合包创建一个新实例。
          </p>
        ) : (
          <div>
            <p className="mb-2.5 text-sm font-medium text-foreground">安装到实例</p>
            {instancesError && (
              <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">
                <span>实例列表加载失败：{instancesError}</span>
                <Button size="sm" variant="ghost" onClick={() => fetchInstances(gameDir)}>
                  重试
                </Button>
              </div>
            )}
            {instancesLoading && instances.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-[13px] text-muted-foreground/60">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在加载实例…
              </div>
            ) : noInstances ? (
              <div className="flex items-center justify-center gap-2 py-6 text-[13px] text-muted-foreground/60">
                <FolderOpen className="h-4 w-4" />
                暂无实例，请先新建实例
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {instances.map((instance) => {
                  const active = selectedInstance === instance.name;
                  return (
                    <button
                      key={instance.name}
                      type="button"
                      onClick={() => setSelectedInstance(instance.name)}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        active
                          ? "border-primary bg-primary/10"
                          : "border-border/40 hover:border-primary/30 dark:border-white/[0.06]"
                      }`}
                    >
                      <p className={`truncate text-[13px] font-medium ${active ? "text-primary" : "text-foreground"}`}>
                        {instance.config.description || instance.name}
                      </p>
                      <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground/70">
                        {instance.config.runtime.minecraft} · {instance.name}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <p className="truncate text-[12px] text-muted-foreground/70">
          {selectedVersion?.files[0]?.filename
            ? `文件：${selectedVersion.files[0].filename}`
            : "选择版本后继续"}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={handleInstall} disabled={!canInstall}>
            <Download className="h-3.5 w-3.5" />
            {projectType === "modpack" ? "继续" : "加入任务队列"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
