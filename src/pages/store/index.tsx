//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import { useState } from "react";
import { Box, CalendarHeart, Image, Package, Puzzle, Sparkles } from "lucide-react";
import { PageShell, type PageShellGroup } from "@/components/page-shell";
import type { ModProjectType } from "@/api/mods";
import { TodayView } from "./TodayView";
import { GameVersionView } from "./GameVersionView";
import { ResourceBrowseView } from "./ResourceBrowseView";

const iconCls = "w-[18px] h-[18px] shrink-0";

type StoreSection = "today" | "vanilla" | ModProjectType;

export function Store() {
  const [section, setSection] = useState("today");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchRequestId, setSearchRequestId] = useState(0);

  const handleSearch = (query: string, target: Exclude<StoreSection, "today">) => {
    setSearchQuery(query);
    setSearchRequestId((current) => current + 1);
    setSection(target);
  };

  const storeGroups: PageShellGroup[] = [
    {
      items: [
        {
          key: "today",
          label: "发现",
          icon: <CalendarHeart className={iconCls} />,
          content: <TodayView onSearch={handleSearch} />,
        },
        {
          key: "vanilla",
          label: "游戏版本",
          icon: <Box className={iconCls} />,
          content: <GameVersionView initialQuery={searchQuery} searchRequestId={searchRequestId} />,
        },
      ],
    },
    {
      title: "社区资源",
      items: [
        {
          key: "mod",
          label: "Mod 模组",
          icon: <Puzzle className={iconCls} />,
          content: (
            <ResourceBrowseView
              projectType="mod"
              initialQuery={searchQuery}
              searchRequestId={searchRequestId}
            />
          ),
        },
        {
          key: "resourcepack",
          label: "资源包",
          icon: <Image className={iconCls} />,
          content: (
            <ResourceBrowseView
              projectType="resourcepack"
              initialQuery={searchQuery}
              searchRequestId={searchRequestId}
            />
          ),
        },
        {
          key: "shader",
          label: "光影",
          icon: <Sparkles className={iconCls} />,
          content: (
            <ResourceBrowseView
              projectType="shader"
              initialQuery={searchQuery}
              searchRequestId={searchRequestId}
            />
          ),
        },
        {
          key: "modpack",
          label: "整合包",
          icon: <Package className={iconCls} />,
          content: (
            <ResourceBrowseView
              projectType="modpack"
              initialQuery={searchQuery}
              searchRequestId={searchRequestId}
            />
          ),
        },
      ],
    },
  ];

  return (
    <PageShell
      groups={storeGroups}
      value={section}
      onValueChange={setSection}
      navLabel="资源导航"
    />
  );
}
