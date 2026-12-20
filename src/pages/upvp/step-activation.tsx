import { useRouteStore } from "@/stores/routeStore";
import { UpvpLayout } from "./layout";
import { VersionActivationPanel } from "@/components/VersionActivationPanel";

/**
 * 保留的独立页面：正常 UPVP 流程不再进入，仅手动导航或调试时使用。
 * 通过后进入 UPVP 结束页，不展示「版本正常」提示。
 */
export function UpvpActivation() {
  const navigate = useRouteStore((s) => s.navigate);

  return (
    <UpvpLayout>
      <VersionActivationPanel onPassed={() => navigate("upvp/finish")} />
    </UpvpLayout>
  );
}
