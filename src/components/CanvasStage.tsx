import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from "react";
import type { Slide, SlideElement } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide, elementAt, resolveColor } from "../lib/render";
import type { Deck } from "../lib/model";
import type { AlignWhere, DistributeAxis } from "../lib/align";

type Guide = { axis: "x" | "y"; value: number };

type Props = {
  deck: Deck;
  slide: Slide;
  pageNumber: number;
  totalPages: number;
  selectedIds: string[];
  activeId: string | null;
  editingId: string | null;
  onSelect: (ids: string[]) => void;
  onToggle: (id: string) => void;
  onEdit: (id: string | null) => void;
  onBeforeChange: () => void;
  onElements: (elements: SlideElement[]) => void;
  onZoom: (zoom: number) => void;
  onAlign: (where: AlignWhere) => void;
  onDistribute: (axis: DistributeAxis) => void;
};

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type Handle = (typeof HANDLES)[number];

type DragState = {
  mode: "move" | Handle;
  startX: number;
  startY: number;
  active: SlideElement;
  origins: { id: string; origin: { x: number; y: number; w: number; h: number } }[];
  group?: { box: { x: number; y: number; w: number; h: number }; members: { id: string; x: number; y: number; w: number; h: number }[] };
};

type RotateState = { centerX: number; centerY: number; startAngle: number; base: number; id: string };

type Marquee = { startX: number; startY: number; curX: number; curY: number; active: boolean; additive: boolean };

export function CanvasStage({ deck, slide, pageNumber, totalPages, selectedIds, activeId, editingId, onSelect, onToggle, onEdit, onBeforeChange, onElements, onZoom, onAlign, onDistribute }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState(0.6);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const rotateRef = useRef<RotateState | null>(null);
  const marqueeRef = useRef<Marquee>({ startX: 0, startY: 0, curX: 0, curY: 0, active: false, additive: false });
  const [marquee, setMarquee] = useState<Marquee | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingRef = useRef<SlideElement[] | null>(null);
  const [draft, setDraft] = useState("");
  const [cellRange, setCellRange] = useState<{ tableId: string; startRow: number; startCol: number; endRow: number; endCol: number } | null>(null);
  const cellDragRef = useRef<{ tableId: string; startRow: number; startCol: number } | null>(null);
  const theme = themeOf(deck);
  const selected = slide.elements.find((element) => element.id === activeId) ?? null;
  const editing = slide.elements.find((element) => element.id === editingId) ?? null;
  const selectedSet = new Set(selectedIds);
  const groupIdsFor = (element: SlideElement): string[] =>
    element.groupId ? slide.elements.filter((item) => item.groupId === element.groupId).map((item) => item.id) : [element.id];

  useEffect(() => {
    setCellRange(null);
    cellDragRef.current = null;
  }, [activeId]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const width = box.clientWidth - 64;
      const height = box.clientHeight - 56;
      if (!width || !height) return;
      const fit = Math.min(width / deck.width, height / deck.height, 1.25);
      setScale(Math.max(0.18, fit));
      onZoom(fit);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [onZoom, deck.width, deck.height]);

  const draw = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    drawSlide(ctx, slide, theme, {
      width: deck.width, height: deck.height, pageNumber, totalPages,
      showSlideNumber: deck.showSlideNumber, footer: deck.footer,
    });
  };

  useEffect(() => {
    draw();
  }, [slide, theme, deck, pageNumber, totalPages]);

  useEffect(() => {
    const redraw = () => draw();
    window.addEventListener("lanterna:image", redraw);
    return () => window.removeEventListener("lanterna:image", redraw);
  }, [slide, theme, deck, pageNumber, totalPages]);

  // 动图交给叠在画布上的 <img> 播（drawImage 只会定格首帧），这里不再定时重绘

  useEffect(() => {
    if (editing) {
      setDraft(editing.text ?? "");
      requestAnimationFrame(() => {
        const area = document.querySelector<HTMLTextAreaElement>(".canvas-text-edit");
        if (area) { area.focus(); area.select(); }
      });
    }
  }, [editing?.id]);

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if ((event.target as HTMLElement).closest(".context-menu")) return;
      setMenu(null);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(null); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const openContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    const { x, y } = point(event.clientX, event.clientY);
    const hit = elementAt(slide, x, y);
    let ids: string[];
    if (hit) {
      ids = selectedSet.has(hit.id) ? selectedIds : [hit.id];
      if (!selectedSet.has(hit.id)) onSelect(ids);
    } else {
      ids = selectedIds;
    }
    if (!ids.length) { setMenu(null); return; }
    const shell = boxRef.current?.getBoundingClientRect();
    if (!shell) return;
    const mx = Math.min(event.clientX - shell.left, shell.width - 216);
    const my = Math.min(event.clientY - shell.top, shell.height - 260);
    setMenu({ x: Math.max(8, mx), y: Math.max(8, my) });
  };

  const menuAlign = (where: AlignWhere) => { setMenu(null); onAlign(where); };
  const menuDistribute = (axis: DistributeAxis) => { setMenu(null); onDistribute(axis); };

  const queueElements = (elements: SlideElement[]) => {
    pendingRef.current = elements;
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) onElements(pending);
    });
  };

  const flushElements = () => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) onElements(pending);
  };

  const point = (clientX: number, clientY: number) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
  };

  const cellAt = (table: SlideElement, x: number, y: number) => {
    const rows = table.rows ?? [];
    const count = Math.max(1, rows.length);
    const cols = Math.max(1, ...rows.map((row) => row.length));
    if (x < table.x || y < table.y || x > table.x + table.w || y > table.y + table.h) return null;
    const rh = table.h / count;
    const ratios = table.colWidths && table.colWidths.length === cols ? table.colWidths : Array.from({ length: cols }, () => 1);
    const total = ratios.reduce((sum, value) => sum + Math.max(0.01, value), 0);
    const row = Math.max(0, Math.min(count - 1, Math.floor((y - table.y) / rh)));
    let cursor = table.x;
    let col = cols - 1;
    for (let index = 0; index < cols; index += 1) {
      const width = (table.w * Math.max(0.01, ratios[index])) / total;
      if (x <= cursor + width) {
        col = index;
        break;
      }
      cursor += width;
    }
    return { row, col };
  };

  const mergeCellRange = () => {
    if (!cellRange) return;
    const table = slide.elements.find((element) => element.id === cellRange.tableId);
    if (!table?.rows) return;
    const row = Math.min(cellRange.startRow, cellRange.endRow);
    const col = Math.min(cellRange.startCol, cellRange.endCol);
    const rowSpan = Math.abs(cellRange.endRow - cellRange.startRow) + 1;
    const colSpan = Math.abs(cellRange.endCol - cellRange.startCol) + 1;
    if (rowSpan * colSpan < 2) return;
    onBeforeChange();
    const next = table.rows.map((line) => [...line]);
    let text = next[row]?.[col] ?? "";
    for (let r = row; r < row + rowSpan; r += 1) {
      for (let c = col; c < col + colSpan; c += 1) {
        if (r === row && c === col) continue;
        const value = (next[r]?.[c] ?? "").trim();
        if (value) text = text ? `${text} ${value}` : value;
        if (next[r]) next[r][c] = "";
      }
    }
    if (next[row]) next[row][col] = text;
    const overlaps = (other: { row: number; col: number; rows: number; cols: number }) =>
      row < other.row + other.rows && other.row < row + rowSpan && col < other.col + other.cols && other.col < col + colSpan;
    const merges = (table.merges ?? []).filter((merge) => !overlaps(merge));
    onElements(slide.elements.map((element) => element.id === table.id
      ? { ...element, rows: next, merges: [...merges, { row, col, rows: rowSpan, cols: colSpan }] }
      : element));
    setCellRange(null);
  }; 

  const snap = (element: SlideElement, x: number, y: number) => {
    const threshold = 7 / scale;
    const xs = [x, x + element.w / 2, x + element.w];
    const ys = [y, y + element.h / 2, y + element.h];
    const targetsX = [0, deck.width / 2, deck.width];
    const targetsY = [0, deck.height / 2, deck.height];
    for (const other of slide.elements) {
      if (other.id === element.id) continue;
      targetsX.push(other.x, other.x + other.w / 2, other.x + other.w);
      targetsY.push(other.y, other.y + other.h / 2, other.y + other.h);
    }
    let bestX: { delta: number; value: number } | null = null;
    let bestY: { delta: number; value: number } | null = null;
    for (const edge of xs) {
      for (const target of targetsX) {
        const delta = target - edge;
        if (Math.abs(delta) <= threshold && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) bestX = { delta, value: target };
      }
    }
    for (const edge of ys) {
      for (const target of targetsY) {
        const delta = target - edge;
        if (Math.abs(delta) <= threshold && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) bestY = { delta, value: target };
      }
    }
    const nextGuides: Guide[] = [];
    if (bestX) nextGuides.push({ axis: "x", value: bestX.value });
    if (bestY) nextGuides.push({ axis: "y", value: bestY.value });
    return { x: x + (bestX?.delta ?? 0), y: y + (bestY?.delta ?? 0), guides: nextGuides };
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || editingId) return;
    const { x, y } = point(event.clientX, event.clientY);
    const hit = elementAt(slide, x, y);
    const modifier = event.ctrlKey || event.metaKey || event.shiftKey;
    if (hit && hit.type === "table" && selected?.id === hit.id && !modifier) {
      const cell = cellAt(hit, x, y);
      if (cell) {
        cellDragRef.current = { tableId: hit.id, startRow: cell.row, startCol: cell.col };
        setCellRange({ tableId: hit.id, startRow: cell.row, startCol: cell.col, endRow: cell.row, endCol: cell.col });
        (event.target as HTMLElement).setPointerCapture(event.pointerId);
        return;
      }
    }
    if (hit) {
      const hitIds = groupIdsFor(hit);
      let nextIds: string[];
      if (modifier) {
        hitIds.forEach((id) => onToggle(id));
        nextIds = hitIds.every((id) => selectedSet.has(id)) ? selectedIds.filter((id) => !hitIds.includes(id)) : [...new Set([...selectedIds, ...hitIds])];
      } else if (selectedSet.has(hit.id)) {
        nextIds = selectedIds;
      } else {
        nextIds = hitIds;
        onSelect(nextIds);
      }
      flushElements();
      onBeforeChange();
      const origins = slide.elements
        .filter((element) => nextIds.includes(element.id))
        .map((element) => ({ id: element.id, origin: { x: element.x, y: element.y, w: element.w, h: element.h } }));
      dragRef.current = { mode: "move", startX: x, startY: y, active: hit, origins };
      (event.target as HTMLElement).setPointerCapture(event.pointerId);
    } else {
      if (!modifier) onSelect([]);
      marqueeRef.current = { startX: x, startY: y, curX: x, curY: y, active: true, additive: modifier };
      setMarquee({ ...marqueeRef.current });
    }
  };

  const onMove = (event: ReactPointerEvent) => {
    const marqueeState = marqueeRef.current;
    if (marqueeState.active) {
      const { x, y } = point(event.clientX, event.clientY);
      marqueeState.curX = x;
      marqueeState.curY = y;
      setMarquee({ ...marqueeState });
      return;
    }
    if (cellDragRef.current) {
      const table = slide.elements.find((element) => element.id === cellDragRef.current?.tableId);
      if (table) {
        const { x, y } = point(event.clientX, event.clientY);
        const cell = cellAt(table, x, y);
        if (cell) {
          setCellRange({ tableId: table.id, startRow: cellDragRef.current.startRow, startCol: cellDragRef.current.startCol, endRow: cell.row, endCol: cell.col });
        }
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag) {
      const rotate = rotateRef.current;
      if (rotate) {
        const { x, y } = point(event.clientX, event.clientY);
        let angle = rotate.base + ((Math.atan2(y - rotate.centerY, x - rotate.centerX) - rotate.startAngle) * 180) / Math.PI;
        if (event.shiftKey) angle = Math.round(angle / 15) * 15;
        angle = Math.round(((angle + 180) % 360 + 360) % 360 - 180);
        queueElements(slide.elements.map((item) => (item.id === rotate.id ? { ...item, rotation: angle } : item)));
      }
      return;
    }
    const { x, y } = point(event.clientX, event.clientY);
    const dx = x - drag.startX;
    const dy = y - drag.startY;
    if (drag.mode === "move") {
      const activeOrigin = drag.origins.find((item) => item.id === drag.active.id)?.origin ?? { x: drag.active.x, y: drag.active.y, w: drag.active.w, h: drag.active.h };
      let nx = activeOrigin.x + dx;
      let ny = activeOrigin.y + dy;
      if (event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) ny = drag.active.y; else nx = drag.active.x;
      }
      const snapped = snap(drag.active, nx, ny);
      setGuides((current) => {
        if (current.length === snapped.guides.length && current.every((guide, index) => guide.axis === snapped.guides[index].axis && guide.value === snapped.guides[index].value)) return current;
        return snapped.guides;
      });
      const deltaX = snapped.x - activeOrigin.x;
      const deltaY = snapped.y - activeOrigin.y;
      queueElements(slide.elements.map((item) => {
        const origin = drag.origins.find((entry) => entry.id === item.id)?.origin;
        if (!origin) return item;
        return { ...item, x: Math.round(origin.x + deltaX), y: Math.round(origin.y + deltaY) };
      }));
      return;
    }
    setGuides((current) => (current.length ? [] : current));
    const origin = drag.group?.box ?? drag.origins.find((item) => item.id === drag.active.id)?.origin ?? { x: drag.active.x, y: drag.active.y, w: drag.active.w, h: drag.active.h };
    let nx = origin.x;
    let ny = origin.y;
    let nw = origin.w;
    let nh = origin.h;
    if (drag.mode.includes("e")) nw = Math.max(24, origin.w + dx);
    if (drag.mode.includes("s")) nh = Math.max(24, origin.h + dy);
    if (drag.mode.includes("w")) { nw = Math.max(24, origin.w - dx); nx = origin.x + origin.w - nw; }
    if (drag.mode.includes("n")) { nh = Math.max(24, origin.h - dy); ny = origin.y + origin.h - nh; }
    const next = { ...drag.active, x: Math.round(nx), y: Math.round(ny), w: Math.round(nw), h: Math.round(nh) };
    if (drag.group) {
      const box = drag.group.box;
      const sx = Math.max(0.05, nw / Math.max(1, box.w));
      const sy = Math.max(0.05, nh / Math.max(1, box.h));
      const members = new Map(drag.group.members.map((member) => [member.id, member]));
      queueElements(slide.elements.map((item) => {
        const member = members.get(item.id);
        if (!member) return item;
        return {
          ...item,
          x: Math.round(nx + (member.x - box.x) * sx),
          y: Math.round(ny + (member.y - box.y) * sy),
          w: Math.max(8, Math.round(member.w * sx)),
          h: Math.max(8, Math.round(member.h * sy)),
        };
      }));
      return;
    }
    queueElements(slide.elements.map((item) => (item.id === drag.active.id ? next : item)));
  };

  const onUp = () => {
    const marqueeState = marqueeRef.current;
    if (marqueeState.active) {
      const left = Math.min(marqueeState.startX, marqueeState.curX);
      const right = Math.max(marqueeState.startX, marqueeState.curX);
      const top = Math.min(marqueeState.startY, marqueeState.curY);
      const bottom = Math.max(marqueeState.startY, marqueeState.curY);
      const hits = slide.elements
        .filter((element) => element.x < right && element.x + element.w > left && element.y < bottom && element.y + element.h > top)
        .map((element) => element.id);
      const ids = marqueeState.additive ? [...new Set([...selectedIds, ...hits])] : hits;
      onSelect(ids);
      marqueeRef.current = { startX: 0, startY: 0, curX: 0, curY: 0, active: false, additive: false };
      setMarquee(null);
    }
    dragRef.current = null;
    rotateRef.current = null;
    cellDragRef.current = null;
    flushElements();
    setGuides([]);
  };

  const startResize = (handle: Handle, event: ReactPointerEvent) => {
    if (!selected) return;
    event.stopPropagation();
    onBeforeChange();
    const { x, y } = point(event.clientX, event.clientY);
    const members = selected.groupId ? slide.elements.filter((element) => element.groupId === selected.groupId) : [selected];
    const box = {
      x: Math.min(...members.map((element) => element.x)),
      y: Math.min(...members.map((element) => element.y)),
      w: Math.max(...members.map((element) => element.x + element.w)) - Math.min(...members.map((element) => element.x)),
      h: Math.max(...members.map((element) => element.y + element.h)) - Math.min(...members.map((element) => element.y)),
    };
    dragRef.current = {
      mode: handle, startX: x, startY: y, active: selected,
      origins: members.map((element) => ({ id: element.id, origin: { x: element.x, y: element.y, w: element.w, h: element.h } })),
      group: selected.groupId ? { box, members: members.map((element) => ({ id: element.id, x: element.x, y: element.y, w: element.w, h: element.h })) } : undefined,
    };
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  };

  const startRotate = (event: ReactPointerEvent) => {
    if (!selected || selected.groupId) return;
    event.stopPropagation();
    onBeforeChange();
    const { x, y } = point(event.clientX, event.clientY);
    const centerX = selected.x + selected.w / 2;
    const centerY = selected.y + selected.h / 2;
    rotateRef.current = {
      centerX, centerY,
      startAngle: Math.atan2(y - centerY, x - centerX),
      base: selected.rotation ?? 0,
      id: selected.id,
    };
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  };

  const startColumnResize = (index: number, event: ReactPointerEvent) => {
    if (!selected || selected.type !== "table") return;
    event.stopPropagation();
    event.preventDefault();
    const cols = Math.max(1, ...(selected.rows ?? [["", ""]]).map((row) => row.length));
    const widths = selected.colWidths && selected.colWidths.length === cols ? [...selected.colWidths] : Array.from({ length: cols }, () => 1);
    const total = widths.reduce((sum, value) => sum + value, 0);
    const startX = event.clientX;
    const table = selected;
    onBeforeChange();
    const move = (native: PointerEvent) => {
      const delta = ((native.clientX - startX) / scale / Math.max(1, table.w)) * total;
      const min = total * 0.05;
      const next = [...widths];
      const nextLeft = Math.max(min, widths[index] + delta);
      const nextRight = Math.max(min, widths[index + 1] - delta);
      if (nextLeft + nextRight > total) return;
      next[index] = nextLeft;
      next[index + 1] = nextRight;
      onElements(slide.elements.map((item) => item.id === table.id ? { ...item, colWidths: next } : item));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const commitText = () => {
    if (!editing) return;
    onBeforeChange();
    onElements(slide.elements.map((item) => (item.id === editing.id ? { ...item, text: draft, placeholder: undefined } : item)));
    onEdit(null);
  };

  const handleStyle = (handle: Handle): CSSProperties => {
    const map: Record<Handle, [number, number, string]> = {
      nw: [0, 0, "nw-resize"], n: [0.5, 0, "n-resize"], ne: [1, 0, "ne-resize"], e: [1, 0.5, "e-resize"],
      se: [1, 1, "se-resize"], s: [0.5, 1, "s-resize"], sw: [0, 1, "sw-resize"], w: [0, 0.5, "w-resize"],
    };
    const [hx, hy, cursor] = map[handle];
    return { left: `calc(${hx * 100}% - 5px)`, top: `calc(${hy * 100}% - 5px)`, cursor };
  };

  const marqueeRect = marquee ? {
    left: Math.min(marquee.startX, marquee.curX) * scale,
    top: Math.min(marquee.startY, marquee.curY) * scale,
    width: Math.abs(marquee.curX - marquee.startX) * scale,
    height: Math.abs(marquee.curY - marquee.startY) * scale,
  } : null;

  const cellRect = (() => {
    if (!cellRange) return null;
    const table = slide.elements.find((element) => element.id === cellRange.tableId);
    if (!table?.rows) return null;
    const count = Math.max(1, table.rows.length);
    const cols = Math.max(1, ...table.rows.map((row) => row.length));
    const rh = table.h / count;
    const ratios = table.colWidths && table.colWidths.length === cols ? table.colWidths : Array.from({ length: cols }, () => 1);
    const total = ratios.reduce((sum, value) => sum + Math.max(0.01, value), 0);
    const rowA = Math.min(cellRange.startRow, cellRange.endRow);
    const rowB = Math.max(cellRange.startRow, cellRange.endRow);
    const colA = Math.min(cellRange.startCol, cellRange.endCol);
    const colB = Math.max(cellRange.startCol, cellRange.endCol);
    let offset = 0;
    let left = table.x;
    let width = 0;
    for (let index = 0; index < cols; index += 1) {
      const value = (table.w * Math.max(0.01, ratios[index])) / total;
      if (index === colA) left = table.x + offset;
      if (index >= colA && index <= colB) width += value;
      offset += value;
    }
    return {
      left: left * scale,
      top: (table.y + rowA * rh) * scale,
      width: width * scale,
      height: (rowB - rowA + 1) * rh * scale,
      rowSpan: rowB - rowA + 1,
      colSpan: colB - colA + 1,
    };
  })();

  return (
    <div className="canvas-area" ref={boxRef}>
      <div className="canvas-shell" style={{ width: deck.width * scale, height: deck.height * scale }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={openContextMenu}>
        <canvas
          ref={canvasRef}
          width={deck.width}
          height={deck.height}
          className="slide-canvas"
          onPointerDown={onPointerDown}
          onDoubleClick={(event) => {
            const hit = elementAt(slide, (event.clientX - canvasRef.current!.getBoundingClientRect().left) / scale, (event.clientY - canvasRef.current!.getBoundingClientRect().top) / scale);
            if (hit && hit.type !== "image") onEdit(hit.id);
          }}
        />
        {slide.elements
          .filter((element) => element.type === "image" && (element.src ?? "").startsWith("data:image/gif"))
          .map((element) => (
            // 动图交给真 <img> 播：canvas 上的 drawImage 只会定格在第一帧
            <img
              key={`gif-${element.id}`}
              className="canvas-gif-overlay"
              src={element.src}
              alt=""
              draggable={false}
              style={{
                left: element.x * scale,
                top: element.y * scale,
                width: element.w * scale,
                height: element.h * scale,
                opacity: element.opacity === undefined ? 1 : Math.max(0, Math.min(1, element.opacity / 100)),
                objectFit: element.fit === "cover" ? "cover" : "fill",
                transform:
                  [
                    element.rotation ? `rotate(${element.rotation}deg)` : "",
                    element.flipH ? "scaleX(-1)" : "",
                    element.flipV ? "scaleY(-1)" : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined,
              }}
            />
          ))}
        {guides.map((guide, index) => (
          <div
            key={`${guide.axis}-${index}`}
            className="snap-guide"
            style={guide.axis === "x" ? { left: guide.value * scale } : { top: guide.value * scale }}
          />
        ))}
        {slide.elements.filter((element) => selectedSet.has(element.id) && element.id !== activeId).map((element) => (
          <div
            key={element.id}
            className="selection-box secondary"
            style={{
              left: element.x * scale, top: element.y * scale, width: element.w * scale, height: element.h * scale,
            }}
          />
        ))}
        {selected && !editing && (
          <div
            className={`selection-box${selected.rotation ? " rotated" : ""}`}
            style={{
              left: selected.x * scale, top: selected.y * scale, width: selected.w * scale, height: selected.h * scale,
              transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined,
            }}
          >
            {!selected.groupId && (
              <span className="rotate-handle" title="拖动旋转（Shift 吸附 15°）" onPointerDown={startRotate} />
            )}
            {!selected.rotation && HANDLES.map((handle) => (
              <span key={handle} data-dir={handle} className="resize-handle" style={handleStyle(handle)} onPointerDown={(event) => startResize(handle, event)} />
            ))}
            {!selected.rotation && selected.type === "table" && (() => {
              const cols = Math.max(1, ...(selected.rows ?? [["", ""]]).map((row) => row.length));
              const widths = selected.colWidths && selected.colWidths.length === cols ? selected.colWidths : Array.from({ length: cols }, () => 1);
              const total = widths.reduce((sum, value) => sum + value, 0);
              let acc = 0;
              return widths.slice(0, -1).map((value, index) => {
                acc += value;
                return (
                  <span
                    key={`col-${index}`}
                    className="col-resize-handle"
                    title="拖动调整列宽"
                    style={{ left: `${(acc / total) * 100}%` }}
                    onPointerDown={(event) => startColumnResize(index, event)}
                  />
                );
              });
            })()}
            {!!selected.rotation && <span className="rotate-badge">{Math.round(selected.rotation)}°</span>}
          </div>
        )}
        {cellRect && (
          <div className="cell-range" style={{ left: cellRect.left, top: cellRect.top, width: cellRect.width, height: cellRect.height }}>
            <button
              className="cell-merge"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => { event.stopPropagation(); mergeCellRange(); }}
            >
              合并 {cellRect.rowSpan}×{cellRect.colSpan}
            </button>
          </div>
        )}
        {marqueeRect && marqueeRect.width > 2 && marqueeRect.height > 2 && (
          <div className="marquee-box" style={marqueeRect} />
        )}
        {menu && (
          <div className="context-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(event) => event.stopPropagation()}>
            <div className="cm-group">
              <button aria-label="左对齐" onClick={() => menuAlign("left")}>左对齐</button>
              <button aria-label="水平居中" onClick={() => menuAlign("centerH")}>水平居中</button>
              <button aria-label="右对齐" onClick={() => menuAlign("right")}>右对齐</button>
              <button aria-label="顶端对齐" onClick={() => menuAlign("top")}>顶端对齐</button>
              <button aria-label="垂直居中" onClick={() => menuAlign("middle")}>垂直居中</button>
              <button aria-label="底端对齐" onClick={() => menuAlign("bottom")}>底端对齐</button>
            </div>
            <div className="cm-group">
              <button aria-label="横向分布" disabled={selectedIds.length < 3} onClick={() => menuDistribute("h")}>横向分布</button>
              <button aria-label="纵向分布" disabled={selectedIds.length < 3} onClick={() => menuDistribute("v")}>纵向分布</button>
            </div>
          </div>
        )}
        {editing && (
          <textarea
            className="canvas-text-edit"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitText}
            onKeyDown={(event) => {
              if (event.key === "Escape") { event.preventDefault(); onEdit(null); }
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); commitText(); }
            }}
            style={{
              left: editing.x * scale, top: editing.y * scale, width: Math.max(120, editing.w * scale), height: Math.max(48, editing.h * scale),
              fontSize: (editing.fontSize ?? 28) * scale, fontWeight: editing.fontWeight ?? 400,
              fontStyle: editing.italic ? "italic" : "normal",
              textDecoration: [editing.underline ? "underline" : "", editing.strike ? "line-through" : ""].filter(Boolean).join(" ") || "none",
              color: resolveColor(editing.color, theme), fontFamily: theme.font, textAlign: editing.align ?? "left",
              lineHeight: editing.lineHeight ?? 1.32, padding: `${6 * scale}px`,
              transform: editing.rotation ? `rotate(${editing.rotation}deg)` : undefined,
            }}
          />
        )}
        {!slide.elements.length && (
          <div className="empty-slide-hint">空白页 · 从工具栏插入文字或形状</div>
        )}
      </div>
      <div className="zoom-pill">{Math.round(scale * 100)}%</div>
    </div>
  );
}
