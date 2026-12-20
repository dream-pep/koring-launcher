import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, GripHorizontal, LayoutGrid, Plus, Search, X } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { WidgetPlacement } from "@/api/config";
import { WIDGET_DEFINITIONS, type WidgetDefinition } from "./registry";
import { WIDGET_DIMENSIONS } from "./layout";

interface WidgetDrawerProps {
  open: boolean;
  onClose: () => void;
  onItemClick: (definition: WidgetDefinition) => void;
  onItemPointerDown: (
    definition: WidgetDefinition,
    event: ReactPointerEvent<HTMLButtonElement>
  ) => void;
  items: WidgetPlacement[];
  draggingWidgetId?: string | null;
}

/** 首页小组件目录：从左侧滑入，支持搜索、点击添加和拖拽摆放。 */
export function WidgetDrawer({
  open,
  onClose,
  onItemClick,
  onItemPointerDown,
  items,
  draggingWidgetId = null,
}: WidgetDrawerProps) {
  const [query, setQuery] = useState("");
  const filteredDefinitions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return WIDGET_DEFINITIONS;
    return WIDGET_DEFINITIONS.filter((definition) =>
      `${definition.name} ${definition.description}`
        .toLocaleLowerCase()
        .includes(normalizedQuery)
    );
  }, [query]);

  const widgetCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.widgetId, (counts.get(item.widgetId) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  return (
    <Sheet
      open={open}
      modal={false}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetContent
        side="left"
        data-widget-drawer=""
        showCloseButton={false}
        showOverlay={false}
        style={{
          left: 0,
          top: 88,
          bottom: 0,
          width: "min(44vw, 520px)",
          height: "auto",
          opacity: 1,
          scale: 1,
          transitionProperty: "translate",
          transitionDuration: "320ms",
          transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className="min-w-[320px] gap-0 overflow-hidden rounded-r-[28px] border border-l-0 border-border/50 bg-background/85 p-0 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 transition-transform duration-300 ease-ios will-change-transform data-[side=left]:w-[min(44vw,520px)] data-[side=left]:sm:max-w-none data-[side=left]:data-starting-style:translate-x-[-100%] data-[side=left]:data-ending-style:translate-x-[-100%] max-[700px]:min-w-0 max-[700px]:w-[calc(100vw-16px)]"
      >
        <div className="flex shrink-0 justify-center pb-1 pt-2.5">
          <GripHorizontal className="h-4 w-8 text-muted-foreground/35" />
        </div>
        <SheetHeader className="gap-0 px-5 pb-4 pt-1">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <LayoutGrid className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <SheetTitle className="text-[20px] font-semibold tracking-tight text-foreground">
                  小组件
                </SheetTitle>
                <SheetDescription className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                  添加到首页，拖动组件可调整位置。
                </SheetDescription>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground/75">
                  该功能正在测试，未来可能会被删除。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭小组件面板"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <label className="mt-4 flex h-10 items-center gap-2.5 rounded-xl border border-border/60 bg-background/65 px-3 text-muted-foreground transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
            <Search className="h-4 w-4 shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索小组件"
              aria-label="搜索小组件"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
            />
            {query && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setQuery("")}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-accent"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
        </SheetHeader>

        <div className="scroll-area min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full px-5 pb-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-foreground">添加小组件</h3>
              <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] text-muted-foreground">
                桌面中 {items.length} 个
              </span>
            </div>

            {filteredDefinitions.length > 0 ? (
              <div className="grid grid-cols-2 gap-3">
                {filteredDefinitions.map((definition, index) => {
                  const Preview = definition.component;
                  const dims = WIDGET_DIMENSIONS[definition.size];
                  const count = widgetCounts.get(definition.id) ?? 0;
                  const sizeName =
                    definition.size === "1x1"
                      ? "小型"
                      : definition.size === "2x1"
                        ? "中型"
                        : "大型";
                  return (
                    <button
                      key={definition.id}
                      type="button"
                      aria-label={`添加${definition.name}小组件${count > 0 ? `，已添加 ${count} 个` : ""}`}
                      draggable={false}
                      onPointerDown={(event) => onItemPointerDown(definition, event)}
                      onClick={() => onItemClick(definition)}
                      onDragStart={(event) => event.preventDefault()}
                      style={{
                        gridColumn: dims.columns > 1 ? "span 2 / span 2" : undefined,
                        animationDelay: `${index * 28}ms`,
                      }}
                      className={`widget-card-enter widget-card-interactive group min-w-0 cursor-grab touch-none select-none overflow-hidden rounded-[20px] border border-border/60 bg-card/80 text-left outline-none transition-colors hover:border-primary/35 focus-visible:ring-2 focus-visible:ring-primary/50 ${
                        draggingWidgetId === definition.id ? "opacity-50" : ""
                      }`}
                    >
                      <div
                        className="pointer-events-none w-full overflow-hidden p-1.5"
                        style={{
                          aspectRatio: `${dims.columns} / ${dims.rows}`,
                        }}
                      >
                        <div className="h-full w-full overflow-hidden rounded-[15px]">
                          <Preview
                            instanceId={`preview:${definition.id}`}
                            size={definition.size}
                            previewData={definition.previewData}
                          />
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5 px-3 pb-3 pt-1">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <definition.icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-[12.5px] font-semibold text-foreground">
                              {definition.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {sizeName} · {definition.size}
                            </span>
                          </span>
                          <span className="mt-1 line-clamp-2 block text-[11px] leading-relaxed text-muted-foreground">
                            {definition.description}
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                            count > 0
                              ? "bg-primary/10 text-primary"
                              : "bg-secondary text-muted-foreground group-hover:bg-primary group-hover:text-primary-foreground"
                          }`}
                        >
                          {count > 0 ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex min-h-40 flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 px-6 text-center">
                <Search className="mb-2 h-5 w-5 text-muted-foreground/60" />
                <p className="text-[13px] font-medium text-foreground">没有找到小组件</p>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  换个关键词试试。
                </p>
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
