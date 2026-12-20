import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { PenLine, Settings2, Trash2, X } from "lucide-react";
import { useConfigStore } from "@/stores/configStore";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  compactPlacements,
  WIDGET_DIMENSIONS,
  findFirstFit,
  findNearestPlacement,
} from "./layout";
import { WIDGET_DEFINITION_BY_ID } from "./registry";
import { WidgetDrawer } from "./WidgetDrawer";
import { WidgetSettingsDialog } from "./WidgetSettingsDialog";
import type { WidgetDefinition } from "./registry";
import type { WidgetPlacement, WidgetSize } from "@/api/config";

const GAP = 12;
const DRAG_THRESHOLD = 6;
const WIDGET_SIZE_FACTOR = 0.65;

type DropTarget = { column: 0 | 1; row: number };

interface DragState {
  definition: WidgetDefinition;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  target: DropTarget | null;
}

interface ReorderState {
  itemId: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  proposal: WidgetPlacement[] | null;
}

function newWidgetId(): string {
  try {
    return `widget-${crypto.randomUUID()}`;
  } catch {
    return `widget-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function sortByPosition(items: WidgetPlacement[]): WidgetPlacement[] {
  return [...items].sort(
    (a, b) => a.row - b.row || a.column - b.column || a.createdAt - b.createdAt
  );
}

export function WidgetArea({ children }: { children?: ReactNode }) {
  const widgets = useConfigStore((s) => s.config.widgets);
  const setWidgets = useConfigStore((s) => s.setWidgets);
  const items = widgets.items;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsWidgetId, setSettingsWidgetId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const draggingRef = useRef<DragState | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [reorder, setReorder] = useState<ReorderState | null>(null);
  const reorderRef = useRef<ReorderState | null>(null);
  const reorderCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [cellSize, setCellSize] = useState(150);
  const cellSizeRef = useRef(cellSize);
  cellSizeRef.current = cellSize;

  // 让每个格子保持正方形，整体比满宽格子缩小 35%。
  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    const update = () => {
      const width = viewport.clientWidth;
      if (width > 0) {
        setCellSize(
          Math.max(64, Math.floor(((width - GAP) / 2) * WIDGET_SIZE_FACTOR))
        );
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const addWidget = useCallback(
    (definition: WidgetDefinition, target?: DropTarget) => {
      const current = useConfigStore.getState().config.widgets.items;
      const placement = target ?? findFirstFit(definition.size, current);
      const item: WidgetPlacement = {
        id: newWidgetId(),
        widgetId: definition.id,
        size: definition.size,
        column: placement.column,
        row: placement.row,
        createdAt: Date.now(),
      };
      setWidgets({ items: [...current, item] });
      setDrawerOpen(false);
    },
    [setWidgets]
  );

  const removeWidget = useCallback(
    (id: string) => {
      const current = useConfigStore.getState().config.widgets;
      const permissions = { ...current.permissions };
      delete permissions[id];
      setWidgets({
        items: compactPlacements(current.items.filter((item) => item.id !== id)),
        permissions,
      });
    },
    [setWidgets]
  );

  const handleContextMenuCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-widget-instance-id]"
    );
    setContextWidgetId(element?.dataset.widgetInstanceId ?? null);
  };

  const [contextWidgetId, setContextWidgetId] = useState<string | null>(null);

  const startDrag = (definition: WidgetDefinition, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || draggingRef.current) return;
    const next: DragState = {
      definition,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      target: null,
    };
    draggingRef.current = next;
    setDragging(next);

    const onMove = (event: PointerEvent) => {
      const current = draggingRef.current;
      if (!current) return;
      const moved =
        current.moved ||
        Math.hypot(event.clientX - current.startX, event.clientY - current.startY) >
          DRAG_THRESHOLD;
      let target: DropTarget | null = current.target;
      if (moved) {
        const scroll = scrollRef.current;
        const grid = gridRef.current;
        if (scroll && grid) {
          const scrollRect = scroll.getBoundingClientRect();
          if (
            event.clientX >= scrollRect.left &&
            event.clientX <= scrollRect.right &&
            event.clientY >= scrollRect.top &&
            event.clientY <= scrollRect.bottom
          ) {
            if (event.clientY > scrollRect.bottom - 56) scroll.scrollTop += 18;
            if (event.clientY < scrollRect.top + 56) scroll.scrollTop -= 18;
            const gridRect = grid.getBoundingClientRect();
            const cell = cellSizeRef.current;
            const dims = WIDGET_DIMENSIONS[current.definition.size];
            const relativeX = event.clientX - gridRect.left;
            const column = (dims.columns === 2 || relativeX < (cell + GAP) / 2 ? 0 : 1) as 0 | 1;
            const row = Math.max(
              0,
              Math.floor((event.clientY - gridRect.top) / (cell + GAP))
            );
            target = findNearestPlacement(
              current.definition.size,
              column,
              row,
              itemsRef.current
            );
          } else {
            target = null;
          }
        }
      }
      const next = { ...current, x: event.clientX, y: event.clientY, moved, target };
      draggingRef.current = next;
      setDragging(next);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      dragCleanupRef.current = null;
    };
    const onUp = () => {
      cleanup();
      const current = draggingRef.current;
      draggingRef.current = null;
      setDragging(null);
      if (!current?.moved) return;
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);
      if (current.target) addWidget(current.definition, current.target);
    };
    const onCancel = () => {
      cleanup();
      draggingRef.current = null;
      setDragging(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    dragCleanupRef.current = cleanup;
  };

  const startReorder = (itemId: string, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || draggingRef.current || reorderRef.current) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, [role='button']")) return;
    event.preventDefault();

    const next: ReorderState = {
      itemId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      proposal: null,
    };
    reorderRef.current = next;
    setReorder(next);

    const onMove = (event: PointerEvent) => {
      const current = reorderRef.current;
      if (!current) return;
      const moved =
        current.moved ||
        Math.hypot(event.clientX - current.startX, event.clientY - current.startY) >
          DRAG_THRESHOLD;
      let proposal = current.proposal;
      if (moved) {
        const scroll = scrollRef.current;
        const grid = gridRef.current;
        if (scroll && grid) {
          const scrollRect = scroll.getBoundingClientRect();
          if (
            event.clientX >= scrollRect.left &&
            event.clientX <= scrollRect.right &&
            event.clientY >= scrollRect.top &&
            event.clientY <= scrollRect.bottom
          ) {
            if (event.clientY > scrollRect.bottom - 56) scroll.scrollTop += 18;
            if (event.clientY < scrollRect.top + 56) scroll.scrollTop -= 18;
            const gridRect = grid.getBoundingClientRect();
            const cell = cellSizeRef.current;
            const column = (event.clientX - gridRect.left < (cell + GAP) / 2 ? 0 : 1) as 0 | 1;
            const row = Math.max(
              0,
              Math.floor((event.clientY - gridRect.top) / (cell + GAP))
            );
            const ordered = sortByPosition(itemsRef.current);
            const dragged = ordered.find((item) => item.id === current.itemId);
            if (dragged) {
              const rest = ordered.filter((item) => item.id !== dragged.id);
              const hitIndex = rest.findIndex((item) => {
                const dims = WIDGET_DIMENSIONS[item.size];
                return (
                  row >= item.row &&
                  row < item.row + dims.rows &&
                  column >= item.column &&
                  column < item.column + dims.columns
                );
              });
              let insertIndex = hitIndex;
              if (insertIndex < 0) {
                insertIndex = rest.findIndex(
                  (item) => item.row > row || (item.row === row && item.column > column)
                );
              }
              if (insertIndex < 0) insertIndex = rest.length;
              const nextOrder = [...rest];
              nextOrder.splice(insertIndex, 0, dragged);
              proposal = compactPlacements(nextOrder);
            } else {
              proposal = null;
            }
          } else {
            proposal = null;
          }
        }
      }
      const updated = {
        ...current,
        x: event.clientX,
        y: event.clientY,
        moved,
        proposal,
      };
      reorderRef.current = updated;
      setReorder(updated);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      reorderCleanupRef.current = null;
    };
    const onUp = () => {
      cleanup();
      const current = reorderRef.current;
      reorderRef.current = null;
      setReorder(null);
      if (current?.moved && current.proposal) {
        useConfigStore.getState().setWidgets({ items: current.proposal });
      }
    };
    const onCancel = () => {
      cleanup();
      reorderRef.current = null;
      setReorder(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    reorderCleanupRef.current = cleanup;
  };

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      reorderCleanupRef.current?.();
    };
  }, []);

  const contextWidget = contextWidgetId ? items.find((item) => item.id === contextWidgetId) : undefined;
  const contextDefinition = contextWidget
    ? WIDGET_DEFINITION_BY_ID.get(contextWidget.widgetId)
    : undefined;
  const reorderOriginal = reorder
    ? items.find((item) => item.id === reorder.itemId)
    : undefined;
  const reorderDefinition = reorderOriginal
    ? WIDGET_DEFINITION_BY_ID.get(reorderOriginal.widgetId)
    : undefined;
  const reorderPlacement = reorder?.proposal?.find(
    (item) => item.id === reorder.itemId
  );

  const area = (
    <div
      ref={scrollRef}
      className="scroll-area h-full w-full overflow-y-auto overflow-x-hidden p-2"
    >
      <div
        ref={gridRef}
        className="relative grid content-start"
        style={{
          width: cellSize * 2 + GAP,
          marginLeft: "auto",
          gridTemplateColumns: `repeat(2, ${cellSize}px)`,
          gridAutoRows: `${cellSize}px`,
          columnGap: GAP,
          rowGap: GAP,
        }}
      >
        {items.map((item, index) => {
          const definition = WIDGET_DEFINITION_BY_ID.get(item.widgetId);
          if (!definition) return null;
          const dims = WIDGET_DIMENSIONS[item.size as WidgetSize] ?? WIDGET_DIMENSIONS["1x1"];
          const Component = definition.component;
          return (
            <div
              key={item.id}
              data-widget-instance-id={item.id}
              onPointerDown={(event) => {
                if (!drawerOpen) startReorder(item.id, event);
              }}
              className={`widget-card-interactive relative min-h-0 min-w-0 rounded-[20px] ${
                drawerOpen ? "" : "cursor-grab"
              } ${reorder?.itemId === item.id ? "opacity-40" : ""}`}
              style={{
                gridColumn: `${item.column + 1} / span ${dims.columns}`,
                gridRow: `${item.row + 1} / span ${dims.rows}`,
              }}
            >
              {drawerOpen && (
                <button
                  type="button"
                  aria-label={`删除${definition.name}组件`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    removeWidget(item.id);
                  }}
                  className="absolute right-2 top-2 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white shadow-md transition-transform hover:scale-110"
                >
                  <X className="h-3 w-3" strokeWidth={2.5} />
                </button>
              )}
              <div
                className={`h-full w-full ${drawerOpen ? "widget-wiggle" : "widget-card-enter"}`}
                style={
                  drawerOpen
                    ? { animationDelay: `-${(index * 47) % 280}ms` }
                    : undefined
                }
              >
                <Component instanceId={item.id} size={item.size} />
              </div>
            </div>
          );
        })}

        {dragging?.target && (
          <div
            className="widget-drop-target pointer-events-none z-10 min-h-0 min-w-0 rounded-[20px] border-2 border-dashed border-primary/70 transition-[grid-column,grid-row] duration-100"
            style={{
              gridColumn: `${dragging.target.column + 1} / span ${
                WIDGET_DIMENSIONS[dragging.definition.size].columns
              }`,
              gridRow: `${dragging.target.row + 1} / span ${
                WIDGET_DIMENSIONS[dragging.definition.size].rows
              }`,
            }}
          />
        )}

        {reorder?.moved && reorderPlacement && reorderOriginal && (
          <div
            className="widget-drop-target pointer-events-none z-10 min-h-0 min-w-0 rounded-[20px] border-2 border-dashed border-primary/70 transition-[grid-column,grid-row] duration-100"
            style={{
              gridColumn: `${reorderPlacement.column + 1} / span ${
                WIDGET_DIMENSIONS[reorderOriginal.size].columns
              }`,
              gridRow: `${reorderPlacement.row + 1} / span ${
                WIDGET_DIMENSIONS[reorderOriginal.size].rows
              }`,
            }}
          />
        )}
      </div>
    </div>
  );

  const page = (
    <div
      className="relative h-full overflow-hidden"
      onContextMenuCapture={handleContextMenuCapture}
      onPointerDown={(event) => {
        if (drawerOpen && event.button === 0) {
          const target = event.target;
          if (!(target instanceof Element) || !target.closest("[data-widget-drawer]")) {
            setDrawerOpen(false);
          }
        }
      }}
    >
      {children}
      <section
        aria-label="首页小组件"
        className="absolute bottom-0 right-0 top-0 z-10 w-1/2 pb-0 pl-2 pr-6 pt-6"
      >
        {area}
      </section>

      <WidgetDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        items={items}
        draggingWidgetId={dragging?.definition.id ?? null}
        onItemClick={(definition) => {
          if (suppressClickRef.current) return;
          addWidget(definition);
        }}
        onItemPointerDown={startDrag}
      />

      <WidgetSettingsDialog
        widgetId={settingsWidgetId}
        onClose={() => setSettingsWidgetId(null)}
      />

      {dragging?.moved &&
        createPortal(
          <div
            className="widget-drag-preview pointer-events-none fixed left-0 top-0 z-[200] flex w-48 items-center gap-2.5 rounded-2xl border border-primary/30 bg-card px-3 py-2.5 text-foreground"
            style={{ transform: `translate3d(${dragging.x + 14}px, ${dragging.y + 14}px, 0)` }}
          >
            {(() => {
              const Icon = dragging.definition.icon;
              return <Icon className="h-4 w-4 text-primary" />;
            })()}
            <span className="truncate text-[12.5px] font-medium text-foreground">
              {dragging.definition.name}
            </span>
          </div>,
          document.body
        )}

      {reorder?.moved &&
        reorderDefinition &&
        createPortal(
          <div
            className="widget-drag-preview pointer-events-none fixed left-0 top-0 z-[200] flex w-48 items-center gap-2.5 rounded-2xl border border-primary/30 bg-card px-3 py-2.5 text-foreground"
            style={{ transform: `translate3d(${reorder.x + 14}px, ${reorder.y + 14}px, 0)` }}
          >
            {(() => {
              const Icon = reorderDefinition.icon;
              return <Icon className="h-4 w-4 text-primary" />;
            })()}
            <span className="truncate text-[12.5px] font-medium text-foreground">
              {reorderDefinition.name}
            </span>
          </div>,
          document.body
        )}
    </div>
  );

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) setContextWidgetId(null);
      }}
    >
      <ContextMenuTrigger render={page} />
      <ContextMenuContent className="min-w-48">
        {contextWidget && contextDefinition ? (
          <>
            {(contextDefinition.quickActions ?? []).slice(0, 2).map((action) => {
              const Icon = action.icon;
              return (
                <ContextMenuItem key={action.id} onClick={() => action.run()}>
                  <Icon />
                  {action.label}
                </ContextMenuItem>
              );
            })}
            {(contextDefinition.quickActions?.length ?? 0) > 0 && <ContextMenuSeparator />}
            <ContextMenuItem onClick={() => setSettingsWidgetId(contextWidget.id)}>
              <Settings2 />
              组件设置
            </ContextMenuItem>
            <ContextMenuItem
              className="text-destructive"
              onClick={() => removeWidget(contextWidget.id)}
            >
              <Trash2 />
              删除组件
            </ContextMenuItem>
          </>
        ) : (
          <ContextMenuItem onClick={() => setDrawerOpen(true)}>
            <PenLine />
            编辑小组件
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
