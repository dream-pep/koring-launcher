import { useCallback, useEffect, useRef, useState } from "react";
import { Search, RotateCcw, Package, XCircle, Loader2 } from "lucide-react";
import { getCategories, getGameVersions, searchMods } from "@/api/mods";
import type { ModCategory, ModProjectType, ModSearchResult } from "@/api/mods";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ModCard } from "./ModCard";
import { ResourceInstallDialog, type ModpackDraft } from "./ResourceInstallDialog";
import { CreateInstanceDialog } from "../instance/CreateInstanceDialog";
import { SettingNotice } from "@/components/setting";

const PAGE_SIZE = 20;

const LOADER_OPTIONS = [
  { value: "fabric", label: "Fabric" },
  { value: "forge", label: "Forge" },
  { value: "quilt", label: "Quilt" },
  { value: "neoforged", label: "NeoForge" },
];

const RESOURCE_META: Record<
  ModProjectType,
  { title: string; description: string; showLoader: boolean }
> = {
  mod: { title: "Mod 模组", description: "查找模组并安装到选中的实例。", showLoader: true },
  resourcepack: {
    title: "资源包",
    description: "查找资源包并安装到选中的实例。",
    showLoader: false,
  },
  shader: { title: "光影", description: "查找光影并安装到选中的实例。", showLoader: false },
  modpack: {
    title: "整合包",
    description: "选择一个整合包，创建对应版本的新实例。",
    showLoader: true,
  },
};

interface ResourceBrowseViewProps {
  projectType: ModProjectType;
  initialQuery?: string;
  searchRequestId?: number;
}

export function ResourceBrowseView({
  projectType,
  initialQuery = "",
  searchRequestId = 0,
}: ResourceBrowseViewProps) {
  const meta = RESOURCE_META[projectType];

  const [query, setQuery] = useState(initialQuery);
  const [gameVersion, setGameVersion] = useState<string | undefined>();
  const [loader, setLoader] = useState<string | undefined>();
  const [category, setCategory] = useState<string | undefined>();

  const [categories, setCategories] = useState<ModCategory[]>([]);
  const [gameVersions, setGameVersions] = useState<string[]>([]);
  const [results, setResults] = useState<ModSearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeMod, setActiveMod] = useState<ModSearchResult | null>(null);
  const [modpackDraft, setModpackDraft] = useState<ModpackDraft | null>(null);

  const tokenRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const filtersRef = useRef({ query, gameVersion, loader, category });
  filtersRef.current = { query, gameVersion, loader, category };
  const projectTypeRef = useRef(projectType);
  projectTypeRef.current = projectType;
  const metaRef = useRef(meta);
  metaRef.current = meta;

  const runSearch = useCallback(
    async (page: number, append = false) => {
      const token = ++tokenRef.current;
      const current = filtersRef.current;
      const type = projectTypeRef.current;
      const showLoader = metaRef.current.showLoader;
      if (!append) setLoading(true);
      setError(null);
      try {
        const response = await searchMods(
          current.query,
          current.gameVersion,
          showLoader ? current.loader : undefined,
          current.category,
          type,
          PAGE_SIZE,
          (page - 1) * PAGE_SIZE,
          "modrinth",
        );
        if (token !== tokenRef.current) return;
        setResults((previous) => (append ? [...previous, ...response.hits] : response.hits));
        setTotal(response.total);
        setCurrentPage(page);
        setHasMore((page - 1) * PAGE_SIZE + response.hits.length < response.total);
      } catch (cause: unknown) {
        if (token !== tokenRef.current) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (token === tokenRef.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    setQuery(initialQuery);
    setGameVersion(undefined);
    setLoader(undefined);
    setCategory(undefined);
  }, [initialQuery, searchRequestId]);

  useEffect(() => {
    setQuery(initialQuery);
    setGameVersion(undefined);
    setLoader(undefined);
    setCategory(undefined);
    setResults([]);
    setTotal(0);
    setHasMore(false);
    setActiveMod(null);
    getCategories(projectType).then(setCategories).catch(() => setCategories([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectType]);

  useEffect(() => {
    getGameVersions().then(setGameVersions).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runSearch(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, gameVersion, loader, category, searchRequestId, meta.showLoader, runSearch, projectType]);

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMoreRef.current || loading) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    void runSearch(currentPage + 1, true).finally(() => {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    });
  }, [hasMore, loading, currentPage, runSearch]);

  const hasFilter = Boolean(query || gameVersion || category || (meta.showLoader && loader));

  const handleReset = () => {
    setQuery("");
    setGameVersion(undefined);
    setLoader(undefined);
    setCategory(undefined);
  };

  return (
    <div className="min-h-full">
      <div className="mb-5 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground">{meta.title}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">{meta.description}</p>
        </div>
        <div className="relative w-72 shrink-0">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/50" />
          <Input
            className="h-9 rounded-xl pl-9 pr-3"
            placeholder={`搜索${meta.title}...`}
            aria-label={`搜索${meta.title}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="mb-5">
        <SettingNotice variant="refactor" />
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <Select
          value={gameVersion ?? "all"}
          onValueChange={(value) => setGameVersion(!value || value === "all" ? undefined : value)}
        >
          <SelectTrigger className="w-40" aria-label="游戏版本">
            <SelectValue placeholder="全部版本" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部版本</SelectItem>
            {gameVersions.slice(0, 30).map((version) => (
              <SelectItem key={version} value={version}>
                Minecraft {version}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {meta.showLoader && (
          <Select
            value={loader ?? "all"}
            onValueChange={(value) => setLoader(!value || value === "all" ? undefined : value)}
          >
            <SelectTrigger className="w-36" aria-label="加载器">
              <SelectValue placeholder="全部加载器" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部加载器</SelectItem>
              {LOADER_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select
          value={category ?? "all"}
          onValueChange={(value) => setCategory(!value || value === "all" ? undefined : value)}
        >
          <SelectTrigger className="w-40" aria-label="分类">
            <SelectValue placeholder="全部分类" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部分类</SelectItem>
            {categories.map((item) => (
              <SelectItem key={item.name} value={item.name}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="ml-1 text-[12px] text-muted-foreground/70">共 {total} 个结果</span>
        {hasFilter && (
          <Button size="sm" variant="ghost" className="h-8 min-w-0" onClick={handleReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            重置筛选
          </Button>
        )}
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
          <XCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">搜索失败：{error}</span>
          <button
            className="shrink-0 text-[12px] underline underline-offset-2"
            onClick={() => void runSearch(1)}
          >
            重试
          </button>
        </div>
      )}

      {loading && results.length === 0 ? (
        <div className="flex flex-col gap-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-4 rounded-xl border border-border/30 p-3 dark:border-white/[0.06]"
            >
              <Skeleton className="h-12 w-12 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-1/3" />
                <Skeleton className="h-3 w-2/3" />
              </div>
              <Skeleton className="h-8 w-20 shrink-0 rounded-lg" />
            </div>
          ))}
        </div>
      ) : !loading && results.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-24">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-foreground/[0.04] dark:bg-white/[0.04]">
            <Package className="h-8 w-8 text-muted-foreground/30" />
          </div>
          <div className="text-center">
            <p className="text-sm text-muted-foreground">
              {hasFilter ? "没有找到匹配的资源" : "暂无资源"}
            </p>
            <p className="mt-1 text-[12px] text-muted-foreground/60">
              {hasFilter ? "尝试调整搜索关键词或筛选条件" : "搜索你想要的资源"}
            </p>
          </div>
          {hasFilter && (
            <Button size="sm" variant="secondary" onClick={handleReset}>
              重置筛选
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2.5">
            {results.map((mod) => (
              <ModCard
                key={mod.id}
                mod={mod}
                actionLabel="安装"
                onOpen={setActiveMod}
              />
            ))}
          </div>

          <div className="flex items-center justify-center py-8 text-[13px] text-muted-foreground/60">
            {loadingMore ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                加载更多...
              </span>
            ) : hasMore ? (
              <Button size="sm" variant="secondary" onClick={loadMore}>
                加载更多
              </Button>
            ) : results.length > 0 ? (
              <span>已显示全部结果</span>
            ) : null}
          </div>
        </>
      )}

      <ResourceInstallDialog
        project={activeMod}
        projectType={projectType}
        gameVersion={gameVersion}
        loader={meta.showLoader ? loader : undefined}
        onClose={() => setActiveMod(null)}
        onModpackContinue={(draft) => setModpackDraft(draft)}
      />
      <CreateInstanceDialog
        open={Boolean(modpackDraft)}
        modpack={modpackDraft}
        onClose={() => setModpackDraft(null)}
      />
    </div>
  );
}
