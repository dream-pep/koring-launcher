import { useRouteStore } from "@/stores/routeStore";
import { OobeLayout } from "./layout";
import { VersionActivationPanel } from "@/components/VersionActivationPanel";

/**
 * 保留的独立页面：正常 OOBE 流程不再进入，仅手动导航或调试时使用。
 * 通过后进入快速上手引导，不展示「版本正常」提示。
 */
export function OobeActivation() {
  const navigate = useRouteStore((s) => s.navigate);

  return (
    <OobeLayout>
      <VersionActivationPanel onPassed={() => navigate("oobe/quickstart")} />
    </OobeLayout>
  );
}
