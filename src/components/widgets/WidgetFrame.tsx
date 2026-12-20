import type { ReactNode } from "react";
import clsx from "clsx";
import { LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWidgetData, type WidgetDataScope, type WidgetDataSnapshot } from "./data-api";

export function WidgetFrame({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "flex h-full w-full flex-col overflow-hidden rounded-[20px] border border-border/70 bg-card p-4 shadow-sm shadow-black/[0.04] dark:border-white/[0.1] dark:shadow-black/20",
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * 小组件数据读取的统一入口：授权通过才把数据交给内容组件。
 * 等待授权/拒绝授权时这里只渲染占位，不渲染真实数据。
 */
export function WidgetAccessGate({
  instanceId,
  widgetName,
  scopes,
  children,
}: {
  instanceId: string;
  widgetName: string;
  scopes: WidgetDataScope[];
  children: (data: WidgetDataSnapshot) => ReactNode;
}) {
  const { status, data, requestAccess } = useWidgetData(instanceId, widgetName, scopes);

  if (status === "prompt") {
    return (
      <WidgetFrame>
        <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
          <LockKeyhole className="h-5 w-5 opacity-50" />
          <p className="text-[13px]">需要你的授权</p>
        </div>
      </WidgetFrame>
    );
  }

  if (status === "denied") {
    return (
      <WidgetFrame>
        <div className="flex h-full flex-col items-center justify-center gap-2.5 text-center">
          <LockKeyhole className="h-5 w-5 text-muted-foreground/50" />
          <p className="text-[13px] text-muted-foreground">需要授权后才能显示</p>
          <Button size="sm" variant="secondary" onClick={() => void requestAccess()}>
            授权
          </Button>
        </div>
      </WidgetFrame>
    );
  }

  if (!data) return <WidgetFrame />;
  return <>{children(data)}</>;
}

/** 预览场景直接使用开发者提供的示例数据，不触发授权弹窗。 */
export function WidgetDataBoundary({
  instanceId,
  widgetName,
  scopes,
  previewData,
  children,
}: {
  instanceId: string;
  widgetName: string;
  scopes: WidgetDataScope[];
  previewData?: WidgetDataSnapshot;
  children: (data: WidgetDataSnapshot) => ReactNode;
}) {
  if (previewData) return <>{children(previewData)}</>;
  return (
    <WidgetAccessGate instanceId={instanceId} widgetName={widgetName} scopes={scopes}>
      {children}
    </WidgetAccessGate>
  );
}
