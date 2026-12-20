import { ShieldCheck } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { WIDGET_DATA_SCOPE_INFO } from "./data-api";
import { useWidgetConsentStore } from "./widget-consent-store";

/** 小组件首次读取启动器数据前的授权弹窗。 */
export function WidgetConsentDialog() {
  const active = useWidgetConsentStore((s) => s.active);
  const respond = useWidgetConsentStore((s) => s.respond);

  if (!active) return null;
  const scopes = [...new Set(active.scopes)];

  return (
    <Modal
      open
      onClose={() => respond(false)}
      labelledBy="widget-consent-title"
      className="max-w-md"
    >
      <div className="px-6 pt-5">
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <h2 id="widget-consent-title" className="text-base font-semibold text-foreground">
          允许「{active.widgetName}」小组件读取这些信息吗？
        </h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
          这些信息只会在本机用于显示小组件，不会上传。你可以之后在小组件上右键撤销授权。
        </p>
      </div>

      <ul className="my-4 space-y-2 px-6">
        {scopes.map((scope) => {
          const info = WIDGET_DATA_SCOPE_INFO[scope];
          return (
            <li key={scope} className="rounded-xl border border-border/40 px-3.5 py-2.5 dark:border-white/[0.08]">
              <p className="text-[13px] font-medium text-foreground">{info?.label ?? scope}</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                {info?.description ?? "用于显示这个小组件的内容。"}
              </p>
            </li>
          );
        })}
      </ul>

      <div className="flex justify-end gap-2 border-t border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <Button variant="ghost" onClick={() => respond(false)}>
          不允许
        </Button>
        <Button onClick={() => respond(true)}>允许</Button>
      </div>
    </Modal>
  );
}
