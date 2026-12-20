import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { FadeText } from "@/components/ui/fade-text";
import { usePageShellNav } from "@/components/page-shell";
import type { ModProjectType } from "@/api/mods";

const SEARCH_PROMPTS = [
  "天公作美，搜点什么...",
  "今天又要玩些什么？",
  "在这里开始思索...",
  "海内存知己，天涯若比邻",
  "来玩点什么...",
];

function randomPrompt(except?: string): string {
  const options = except
    ? SEARCH_PROMPTS.filter((prompt) => prompt !== except)
    : SEARCH_PROMPTS;
  return options[Math.floor(Math.random() * options.length)];
}

export function TodayView({
  onSearch,
}: {
  onSearch?: (query: string, target: "vanilla" | ModProjectType) => void;
}) {
  const [keyword, setKeyword] = useState("");
  const [prompt, setPrompt] = useState(() => randomPrompt());
  const { activeKey } = usePageShellNav();
  const previousActiveKey = useRef(activeKey);

  useEffect(() => {
    if (activeKey !== "today") {
      previousActiveKey.current = activeKey;
      return;
    }

    if (previousActiveKey.current !== "today") {
      setPrompt(randomPrompt());
    }
    previousActiveKey.current = activeKey;

    const timer = window.setInterval(() => {
      setPrompt((current) => randomPrompt(current));
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [activeKey]);

  return (
    <div className="flex min-h-full w-full flex-col items-center justify-center gap-4 px-8 py-10">
      <p className="text-[30px] text-muted-foreground">
        <FadeText value={prompt} />
      </p>

      <form
        className="w-full max-w-[560px]"
        onSubmit={(event) => {
          event.preventDefault();
          const value = keyword.trim();
          if (value) onSearch?.(value, "mod");
        }}
      >
        <div
          className="group flex h-11 items-center gap-2.5 rounded-full border border-black/[0.06]
            bg-white/85 px-4 shadow-sm shadow-black/[0.03] backdrop-blur-[12px] transition-colors
            focus-within:border-primary/40 focus-within:bg-white/95
            dark:border-white/[0.07] dark:bg-black/45 dark:focus-within:bg-black/55"
        >
          <Search className="h-4 w-4 shrink-0 text-muted-foreground/70 transition-colors group-focus-within:text-foreground/70" />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索模组、整合包、游戏版本…"
            aria-label="搜索资源"
            className="h-full w-full bg-transparent text-[14px] text-foreground outline-none
              placeholder:text-muted-foreground/50"
          />
        </div>
      </form>
    </div>
  );
}
