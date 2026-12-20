import { AlertTriangle } from "lucide-react";
import { SettingCard } from "./SettingCard";
import { SettingRow } from "./SettingRow";

type SettingNoticeVariant = "refactor" | "deprecated";

const noticeContent: Record<
  SettingNoticeVariant,
  { title: string; description: string; iconClassName: string }
> = {
  refactor: {
    title: "该页面功能将要进行重构...",
    description: "该功能在后续版本将会进行重新撰写。因此功能可能会有相对应的改变。",
    iconClassName: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  deprecated: {
    title: "该页面功能将要被删除",
    description: "该功能在后续版本将会进行删除。因此功能可能会有相对应的改变。",
    iconClassName: "bg-red-500/10 text-red-700 dark:text-red-400",
  },
};

export function SettingNotice({ variant }: { variant: SettingNoticeVariant }) {
  const notice = noticeContent[variant];

  return (
    <SettingCard>
      <SettingRow
        label={notice.title}
        desc={notice.description}
        leading={
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${notice.iconClassName}`}
          >
            <AlertTriangle className="h-5 w-5" />
          </span>
        }
      />
    </SettingCard>
  );
}
