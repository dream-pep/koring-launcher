import { useState } from "react";
import { LockKeyhole, Trash2, Unlock } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { useConfigStore } from "@/stores/configStore";
import { WIDGET_DEFINITION_BY_ID } from "./registry";
import { compactPlacements } from "./layout";
import {
  WIDGET_DATA_SCOPE_INFO,
  requestWidgetAccess,
  type WidgetDataScope,
} from "./data-api";

interface WidgetSettingsDialogProps {
  widgetId: string | null;
  onClose: () => void;
}

export function WidgetSettingsDialog({ widgetId, onClose }: WidgetSettingsDialogProps) {
  const items = useConfigStore((s) => s.config.widgets.items);
  const permissions = useConfigStore((s) => s.config.widgets.permissions);
  const setWidgets = useConfigStore((s) => s.setWidgets);
  const [busy, setBusy] = useState(false);

  const item = widgetId ? items.find((entry) => entry.id === widgetId) : undefined;
  const definition = item ? WIDGET_DEFINITION_BY_ID.get(item.widgetId) : undefined;
  if (!widgetId || !item || !definition) return null;

  const permission = permissions[item.id];
  const scopes = definition.scopes;
  const granted =
    scopes.length === 0 ||
    (permission?.state === "granted" && scopes.every((scope) => permission.scopes.includes(scope)));

  const revoke = () => {
    if (!permission) return;
    setWidgets({
      permissions: {
        ...permissions,
        [item.id]: { ...permission, state: "denied", decidedAt: Date.now() },
      },
    });
  };

  const authorize = async () => {
    setBusy(true);
    try {
      await requestWidgetAccess(item.id, definition.name, scopes);
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    const nextPermissions = { ...permissions };
    delete nextPermissions[item.id];
    setWidgets({
      items: compactPlacements(items.filter((entry) => entry.id !== item.id)),
      permissions: nextPermissions,
    });
    onClose();
  };

  return (
    <Modal open onClose={onClose} labelledBy="widget-settings-title" className="max-w-md">
      <div className="flex items-center justify-between border-b border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <div>
          <h2 id="widget-settings-title" className="text-base font-semibold text-foreground">
            {definition.name} · 组件设置
          </h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{definition.description}</p>
        </div>
      </div>

      <div className="space-y-4 px-6 py-5">
        <div>
          <p className="mb-2 text-[12px] font-medium text-muted-foreground">读取的数据</p>
          {scopes.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">这个小组件不需要读取启动器数据。</p>
          ) : (
            <ul className="space-y-1.5">
              {(scopes as WidgetDataScope[]).map((scope) => {
                const info = WIDGET_DATA_SCOPE_INFO[scope];
                return (
                  <li
                    key={scope}
                    className="rounded-lg border border-border/40 px-3 py-2 text-[12px] dark:border-white/[0.08]"
                  >
                    <span className="font-medium text-foreground">{info?.label ?? scope}</span>
                    <span className="text-muted-foreground"> · {info?.description}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {scopes.length > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/40 px-3 py-2.5 dark:border-white/[0.08]">
            <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
              {granted ? <Unlock className="h-3.5 w-3.5" /> : <LockKeyhole className="h-3.5 w-3.5" />}
              {granted ? "已授权读取" : permission?.state === "denied" ? "已拒绝授权" : "尚未授权"}
            </span>
            {granted ? (
              <Button size="sm" variant="ghost" onClick={revoke}>
                撤销授权
              </Button>
            ) : (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void authorize()}>
                授权
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border/30 px-6 py-4 dark:border-white/[0.04]">
        <Button variant="ghost" size="sm" className="text-destructive" onClick={remove}>
          <Trash2 className="h-3.5 w-3.5" />
          删除组件
        </Button>
        <Button size="sm" onClick={onClose}>
          关闭
        </Button>
      </div>
    </Modal>
  );
}
