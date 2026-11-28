import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import type { Slide, SlideElement } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide, elementAt, resolveColor } from "../lib/render";
import type { Deck } from "../lib/model";

type Guide = { axis: "x" | "y"; value: number };

type Props = {
  deck: Deck;
  slide: Slide;
  pageNumber: number;
  totalPages: number;
  selectedId: string | null;
  editingId: string | null;
  onSelect: (id: string | null) => void;
  onEdit: (id: string | null) => void;
  onBeforeChange: () => void;
  onElements: (elements: SlideElement[]) => void;
  onZoom: (zoom: number) => void;
};

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type Handle = (typeof HANDLES)[number];

export function CanvasStage({ deck, slide, pageNumber, totalPages, selectedId, editingId, onSelect, onEdit, onBeforeChange, onElements, onZoom }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState(0.6);
  const [guides, setGuides] = useState<Guide[]>([]);
  const dragRef = useRef<{ mode: "move" | Handle; startX: number; startY: number; element: SlideElement; origin: { x: number; y: number; w: number; h: number } } | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingRef = useRef<SlideElement[] | null>(null);
  const [draft, setDraft] = useState("");
  const theme = themeOf(deck);
  const selected = slide.elements.find((element) => element.id === selectedId) ?? null;
  const editing = slide.elements.find((element) => element.id === editingId) ?? null;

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

  const point = (event: ReactPointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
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
    const { x, y } = point(event);
    const hit = elementAt(slide, x, y);
    if (!hit) { onSelect(null); return; }
    onSelect(hit.id);
    flushElements();
    onBeforeChange();
    dragRef.current = { mode: "move", startX: x, startY: y, element: hit, origin: { x: hit.x, y: hit.y, w: hit.w, h: hit.h } };
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  };

  const onMove = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = point(event);
    const dx = x - drag.startX;
    const dy = y - drag.startY;
    let next: SlideElement;
    if (drag.mode === "move") {
      let nx = drag.origin.x + dx;
      let ny = drag.origin.y + dy;
      if (event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) ny = drag.origin.y; else nx = drag.origin.x;
      }
      const snapped = snap(drag.element, nx, ny);
      setGuides((current) => {
        if (current.length === snapped.guides.length && current.every((guide, index) => guide.axis === snapped.guides[index].axis && guide.value === snapped.guides[index].value)) return current;
        return snapped.guides;
      });
      next = { ...drag.element, x: Math.round(snapped.x), y: Math.round(snapped.y) };
    } else {
      setGuides((current) => (current.length ? [] : current));
      const origin = drag.origin;
      let nx = origin.x;
      let ny = origin.y;
      let nw = origin.w;
      let nh = origin.h;
      if (drag.mode.includes("e")) nw = Math.max(24, origin.w + dx);
      if (drag.mode.includes("s")) nh = Math.max(24, origin.h + dy);
      if (drag.mode.includes("w")) { nw = Math.max(24, origin.w - dx); nx = origin.x + origin.w - nw; }
      if (drag.mode.includes("n")) { nh = Math.max(24, origin.h - dy); ny = origin.y + origin.h - nh; }
      next = { ...drag.element, x: Math.round(nx), y: Math.round(ny), w: Math.round(nw), h: Math.round(nh) };
    }
    queueElements(slide.elements.map((item) => (item.id === drag.element.id ? next : item)));
  };

  const onUp = () => {
    dragRef.current = null;
    flushElements();
    setGuides([]);
  };

  const startResize = (handle: Handle, event: ReactPointerEvent) => {
    if (!selected) return;
    event.stopPropagation();
    onBeforeChange();
    const { x, y } = point(event);
    dragRef.current = { mode: handle, startX: x, startY: y, element: selected, origin: { x: selected.x, y: selected.y, w: selected.w, h: selected.h } };
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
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

  return (
    <div className="canvas-area" ref={boxRef}>
      <div className="canvas-shell" style={{ width: deck.width * scale, height: deck.height * scale }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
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
        {guides.map((guide, index) => (
          <div
            key={`${guide.axis}-${index}`}
            className="snap-guide"
            style={guide.axis === "x" ? { left: guide.value * scale } : { top: guide.value * scale }}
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
            {!selected.rotation && HANDLES.map((handle) => (
              <span key={handle} data-dir={handle} className="resize-handle" style={handleStyle(handle)} onPointerDown={(event) => startResize(handle, event)} />
            ))}
            {!!selected.rotation && <span className="rotate-badge">{Math.round(selected.rotation)}°</span>}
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
