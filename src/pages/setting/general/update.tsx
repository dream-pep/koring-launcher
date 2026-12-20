import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Select, ListBox, ListBoxItem } from "@heroui/react";
import { useConfigStore } from "@/stores/configStore";
import { SettingCard, SettingRow, SettingSwitch, PageHeader, SectionTitle } from "@/components/setting";
import { VersionCard } from "@/components/VersionCard";
import {
  getUpdateChannels,
  getUpdateSourcePreference,
  getUpdateState,
  onUpdateStatus,
  setUpdateChannel,
  setUpdateSourcePreference,
  type UpdateChannelDef,
  type UpdateSourcePreference,
} from "@/api/update";
import { toast } from "@/lib/toast";

/** 兜底通道列表：主进程 update:getChannels 不可用时使用，保证下拉框始终有选项 */
const FALLBACK_CHANNELS: UpdateChannelDef[] = [
  { key: "woker", label: "慢走模式", desc: "仅获取正式版更新（稳定）", allowPrerelease: false },
  { key: "runner", label: "跑步模式", desc: "可获取预览版（测试版）更新", allowPrerelease: true },
];

interface UpdateSettingProps {
  sharedTransition?: boolean;
}

export function UpdateSetting({ sharedTransition = false }: UpdateSettingProps) {
  const updateConfig = useConfigStore((s) => s.config.update);
  const setUpdateConfig = useConfigStore((s) => s.setUpdate);

  const [channels, setChannels] = useState<UpdateChannelDef[]>([]);
  const [activeChannel, setActiveChannel] = useState("woker");
  const [sourcePreference, setSourcePreference] = useState<UpdateSourcePreference>("account");

  useEffect(() => {
    getUpdateChannels()
      .then((list) => setChannels(list.length ? list : FALLBACK_CHANNELS))
      .catch((e) => {
        console.error("[update] 获取更新通道失败，使用内置列表:", e);
        setChannels(FALLBACK_CHANNELS);
      });
    const unsub = onUpdateStatus((s) => {
      if (s.channel) setActiveChannel(s.channel);
    });
    getUpdateState()
      .then((s) => {
        if (s.channel) setActiveChannel(s.channel);
      })
      .catch(() => {});
    getUpdateSourcePreference()
      .then((preference) => setSourcePreference(preference === "github" ? "github" : "account"))
      .catch(() => {});
    return unsub;
  }, []);

  const handleSourceToggle = async (preferAccount: boolean) => {
    const next: UpdateSourcePreference = preferAccount ? "account" : "github";
    if (next === sourcePreference) return;
    try {
      await setUpdateSourcePreference(next);
      setSourcePreference(next);
      toast.success("更新来源已切换，下次检查更新生效");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const handleChannelChange = async (key: unknown) => {
    if (typeof key !== "string" || !key || key === activeChannel) return;
    try {
      await setUpdateChannel(key);
      setActiveChannel(key);
      toast.success("更新通道已切换，下次检查更新生效");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <PageHeader title="更新" desc="查看当前版本，并设置启动器如何检查和下载更新" />

      <div className="space-y-6">
        <VersionCard isSettingPage noViewTransition={!sharedTransition} />

        <div>
          <SectionTitle>更新设置</SectionTitle>
          <div className="space-y-3">
            <SettingCard>
              <SettingRow label="更改更新通道" desc="慢走模式仅获取正式版；跑步模式可获取预览版">
                <Select.Root
                  selectedKey={activeChannel}
                  onSelectionChange={handleChannelChange}
                  aria-label="更改更新通道"
                  className="w-48"
                >
                  <Select.Trigger className="h-8 rounded-lg border border-border/40 dark:border-white/[0.08] bg-white/60 dark:bg-black/30 px-3 hover:border-primary/30 transition-colors">
                    <Select.Value className="text-[13px] text-foreground">
                      {channels.find((c) => c.key === activeChannel)?.label ?? "慢走模式"}
                    </Select.Value>
                    <Select.Indicator>
                      <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                    </Select.Indicator>
                  </Select.Trigger>
                  <Select.Popover className="z-50 rounded-xl border border-border/50 dark:border-white/[0.08] bg-background shadow-xl p-1.5 w-52">
                    <ListBox className="outline-none">
                      {channels.map((c) => (
                        <ListBoxItem
                          key={c.key}
                          id={c.key}
                          textValue={c.label}
                          className="text-[13px] py-1.5 px-2.5 rounded-lg data-[selected=true]:bg-primary/10 data-[selected=true]:text-primary outline-none cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>{c.label}</span>
                            <span className="text-[12px] text-muted-foreground">{c.desc}</span>
                          </div>
                        </ListBoxItem>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select.Root>
              </SettingRow>
            </SettingCard>

            <SettingCard>
              <SettingSwitch
                label="自动下载更新"
                desc="启动时检查到新版本后在后台自动下载，并在通知中心显示下载任务"
                checked={updateConfig.autoDownload === true}
                onChange={(value) => setUpdateConfig({ autoDownload: value })}
              />
            </SettingCard>

            <SettingCard>
              <SettingSwitch
                label="是否提示新版本更新"
                desc="发现新版本时弹出提示；关闭后仍可在更新页手动检查和下载"
                checked={updateConfig.notifyNewVersion !== false}
                onChange={(value) => setUpdateConfig({ notifyNewVersion: value })}
              />
            </SettingCard>

            <SettingCard>
              <SettingSwitch
                label="优先通过 Account 获取更新"
                desc="默认先请求 Account 更新接口（可按设备/账户返回加速下载地址）；不可用时自动回落 GitHub。关闭后只走原有 GitHub 流程"
                checked={sourcePreference === "account"}
                onChange={(value) => void handleSourceToggle(value)}
              />
            </SettingCard>
          </div>
        </div>
      </div>
    </div>
  );
}
