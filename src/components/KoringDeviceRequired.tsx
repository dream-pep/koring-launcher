import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRouteStore } from "@/stores/routeStore";
import { KORING_DEVICE_REQUIRED_MESSAGE } from "@/lib/koring-device";

interface KoringDeviceRequiredProps {
  /** 可选：额外提供一个「先继续」的入口（如 OOBE 登录步骤） */
  onContinue?: () => void;
  continueLabel?: string;
  /** 紧凑模式：设置页/账户卡片内使用 */
  compact?: boolean;
}

/**
 * KoringDevice 服务未开启时的统一门禁提示。
 * - 登录 Koring Account、Koring Link 联机、联机创建房间都复用本组件；
 * - 「前往开启」在 OOBE 内跳回 `oobe/koring-device`，其余场景打开设置页对应分区。
 */
export function KoringDeviceRequired({
  onContinue,
  continueLabel = "先不登录，继续",
  compact = false,
}: KoringDeviceRequiredProps) {
  const navigate = useRouteStore((s) => s.navigate);
  const current = useRouteStore((s) => s.current);
  const setSettingsSection = useRouteStore((s) => s.setSettingsSection);

  const openEnable = () => {
    if (current.startsWith("oobe")) {
      navigate("oobe/koring-device");
      return;
    }
    setSettingsSection("device-service");
    navigate("setting");
  };

  return (
    <div
      className={[
        "flex w-full flex-col items-center text-center",
        compact ? "gap-3 py-6" : "gap-4 py-10",
      ].join(" ")}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-500">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <div className="space-y-1.5">
        <h2 className={compact ? "text-[15px] font-bold text-foreground" : "text-lg font-bold text-foreground"}>
          需要 KoringDevice 服务
        </h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {KORING_DEVICE_REQUIRED_MESSAGE}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={openEnable}>
          前往开启
        </Button>
        {onContinue ? (
          <Button size="sm" variant="outline" onClick={onContinue}>
            {continueLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
