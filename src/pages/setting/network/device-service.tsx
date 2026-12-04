import { useCallback, useState } from "react";
import { useConfigStore } from "@/stores/configStore";
import { useConfirmDialogStore } from "@/stores/confirmDialogStore";
import { useDeveloperModeStore } from "@/stores/developerModeStore";
import { useRouteStore } from "@/stores/routeStore";
import { launcherDeviceCheck } from "@/api/launcher-api";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { PageHeader, SectionTitle, SettingCard, SettingRow } from "@/components/setting";
import { toast } from "@/lib/toast";
import {
  KORING_DEVICE_BENEFIT,
  KORING_DEVICE_NOTICE,
} from "@/lib/koring-device";
import { RefreshCw } from "lucide-react";

/**
 * 设置 → 网络 → KoringDevice 服务。
 *
 * 关闭只影响 /device/status 与黑名单判定：
 * /device/report、/device/notifications 与 2 分钟心跳仍然保留。
 */
export function DeviceServiceSetting() {
  const enabled = useConfigStore((s) => s.config.koringDevice?.enabled !== false);
  const setKoringDevice = useConfigStore((s) => s.setKoringDevice);
  const setActivation = useConfigStore((s) => s.setActivation);
  const navigate = useRouteStore((s) => s.navigate);
  const openDialog = useConfirmDialogStore((s) => s.openDialog);

  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  /** 开启后立即做一次状态校验（含黑名单）；命中黑名单直接跳阻断页 */
  const verifyNow = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    try {
      const data = await launcherDeviceCheck({ verifyStatus: true });
      useDeveloperModeStore.getState().apply(data.developer_mode === true);
      if (data.blacklisted) {
        setActivation({
          deviceOk: false,
          checkedAt: Date.now(),
          reason: data.blacklist?.reason ?? "设备已被拉黑",
        });
        navigate("device-blocked");
        return;
      }
      setActivation({ deviceOk: true, checkedAt: Date.now(), reason: "" });
      toast.success("设备状态校验通过");
    } catch (e) {
      toast.warning("设备状态校验未完成", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setChecking(false);
    }
  }, [checking, navigate, setActivation]);

  const handleToggle = (next: boolean) => {
    if (busy) return;

    if (next) {
      void (async () => {
        setBusy(true);
        try {
          await setKoringDevice({ enabled: true });
          toast.success("已开启 KoringDevice 服务");
          await verifyNow();
        } catch (e) {
          toast.error("开启 KoringDevice 服务失败", {
            description: e instanceof Error ? e.message : String(e),
          });
        } finally {
          setBusy(false);
        }
      })();
      return;
    }

    openDialog({
      title: "关闭 KoringDevice 服务",
      description:
        "关闭后将不再校验设备状态与拉黑状态，Koring Link 联机与 Koring Account 将不可用；设备信息上报、设备通知与 2 分钟心跳仍会继续。",
      confirmLabel: "关闭服务",
      onConfirm: () => {
        void (async () => {
          setBusy(true);
          try {
            await setKoringDevice({ enabled: false });
            useDeveloperModeStore.getState().reset();
            toast.success("已关闭 KoringDevice 服务");
          } catch (e) {
            toast.error("关闭 KoringDevice 服务失败", {
              description: e instanceof Error ? e.message : String(e),
            });
          } finally {
            setBusy(false);
          }
        })();
      },
    });
  };

  return (
    <div>
      <PageHeader
        title="KoringDevice 服务"
        desc="设备状态校验、Koring Link 联机与 Koring Account 的依赖服务"
      />

      <div className="space-y-6">
        <div>
          <SectionTitle>服务开关</SectionTitle>
          <SettingCard>
            <SettingRow
              label="启用 KoringDevice 服务"
              desc={
                enabled
                  ? "启动与校验时查询设备状态（含黑名单），可使用 Koring Link 与 Koring Account。"
                  : "不再校验设备状态与拉黑状态；Koring Link 与 Koring Account 不可用。"
              }
            >
              <Switch
                aria-label="启用 KoringDevice 服务"
                checked={enabled}
                disabled={busy}
                onCheckedChange={handleToggle}
              />
            </SettingRow>
          </SettingCard>
        </div>

        <div>
          <SectionTitle>说明</SectionTitle>
          <SettingCard>
            <div className="space-y-3">
              <p className="text-[13px] leading-relaxed text-foreground/80">
                {KORING_DEVICE_BENEFIT}
              </p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                {KORING_DEVICE_NOTICE}
              </p>
            </div>
          </SettingCard>
        </div>

        {enabled ? (
          <div>
            <SectionTitle>验证</SectionTitle>
            <SettingCard>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[13px] font-medium text-foreground">立即校验设备状态</p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    主动请求一次 /device/status，确认设备已登记且未被拉黑。
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={checking}
                  onClick={() => void verifyNow()}
                >
                  <RefreshCw className={checking ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
                  {checking ? "校验中" : "立即校验"}
                </Button>
              </div>
            </SettingCard>
          </div>
        ) : null}
      </div>
    </div>
  );
}
