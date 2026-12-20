import type { WidgetPlacement, WidgetSize } from "@/api/config";

export const WIDGET_GRID_COLUMNS = 2;

export const WIDGET_DIMENSIONS: Record<WidgetSize, { columns: number; rows: number }> = {
  "1x1": { columns: 1, rows: 1 },
  "2x1": { columns: 2, rows: 1 },
  "2x2": { columns: 2, rows: 2 },
};

type PlacementShape = Pick<WidgetPlacement, "column" | "row" | "size">;

export function overlaps(a: PlacementShape, b: PlacementShape): boolean {
  const dimsA = WIDGET_DIMENSIONS[a.size];
  const dimsB = WIDGET_DIMENSIONS[b.size];
  return (
    a.column < b.column + dimsB.columns &&
    b.column < a.column + dimsA.columns &&
    a.row < b.row + dimsB.rows &&
    b.row < a.row + dimsA.rows
  );
}

export function isPlacementFree(
  candidate: PlacementShape,
  items: WidgetPlacement[],
  ignoreId?: string
): boolean {
  const dims = WIDGET_DIMENSIONS[candidate.size];
  if (candidate.column < 0 || candidate.row < 0) return false;
  if (candidate.column + dims.columns > WIDGET_GRID_COLUMNS) return false;
  return !items.some((item) => item.id !== ignoreId && overlaps(item, candidate));
}

/** 从指定落点开始向下寻找最近的可放置位置；点击添加时 desired 传 (0, 0)。 */
export function findNearestPlacement(
  size: WidgetSize,
  desiredColumn: number,
  desiredRow: number,
  items: WidgetPlacement[],
  ignoreId?: string
): { column: 0 | 1; row: number } {
  const dims = WIDGET_DIMENSIONS[size];
  const startRow = Math.max(0, Math.floor(desiredRow));
  const columns: Array<0 | 1> = dims.columns >= 2 ? [0] : [desiredColumn === 1 ? 1 : 0, desiredColumn === 1 ? 0 : 1];

  for (let row = startRow; row < startRow + 10000; row += 1) {
    for (const column of columns) {
      const candidate = { size, column, row };
      if (isPlacementFree(candidate, items, ignoreId)) return { column, row };
    }
  }
  // 网格无限高，理论上走不到这里。
  return { column: 0, row: startRow + 10000 };
}

export function findFirstFit(
  size: WidgetSize,
  items: WidgetPlacement[],
  ignoreId?: string
): { column: 0 | 1; row: number } {
  return findNearestPlacement(size, 0, 0, items, ignoreId);
}

/**
 * 紧凑排列时让单列组件优先靠右，并从顶部开始填充；宽组件仍占满两列。
 */
export function compactPlacements(items: WidgetPlacement[]): WidgetPlacement[] {
  const ordered = [...items].sort(
    (a, b) => a.row - b.row || a.column - b.column || a.createdAt - b.createdAt
  );
  const placed: WidgetPlacement[] = [];
  for (const item of ordered) {
    const preferredColumn = WIDGET_DIMENSIONS[item.size].columns === 1 ? 1 : 0;
    const position = findNearestPlacement(item.size, preferredColumn, 0, placed);
    placed.push({ ...item, column: position.column, row: position.row });
  }
  return placed;
}
