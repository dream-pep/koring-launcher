import { useState, useEffect } from "react";
import { BUILD_MODE } from "@/lib/mode";
import { BUILD_COMMIT, BUILD_ID } from "@/lib/buildInfo";
import { ExternalLink, GitFork, RotateCcw } from "lucide-react";
import { Link } from "@heroui/react";
import { useConfigStore } from "@/stores/configStore";
import { useDevStore } from "@/stores/devStore";
import { SettingCard, SettingRow, SettingSwitch, PageHeader, SectionTitle } from "@/components/setting";
import { ServiceStatusBadge } from "@/components/system/ServiceStatusBadge";
import { Button } from "@/components/ui/button";
import { getDeviceId, type DeviceIdentity } from "@/api/system";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";

const modeLabels: Record<string, string> = {
  dev: "开发版",
  beta: "测试版",
  run: "正式版",
};

const GITHUB_URL = "https://github.com/lingke-net/koring-launcher";
const OFFICIAL_URL = "https://koring.space";

interface AboutSettingProps {
  /** 当前子页是否处于活动状态：只有活动的版本卡参与共享元素过渡，避免 keep-alive 下重名 */
  sharedTransition?: boolean;
}

export function AboutSetting(_props: AboutSettingProps) {
  const [open, setOpen] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const canConfirm = countdown <= 0;

  const adv = useConfigStore((s) => s.config.advanced);
  const setAdvanced = useConfigStore((s) => s.setAdvanced);
  // 开发者工具的临时覆盖（不写配置，重启恢复）：与 VersionCard 共用同一份预览版本名称
  const previewVersionLabel = useDevStore((s) => s.previewVersionLabel);

  // 设备识别码 = SMBIOS UUID（Account API 用来追踪本机的标识）；
  // 取不到 SMBIOS 时主进程会回退到组合指纹，这里据实标注来源
  const [device, setDevice] = useState<DeviceIdentity | null>(null);
  useEffect(() => {
    let cancelled = false;
    getDeviceId()
      .then((d) => {
        if (!cancelled) setDevice(d);
      })
      .catch(() => {
        if (!cancelled) setDevice(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const deviceIdValue = device?.smbiosUuid || device?.deviceId || "—";
  const deviceIdDesc =
    device?.smbiosSource === 'openudid'
      ? "设备追踪ID · OpenUDID（macOS 隐私限制下由应用生成并持久化）"
      : device?.smbiosUuid
        ? "设备追踪ID · SMBIOS UUID"
        : device?.deviceId
          ? "设备追踪ID · 设备指纹（未取到 SMBIOS UUID）"
          : "设备追踪ID · SMBIOS UUID";

  useEffect(() => {
    if (!open) return;
    setCountdown(5);
  }, [open]);

  useEffect(() => {
    if (!open || countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [open, countdown]);

  const openLink = (url: string) => {
    window.electronAPI?.openExternal(url);
  };

  const handleConfirm = () => {
    window.electronAPI?.resetConfig();
  };

  return (
    <div>
      <PageHeader title="关于" desc="查看版本信息、更新状态与项目相关链接" />

      <div className="space-y-6">
        {/* 设置页：整卡可点击跳转更新页，显示「查看更新」。
            keep-alive 下只有活动子页的卡带 view-transition-name（见 home.tsx 同款处理）。
        <VersionCard isSettingPage noViewTransition={!sharedTransition} /> */}

        <div>
          <SectionTitle>项目信息</SectionTitle>
          <div className="space-y-3">
            <SettingCard>
              <SettingRow label="应用名称" desc="Koring Launcher Community">
                <span className="text-[13px] text-muted-foreground">Lingke Network 提供技术支持</span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="动画引擎版本" desc="Koring CraeKote Animation Engine">
                <span className="text-[13px] text-muted-foreground">2.0.2</span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="陶瓦·联机组件" desc="Terracotta 联机">
                <span className="text-[13px] text-muted-foreground">AGPL 许可</span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="以太·联机组件" desc="Ether Link 联机">
                <span className="text-[13px] text-muted-foreground">未安装</span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="构建模式">
                <span className="text-[13px] text-muted-foreground">{previewVersionLabel ?? modeLabels[BUILD_MODE] ?? BUILD_MODE}</span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="构建来源" desc="构建所用的 commit 与编译号（CI 构建）">
                <span className="text-[13px] text-muted-foreground font-mono">
                  {BUILD_COMMIT ? `commit ${BUILD_COMMIT}` : "本地构建"}
                  {BUILD_ID !== "local" ? ` · #${BUILD_ID}` : ""}
                </span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="运行模式" desc="该模式与应用编译打包时的参数相关">
                <span className="text-[13px] text-muted-foreground">市场发行</span>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="设备识别码" desc={deviceIdDesc}>
                <span className="text-[13px] text-muted-foreground font-mono">
                  {deviceIdValue}
                </span>
              </SettingRow>
            </SettingCard>
          </div>
        </div>

        <div>
          <SectionTitle>调试</SectionTitle>
          <div className="space-y-3">
            <SettingCard>
              <SettingSwitch
                label="调试模式"
                desc="在控制台输出详细日志，可能影响性能"
                checked={adv?.debugMode ?? false}
                onChange={(v) => setAdvanced({ debugMode: v })}
              />
            </SettingCard>
          </div>
        </div>

        <div>
          <SectionTitle>服务状态</SectionTitle>
          <div className="space-y-3">
            <SettingCard>
              <SettingRow
                label="Koring 服务状态"
                desc="来自 status.koring.space 的实时状态，点击徽章可查看详情"
              >
                <ServiceStatusBadge />
              </SettingRow>
            </SettingCard>
          </div>
        </div>

        <div>
          <SectionTitle>相关链接</SectionTitle>
          <div className="space-y-3">
            <SettingCard>
              <SettingRow label="GitHub 仓库" desc="查看源代码、提交 Issue">
                <Link onPress={() => openLink(GITHUB_URL)}>
                  <GitFork className="w-4 h-4" />
                  打开
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </SettingRow>
            </SettingCard>
            <SettingCard>
              <SettingRow label="官方网站" desc="了解更多功能与文档">
                <Link onPress={() => openLink(OFFICIAL_URL)}>
                  访问
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </SettingRow>
            </SettingCard>
          </div>
        </div>

        <div>
          <SectionTitle>危险操作</SectionTitle>
          <SettingCard>
            <SettingRow label="还原所有设置" desc="删除所有配置文件并重启应用">
              <AlertDialog open={open} onOpenChange={setOpen}>
                <AlertDialogTrigger
                  render={
                    <Button variant="destructive" size="sm">
                      <RotateCcw className="w-4 h-4" />
                      还原
                    </Button>
                  }
                />
                <AlertDialogContent size="sm">
                  <AlertDialogHeader>
                    <AlertDialogTitle>您确定要还原所有配置吗？</AlertDialogTitle>
                    <AlertDialogDescription>
                      您还原后，您的实例将会保留，但是所有个性化配置将全部丢失，并且需要重新进行激活
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={!canConfirm}
                      onClick={handleConfirm}
                    >
                      {countdown > 0 ? `确认还原 (${countdown}s)` : "确认还原"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </SettingRow>
          </SettingCard>
        </div>
      </div>
    </div>
  );
}
