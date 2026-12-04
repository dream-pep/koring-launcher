//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Input, Modal } from "@heroui/react";
import { Loader2, Box, Check } from "lucide-react";
import { toast } from "@/lib/toast";
import { useConfigStore } from "@/stores/configStore";
import { useTaskStore } from "@/stores/taskStore";
import {
  checkInstanceName,
  getLoaderCatalog,
  type InstanceNameCheck,
  type InstanceRuntime,
  type LoaderOption,
  type LoaderType,
} from "@/api/instance";

const LOADER_DESCRIPTIONS: Record<LoaderType, string> = {
  none: "纯净 Minecraft，无需模组加载器",
  fabric: "轻量快速，适合性能优化与辅助模组",
  quilt: "面向社区的轻量模组加载器",
  forge: "兼容大量经典模组",
  neoforged: "Forge 的现代化分支",
};

interface InstallDialogProps {
  versionId: string | null;
  onClose: () => void;
}

export function InstallDialog({ versionId, onClose }: InstallDialogProps) {
  const gameDir = useConfigStore((s) => s.config.game.gameDir);
  const { addSidecarTask } = useTaskStore();

  const [step, setStep] = useState(0);
  const [instanceName, setInstanceName] = useState("");
  const [loader, setLoader] = useState<LoaderType>("none");
  const [loaderVersion, setLoaderVersion] = useState("");
  const [loaderOptions, setLoaderOptions] = useState<LoaderOption[]>([]);
  const [loadingLoaders, setLoadingLoaders] = useState(false);
  const [loaderError, setLoaderError] = useState<string | null>(null);
  const [loaderRetryToken, setLoaderRetryToken] = useState(0);
  const [installing, setInstalling] = useState(false);
  const [nameCheck, setNameCheck] = useState<InstanceNameCheck | null>(null);
  const [checkingName, setCheckingName] = useState(false);
  const [nameCheckError, setNameCheckError] = useState<string | null>(null);
  // 关闭动画期间保留版本号，避免内容提前消失
  const [displayVersion, setDisplayVersion] = useState<string | null>(null);

  // 弹窗打开时用版本号预填名称
  useEffect(() => {
    if (versionId) {
      setDisplayVersion(versionId);
      setInstanceName(versionId);
      setStep(0);
      setLoader("none");
      setLoaderVersion("");
      setLoaderOptions([]);
      setLoaderError(null);
      setNameCheck(null);
      setNameCheckError(null);
      setInstalling(false);
    }
  }, [versionId]);

  useEffect(() => {
    if (!versionId) return;
    let cancelled = false;
    setLoadingLoaders(true);
    setLoaderError(null);
    getLoaderCatalog(versionId)
      .then((options) => {
        if (!cancelled) setLoaderOptions(options);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setLoaderError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLoaders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [versionId, loaderRetryToken]);

  useEffect(() => {
    if (!versionId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!instanceName.trim()) {
        setNameCheck(null);
        setNameCheckError(null);
        setCheckingName(false);
        return;
      }

      setCheckingName(true);
      setNameCheckError(null);
      checkInstanceName(instanceName, gameDir)
        .then((result) => {
          if (!cancelled) setNameCheck(result);
        })
        .catch((cause: unknown) => {
          if (!cancelled) {
            setNameCheck(null);
            setNameCheckError(cause instanceof Error ? cause.message : String(cause));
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
  }, [instanceName, gameDir, versionId]);

  const selectedLoader = loaderOptions.find((option) => option.type === loader);

  useEffect(() => {
    if (!selectedLoader?.requiresVersion) {
      setLoaderVersion("");
      return;
    }
    if (selectedLoader.versions.length > 0) {
      setLoaderVersion((current) =>
        selectedLoader.versions.includes(current)
          ? current
          : selectedLoader.latest ?? selectedLoader.versions[0],
      );
    } else {
      setLoaderVersion("");
    }
  }, [selectedLoader]);

  const steps = ["命名实例", "选择加载器", "加载器版本", "确认配置"];

  // 点击"安装"→提交到任务队列
  const handleInstall = () => {
    if (!versionId || !nameCheck?.available || checkingName || !selectedLoader) return;
    if (
      selectedLoader.requiresVersion &&
      (!loaderVersion.trim() ||
        (selectedLoader.versions.length > 0 && !selectedLoader.versions.includes(loaderVersion)))
    ) {
      return;
    }
    const runtime: InstanceRuntime = { minecraft: versionId };
    if (loader === "forge") runtime.forge = loaderVersion;
    else if (loader === "fabric") runtime.fabricLoader = loaderVersion;
    else if (loader === "quilt") runtime.quiltLoader = loaderVersion;
    else if (loader === "neoforged") runtime.neoForged = loaderVersion;

    setInstalling(true);

    const loaderInfo = loader === "none" ? "" : ` (${selectedLoader.label} ${loaderVersion})`;

    // 加入任务队列
    addSidecarTask({
      type: "install",
      title: `创建实例：${nameCheck.normalized}`,
      description: `Minecraft ${versionId}${loaderInfo}`,
      executorName: "install",
      params: {
        name: nameCheck.normalized,
        gamePath: gameDir,
        runtime,
        description: nameCheck.normalized,
      },
    });

    toast.success("安装任务已加入队列，可在任务面板查看进度");
    onClose();
  };

  const valid =
    Boolean(nameCheck?.available) &&
    nameCheck?.name === instanceName &&
    !checkingName &&
    !nameCheckError;
  const selectedLoaderUnavailable =
    Boolean(selectedLoader) &&
    (!selectedLoader!.supported ||
      (Boolean(selectedLoader!.requiresVersion) &&
        selectedLoader!.versions.length === 0 &&
        !selectedLoader!.note?.includes("获取失败")));

  // Modal 通过 Portal 渲染到 body，确保全屏覆盖而不被内容区裁剪
  return createPortal(
    <Modal.Root isOpen={!!versionId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Modal.Backdrop variant="blur" isDismissable>
        <Modal.Container placement="center">
          <Modal.Dialog className="rounded-2xl">{/* ... 内容不变 ... */}
            <Modal.CloseTrigger />

            {/* 头部 */}
            <Modal.Header className="flex items-center gap-2">
              <Box className="w-4.5 h-4.5 text-primary" />
              <Modal.Heading className="text-base font-semibold">
                安装 Minecraft {displayVersion}
              </Modal.Heading>
            </Modal.Header>

            <Modal.Body className="max-h-[55vh] overflow-y-auto scroll-area">
              {/* 步骤指示器 */}
              <div className="flex items-center gap-1.5 pb-4">
                {steps.map((label, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
                        i === step
                          ? "bg-primary text-primary-foreground"
                          : i < step
                          ? "bg-primary/20 text-primary"
                          : "bg-foreground/[0.06] dark:bg-white/[0.06] text-muted-foreground"
                      }`}
                    >
                      {i < step ? <Check className="w-3 h-3" /> : i + 1}
                    </div>
                    <span className={`text-[11px] ${i === step ? "text-foreground font-medium" : "text-muted-foreground"} hidden sm:inline`}>
                      {label}
                    </span>
                    {i < 3 && <div className="w-5 h-px bg-border/40 hidden sm:block" />}
                  </div>
                ))}
              </div>

              {/* 步骤内容 */}
              <div className="space-y-5">
                {step === 0 && (
                  <div className="space-y-3 setting-page-enter">
                    <p className="text-[13px] text-muted-foreground">为新实例命名，默认为版本号</p>
                    <Input
                      fullWidth
                      placeholder="实例名称（如 survival-world）"
                      aria-label="实例名称"
                      value={instanceName}
                      onChange={(e) => setInstanceName(e.target.value)}
                      autoFocus
                    />
                    <p
                      className={`min-h-4 text-xs ${
                        nameCheckError || nameCheck?.available === false
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }`}
                      role={nameCheckError || nameCheck?.available === false ? "alert" : undefined}
                    >
                      {checkingName
                        ? "正在检查名称…"
                        : nameCheckError
                          ? `暂时无法检查名称：${nameCheckError}`
                          : nameCheck?.available === false
                            ? nameCheck.reason
                            : nameCheck?.available
                              ? `将创建到 ${nameCheck.path}`
                              : "名称会在安装前检查格式和是否已被占用"}
                    </p>
                  </div>
                )}

                {step === 1 && (
                  <div className="space-y-2 setting-page-enter">
                    <p className="text-[13px] text-muted-foreground mb-1">选择加载器</p>
                    {loaderError && (
                      <div className="flex items-center gap-3 rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">
                        <span className="min-w-0 flex-1">加载器列表暂不可用：{loaderError}</span>
                        <Button size="sm" variant="ghost" onPress={() => setLoaderRetryToken((value) => value + 1)}>
                          重试
                        </Button>
                      </div>
                    )}
                    {loadingLoaders ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        正在检查该 Minecraft 版本的兼容加载器…
                      </div>
                    ) : loaderOptions.map((opt) => {
                      const active = loader === opt.type;
                      const unavailable =
                        !opt.supported ||
                        opt.requiresVersion &&
                        opt.versions.length === 0 &&
                        !opt.note?.includes("获取失败");
                      return (
                        <button
                          key={opt.type}
                          type="button"
                          disabled={unavailable}
                          onClick={() => setLoader(opt.type)}
                          className={`w-full text-left px-4 py-3 rounded-xl border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                            active
                              ? "border-primary bg-primary/10"
                              : "border-border/40 dark:border-white/[0.06] hover:border-primary/30"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <p className={`text-[13.5px] font-semibold ${active ? "text-primary" : "text-foreground"}`}>
                              {opt.label}
                            </p>
                            <Check className={`w-4 h-4 ${active ? "text-primary" : "text-transparent"}`} />
                          </div>
                          <p className="text-[11.5px] text-muted-foreground/70 mt-0.5">
                            {LOADER_DESCRIPTIONS[opt.type]}
                            {opt.note ? ` · ${opt.note}` : ""}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {step === 2 && selectedLoader?.requiresVersion && (
                  <div className="space-y-3 setting-page-enter">
                    <p className="text-[13px] text-muted-foreground">
                      选择 {selectedLoader.label} 版本
                    </p>
                    {selectedLoader.versions.length > 0 ? (
                      <select
                        aria-label={`${selectedLoader.label} 版本`}
                        value={loaderVersion}
                        onChange={(event) => setLoaderVersion(event.target.value)}
                        className="h-10 w-full rounded-xl border border-border/50 bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                      >
                        {selectedLoader.versions.map((version) => (
                          <option key={version} value={version}>{version}</option>
                        ))}
                      </select>
                    ) : selectedLoader.note?.includes("获取失败") ? (
                      <>
                        <Input
                          fullWidth
                          aria-label={`${selectedLoader.label} 版本号`}
                          placeholder="输入具体版本号"
                          value={loaderVersion}
                          onChange={(e) => setLoaderVersion(e.target.value)}
                          autoFocus
                        />
                        <p className="text-[11px] text-muted-foreground/70">
                          暂时无法获取版本目录，请从加载器官方发布页确认版本号。
                        </p>
                      </>
                    ) : (
                      <p className="rounded-xl border border-border/50 px-4 py-5 text-sm text-muted-foreground">
                        {selectedLoader.note ?? `该 Minecraft 版本暂无可用的 ${selectedLoader.label} 版本。`}
                      </p>
                    )}
                  </div>
                )}

                {step === 2 && !selectedLoader?.requiresVersion && (
                  <div className="py-6 text-center setting-page-enter">
                    <Box className="w-8 h-8 mx-auto text-muted-foreground/30" />
                    <p className="text-[13px] text-muted-foreground mt-3">原版 Minecraft 无需加载器</p>
                    <p className="text-[12px] text-muted-foreground/60 mt-1">直接点击下一步进入确认</p>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-3 setting-page-enter">
                    <p className="text-[14px] font-semibold text-foreground text-center">请确认配置</p>
                    <div className="rounded-xl border border-border/40 dark:border-white/[0.06] bg-foreground/[0.02] dark:bg-white/[0.02] divide-y divide-border/30 dark:divide-white/[0.05]">
                      <ConfigRow label="Minecraft 版本" value={displayVersion ?? ""} />
                      <ConfigRow label="实例名称" value={nameCheck?.normalized ?? instanceName} />
                      <ConfigRow label="模组加载器" value={selectedLoader?.label ?? "原版"} />
                      {selectedLoader?.requiresVersion && (
                        <ConfigRow label="加载器版本" value={loaderVersion} />
                      )}
                      <ConfigRow
                        label="安装位置"
                        value={`${gameDir}\\instances\\${nameCheck?.normalized ?? instanceName}`}
                      />
                    </div>
                  </div>
                )}
              </div>
            </Modal.Body>

            {/* 底部操作 */}
            <Modal.Footer className="flex items-center justify-between">
              <div>
                {step > 0 && (
                  <Button variant="ghost" onPress={() => setStep(step - 1)}>上一步</Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" onPress={onClose}>取消</Button>
                {step < 3 ? (
                  <Button
                    onPress={() => setStep(step + 1)}
                    isDisabled={
                      (step === 0 && !valid) ||
                      (step === 1 && (!selectedLoader || loadingLoaders)) ||
                      (step === 2 &&
                        Boolean(selectedLoader?.requiresVersion) &&
                        (!loaderVersion.trim() || selectedLoaderUnavailable))
                    }
                  >
                    下一步
                  </Button>
                ) : (
                  <Button onPress={handleInstall} isDisabled={installing || !valid || !selectedLoader}>
                    {installing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    加入安装队列
                  </Button>
                )}
              </div>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>,
    document.body,
  );
}

function ConfigRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <span className="max-w-[65%] break-all text-right text-[13px] font-medium text-foreground">{value}</span>
    </div>
  );
}
