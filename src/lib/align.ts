import type { SlideElement } from "./model";

export type AlignWhere = "left" | "centerH" | "right" | "top" | "middle" | "bottom";
export type AlignBaseline = "page" | "selection";
export type DistributeAxis = "h" | "v";

export type Box = Pick<SlideElement, "id" | "x" | "y" | "w" | "h">;
export type BoxRect = { x: number; y: number; w: number; h: number };

const round = (value: number) => Math.round(value);

/** 选中集合的包围盒；空集合返回 null。 */
export function boundingBox(elements: Box[]): BoxRect | null {
  if (!elements.length) return null;
  const x = Math.min(...elements.map((element) => element.x));
  const y = Math.min(...elements.map((element) => element.y));
  const right = Math.max(...elements.map((element) => element.x + element.w));
  const bottom = Math.max(...elements.map((element) => element.y + element.h));
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * 六向对齐。
 * - baseline = "page"：相对整页（单选时始终走这条路径，保持旧行为）。
 * - baseline = "selection"：相对选区包围盒，仅多对象生效。
 * 返回 id -> { x, y } 补丁；坐标写回 element.x/y。
 */
export function alignElements(
  elements: Box[],
  where: AlignWhere,
  baseline: AlignBaseline,
  pageW: number,
  pageH: number,
): Map<string, Partial<Box>> {
  const patches = new Map<string, Partial<Box>>();
  if (!elements.length) return patches;
  const bbox = boundingBox(elements);
  const useSelection = elements.length > 1 && baseline === "selection" && bbox;
  for (const element of elements) {
    let x = element.x;
    let y = element.y;
    switch (where) {
      case "left":
        x = useSelection ? bbox.x : 0;
        break;
      case "right":
        x = useSelection ? bbox.x + bbox.w - element.w : pageW - element.w;
        break;
      case "centerH":
        x = useSelection ? bbox.x + bbox.w / 2 - element.w / 2 : (pageW - element.w) / 2;
        break;
      case "top":
        y = useSelection ? bbox.y : 0;
        break;
      case "middle":
        y = useSelection ? bbox.y + bbox.h / 2 - element.h / 2 : (pageH - element.h) / 2;
        break;
      case "bottom":
        y = useSelection ? bbox.y + bbox.h - element.h : pageH - element.h;
        break;
    }
    patches.set(element.id, { x: round(x), y: round(y) });
  }
  return patches;
}

/**
 * 等间距分布。按水平/垂直方向排序，首末对象固定在选区两端，
 * 相邻对象之间的边距（间隙）相等；同一次操作内规则一致。
 * 对象数 < 3 时返回空补丁（调用方负责禁用按钮）。
 */
export function distributeElements(elements: Box[], axis: DistributeAxis): Map<string, Partial<Box>> {
  const patches = new Map<string, Partial<Box>>();
  if (elements.length < 3) return patches;
  const sorted = [...elements].sort((a, b) => (axis === "h" ? a.x - b.x : a.y - b.y));
  const bbox = boundingBox(sorted);
  if (!bbox) return patches;
  if (axis === "h") {
    const totalW = sorted.reduce((sum, element) => sum + element.w, 0);
    const gap = (bbox.w - totalW) / (sorted.length - 1);
    let cursor = bbox.x;
    for (const element of sorted) {
      patches.set(element.id, { x: round(cursor) });
      cursor += element.w + gap;
    }
  } else {
    const totalH = sorted.reduce((sum, element) => sum + element.h, 0);
    const gap = (bbox.h - totalH) / (sorted.length - 1);
    let cursor = bbox.y;
    for (const element of sorted) {
      patches.set(element.id, { y: round(cursor) });
      cursor += element.h + gap;
    }
  }
  return patches;
}
