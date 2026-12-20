import { useEffect, useMemo, useState } from "react";
import { Box, Check, Loader2, Package, Plus, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { useConfigStore } from "@/stores/configStore";
import { useTaskStore } from "@/stores/taskStore";
import { useRouteStore } from "@/stores/routeStore";
import {
  checkInstanceName,
  getLoaderCatalog,
  getMinecraftVersionList,
  type InstanceNameCheck,
  type InstanceRuntime,
  type LoaderOption,
  type LoaderType,
} from "@/api/instance";
import type { ModSearchResult, ModVersionResult } from "@/api/mods";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface ModpackSelection {
  project: ModSearchResult;
  version: ModVersionResult;
}

type DialogStep = "type" | "custom" | "modpack";

interface CreateInstanceDialogProps {
  open: boolean;
  /** 从「游戏版本」列表打开时带入的 Minecraft 版本 */
  initialVersion?: string | null;
  /** 从资源页整合包打开时带入的项目与版本 */
  modpack?: ModpackSelection | null;
  onClose: () => void;
  onCreated?: (instanceName: string) => void;
}

const CREATE_METHODS = [
  {
    value: "custom" as const,
    title: "自定义创建",
    description: "选择 Minecraft 版本与加载器，创建后可直接进入安装。",
    icon: Plus,
  },
];

export function CreateInstanceDialog({
  open,
  initialVersion,
  modpack,
  onClose,
  onCreated,
}: CreateInstanceDialogProps) {
  const gameDir = useConfigStore((s) => s.config.game.gameDir);
  const addSidecarTask = useTaskStore((s) => s.addSidecarTask);
  const navigate = useRouteStore((s) => s.navigate);

  const [step, setStep] = useState<DialogStep>("custom");
  const [instanceName, setInstanceName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [nameCheck, setNameCheck] = useState<InstanceNameCheck | null>(null);
  const [checkingName, setCheckingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [mcVersions, setMcVersions] = useState<string[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [mcVersion, setMcVersion] = useState("");
  const [loaderOptions, setLoaderOptions] = useState<LoaderOption[]>([]);
  const [loadingLoaders, setLoadingLoaders] = useState(false);
  const [loader, setLoader] = useState<LoaderType>("none");
  const [loaderVersion, setLoaderVersion] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // 每次打开时重置为对应的创建方式
  useEffect(() => {
    if (!open) return;
    setSubmitting(false);
    setNameCheck(null);
    setNameError(null);
    setLoader("none");
    setLoaderVersion("");
    setLoaderOptions([]);
    setDisplayName("");
    setInstanceName(modpack?.project.name ? modpack.project.name : initialVersion ?? "");

    if (modpack) {
      setStep("modpack");
    } else if (initialVersion) {
      setStep("custom");
      setMcVersion(initialVersion);
    } else {
      setStep("type");
      setMcVersion("");
    }
  }, [open, modpack, initialVersion]);

  // 打开自定义创建时加载版本列表
  useEffect(() => {
    if (!open || step !== "custom") return;
    let cancelled = false;
    setVersionsLoading(true);
    getMinecraftVersionList("release")
      .then((result) => {
        if (cancelled) return;
        const ids = result.versions.map((version) => version.id);
        setMcVersions(ids);
        setMcVersion((current) => current || result.latest.release || ids[0] || "");
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "获取版本列表失败");
        }
      })
      .finally(() => {
        if (!cancelled) setVersionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, step]);

  // 切换 Minecraft 版本后加载对应的加载器
  useEffect(() => {
    if (!open || step !== "custom" || !mcVersion) return;
    let cancelled = false;
    setLoadingLoaders(true);
    setLoaderOptions([]);
    setLoader("none");
    setLoaderVersion("");
    getLoaderCatalog(mcVersion)
      .then((options) => {
        if (!cancelled) setLoaderOptions(options.filter((option) => option.supported));
      })
      .catch(() => {
        if (!cancelled) setLoaderOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingLoaders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, step, mcVersion]);

  const selectedLoader = useMemo(
    () => loaderOptions.find((option) => option.type === loader),
    [loaderOptions, loader]
  );

  useEffect(() => {
    if (!selectedLoader?.requiresVersion) {
      setLoaderVersion("");
      return;
    }
    setLoaderVersion((current) => {
      if (selectedLoader.versions.includes(current)) return current;
      return selectedLoader.latest ?? selectedLoader.versions[0] ?? "";
    });
  }, [selectedLoader]);

  // 实例名称检查（防抖）
  useEffect(() => {
    if (!open || (step !== "custom" && step !== "modpack")) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!instanceName.trim()) {
        setNameCheck(null);
        setCheckingName(false);
        return;
      }
      setCheckingName(true);
      setNameError(null);
      checkInstanceName(instanceName, gameDir)
        .then((result) => {
          if (!cancelled) setNameCheck(result);
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setNameCheck(null);
            setNameError(error instanceof Error ? error.message : "校验名称失败");
          }
        })
        .finally(() => {
          if (!cancelled) setCheckingName(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, step, instanceName, gameDir]);

  if (!open) return null;

  const nameUnavailable = Boolean(nameCheck && !nameCheck.available);
  const nameValue = nameCheck?.normalized || instanceName.trim();
  const loaderReady =
    step !== "custom" ||
    !selectedLoader?.requiresVersion ||
    Boolean(loaderVersion);

  const canSubmit =
    Boolean(nameValue) &&
    Boolean(nameCheck?.available) &&
    !checkingName &&
    !nameError &&
    loaderReady &&
    (step === "modpack" || (Boolean(mcVersion) && !versionsLoading && !loadingLoaders)) &&
    !submitting;

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleSubmit = () => {
    if (!canSubmit || !nameValue) return;
    setSubmitting(true);

    if (step === "modpack" && modpack) {
      addSidecarTask({
        type: "install",
        title: `安装整合包：${modpack.project.name}`,
        description: `${modpack.version.versionNumber || modpack.version.name} · Minecraft ${
          modpack.version.gameVersions[0] ?? ""
        }`,
        executorName: "install-modpack",
        pauseSupported: false,
        params: {
          projectId: modpack.project.id,
          versionId: modpack.version.id,
          gamePath: gameDir,
          name: nameValue,
        },
      });
      toast.success("整合包安装任务已加入队列");
    } else {
      const runtime: InstanceRuntime = { minecraft: mcVersion };
      if (loader === "forge") runtime.forge = loaderVersion;
      else if (loader === "fabric") runtime.fabricLoader = loaderVersion;
      else if (loader === "quilt") runtime.quiltLoader = loaderVersion;
      else if (loader === "neoforged") runtime.neoForged = loaderVersion;

      const loaderLabel =
        loader === "none" || !selectedLoader ? "原版" : `${selectedLoader.label} ${loaderVersion}`;
      addSidecarTask({
        type: "install",
        title: `创建实例：${nameValue}`,
        description: `Minecraft ${mcVersion} · ${loaderLabel}`,
        executorName: "install",
        params: {
          name: nameValue,
          gamePath: gameDir,
          runtime,
          description: displayName.trim() || undefined,
        },
      });
      toast.success("创建任务已加入任务队列");
    }

    setSubmitting(false);
    onCreated?.(nameValue);
    onClose();
  };

  const title =
    step === "modpack"
      ? "创建整合包实例"
      : step === "type"
        ? "新建实例"
        : "新建实例";

  return (
    <Modal
      open={open}
      onClose={handleClose}
      labelledBy="create-instance-dialog-title"
      className="max-w-xl"
      closeOnBackdrop={!submitting}
      closeOnEscape={!submitting}
    >
      <div className="flex items-center justify-between border-b border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <div className="flex items-center gap-2">
          {step === "modpack" ? (
            <Package className="h-5 w-5 text-primary" />
          ) : (
            <Box className="h-5 w-5 text-primary" />
          )}
          <h2 id="create-instance-dialog-title" className="text-base font-semibold text-foreground">
            {title}
          </h2>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={handleClose} aria-label="关闭">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="max-h-[60vh] space-y-5 overflow-y-auto scroll-area px-6 py-5">
        {step === "type" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              选择创建方式。也可以前往资源页，从整合包直接创建实例。
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {CREATE_METHODS.map((method) => {
                const Icon = method.icon;
                return (
                  <button
                    key={method.value}
                    type="button"
                    onClick={() => setStep("custom")}
                    className="rounded-xl border border-border/50 p-4 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 dark:border-white/[0.08]"
                  >
                    <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <span className="block text-sm font-medium text-foreground">{method.title}</span>
                    <span className="mt-1 block text-[12px] leading-relaxed text-muted-foreground">
                      {method.description}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  navigate("store");
                  handleClose();
                }}
                className="rounded-xl border border-border/50 p-4 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 dark:border-white/[0.08]"
              >
                <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Package className="h-4.5 w-4.5" />
                </span>
                <span className="block text-sm font-medium text-foreground">从整合包创建</span>
                <span className="mt-1 block text-[12px] leading-relaxed text-muted-foreground">
                  在资源页选择整合包后创建实例。
                </span>
              </button>
            </div>
          </div>
        )}

        {step === "modpack" && modpack && (
          <div className="space-y-5">
            <div className="flex items-start gap-3 rounded-xl border border-border/40 bg-muted/20 p-3">
              <Package className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{modpack.project.name}</p>
                <p className="mt-0.5 text-[12px] text-muted-foreground">
                  版本 {modpack.version.versionNumber || modpack.version.name}
                  {modpack.version.gameVersions[0] ? ` · Minecraft ${modpack.version.gameVersions[0]}` : ""}
                </p>
              </div>
            </div>
          </div>
        )}

        {(step === "custom" || step === "modpack") && (
          <div>
            <label htmlFor="create-instance-name" className="text-sm font-medium text-foreground">
              实例名称
            </label>
            <Input
              id="create-instance-name"
              className="mt-2 h-10"
              placeholder="例如 survival-1-21"
              autoFocus
              value={instanceName}
              onChange={(event) => setInstanceName(event.target.value)}
            />
            {checkingName ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">正在检查名称…</p>
            ) : nameUnavailable ? (
              <p className="mt-1.5 text-[11px] text-destructive">{nameCheck?.reason}</p>
            ) : nameError ? (
              <p className="mt-1.5 text-[11px] text-destructive">{nameError}</p>
            ) : nameCheck?.available ? (
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-green-600 dark:text-green-400">
                <Check className="h-3 w-3" />
                名称可用
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-muted-foreground">仅限英文、数字与常见连接符。</p>
            )}
          </div>
        )}

        {step === "custom" && (
          <>
            <div>
              <label htmlFor="create-instance-display-name" className="text-sm font-medium text-foreground">
                显示名称（可选）
              </label>
              <Input
                id="create-instance-display-name"
                className="mt-2 h-10"
                placeholder="在实例列表中显示的名称"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-foreground">Minecraft 版本</p>
              <Select value={mcVersion || null} onValueChange={(value) => setMcVersion(value ?? "")}>
                <SelectTrigger aria-label="Minecraft 版本" className="h-10 w-full">
                  <SelectValue placeholder={versionsLoading ? "正在加载版本…" : "选择 Minecraft 版本"} />
                </SelectTrigger>
                <SelectContent>
                  {mcVersions.map((version) => (
                    <SelectItem key={version} value={version}>
                      {version}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-sm font-medium text-foreground">加载器</p>
                <Select
                  value={loader}
                  onValueChange={(value) => setLoader((value ?? "none") as LoaderType)}
                >
                  <SelectTrigger aria-label="加载器" className="h-10 w-full">
                    <SelectValue placeholder={loadingLoaders ? "正在加载…" : "选择加载器"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">原版 Minecraft</SelectItem>
                    {loaderOptions
                      .filter((option) => option.type !== "none")
                      .map((option) => (
                        <SelectItem key={option.type} value={option.type}>
                          {option.label}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              {selectedLoader?.requiresVersion && (
                <div>
                  <p className="mb-2 text-sm font-medium text-foreground">加载器版本</p>
                  <Select value={loaderVersion || null} onValueChange={(value) => setLoaderVersion(value ?? "")}>
                    <SelectTrigger aria-label="加载器版本" className="h-10 w-full">
                      <SelectValue placeholder="选择加载器版本" />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedLoader.versions.slice(0, 50).map((version) => (
                        <SelectItem key={version} value={version}>
                          {version}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <p className="truncate text-[12px] text-muted-foreground/70">
          {step === "modpack"
            ? "创建后会自动下载所需的游戏版本与整合包内容。"
            : "创建后会自动下载游戏文件，可在任务队列查看进度。"}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {step === "custom" && !initialVersion && !modpack && (
            <Button variant="ghost" onClick={() => setStep("type")}>
              返回
            </Button>
          )}
          <Button variant="ghost" onClick={handleClose}>
            取消
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {step === "modpack" ? "创建并安装" : "创建实例"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
