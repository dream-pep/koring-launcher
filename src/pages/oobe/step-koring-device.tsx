import { useState } from "react";
import { useRouteStore } from "@/stores/routeStore";
import { useConfigStore } from "@/stores/configStore";
import { useOobeSetupStore } from "@/stores/oobeSetupStore";
import { OobeLayout } from "./layout";
import { NextButton } from "./next-button";
import { SettingCard, SettingRow } from "@/components/setting";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/lib/toast";
import { KORING_DEVICE_BENEFIT, KORING_DEVICE_NOTICE } from "@/lib/koring-device";
import { ShieldCheck } from "lucide-react";

/**
 * OOBE：是否开启 KoringDevice 服务。
 *
 * 关闭的含义（与主进程一致）：
 * - 不再请求 /device/status、不再校验黑名单；
 * - 但 /device/report、/device/notifications 与 2 分钟心跳仍然保留；
 * - Koring Link 联机与 Koring Account 登录将不可用。
 *
 * 「直接使用」与「详细配置」两种模式都会经过本步骤。
 */
export function OobeKoringDevice() {
  const navigate = useRouteStore((s) => s.navigate);
  const configured = useConfigStore((s) => s.config.koringDevice?.enabled !== false);
  const setKoringDevice = useConfigStore((s) => s.setKoringDevice);
  const setupMode = useOobeSetupStore((s) => s.mode);

  const [enabled, setEnabled] = useState(configured);
  const [saving, setSaving] = useState(false);

  const goNext = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await setKoringDevice({ enabled });
      // 激活校验页保留为独立页面，但不再出现在正常 OOBE 流程中。
      navigate(setupMode === "detailed" ? "oobe/theme" : "oobe/quickstart");
    } catch (e) {
      setSaving(false);
      toast.error("保存 KoringDevice 服务设置失败", {
        description: e instanceof Error ? e.message : String(e),
      });
    }
  };

  return (
    <OobeLayout>
      <div className="w-full max-w-lg flex flex-col items-center gap-4 px-6">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-foreground">是否开启 KoringDevice 服务？</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              开启后会在启动与校验时查询设备状态；关闭后不再校验设备状态与拉黑状态。
            </p>
          </div>
        </div>

        <SettingCard className="w-full animate-list-item-in">
          <SettingRow
            label="开启 KoringDevice 服务"
            desc={
              enabled
                ? "启动与校验时会查询设备状态，并使用 Koring Link 与 Koring Account。"
                : "不再校验设备状态与拉黑状态；Koring Link 与 Koring Account 将不可用。"
            }
          >
            <Switch
              aria-label="开启 KoringDevice 服务"
              checked={enabled}
              onCheckedChange={setEnabled}
              disabled={saving}
            />
          </SettingRow>
        </SettingCard>

        <p className="text-[11.5px] leading-relaxed text-muted-foreground/60 text-center">
          {KORING_DEVICE_NOTICE}
        </p>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground text-center">
          {KORING_DEVICE_BENEFIT}
        </p>
      </div>

      <NextButton onClick={() => void goNext()} disabled={saving} />
    </OobeLayout>
  );
}
