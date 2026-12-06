import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { ImageCrop } from "../lib/model";

type Props = {
  src: string;
  naturalW: number;
  naturalH: number;
  frameW: number;
  frameH: number;
  initial?: ImageCrop;
  onCancel: () => void;
  onApply: (crop: ImageCrop) => void;
};

type Mode = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

const MIN = 0.06;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const defaultCrop = (naturalW: number, naturalH: number, frameW: number, frameH: number): ImageCrop => {
  const sourceRatio = naturalW / naturalH || 1;
  const frameRatio = frameW / frameH || 1;
  if (sourceRatio > frameRatio) {
    const w = frameRatio / sourceRatio;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = sourceRatio / frameRatio;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
};

const handles: { mode: Mode; x: number; y: number; cursor: string }[] = [
  { mode: "nw", x: 0, y: 0, cursor: "nwse-resize" },
  { mode: "n", x: 50, y: 0, cursor: "ns-resize" },
  { mode: "ne", x: 100, y: 0, cursor: "nesw-resize" },
  { mode: "e", x: 100, y: 50, cursor: "ew-resize" },
  { mode: "se", x: 100, y: 100, cursor: "nwse-resize" },
  { mode: "s", x: 50, y: 100, cursor: "ns-resize" },
  { mode: "sw", x: 0, y: 100, cursor: "nesw-resize" },
  { mode: "w", x: 0, y: 50, cursor: "ew-resize" },
];

export function CropDialog({ src, naturalW, naturalH, frameW, frameH, initial, onCancel, onApply }: Props) {
  const [crop, setCrop] = useState<ImageCrop>(() => {
    if (initial && initial.w > 0 && initial.h > 0) return { ...initial };
    return defaultCrop(naturalW, naturalH, frameW, frameH);
  });
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: Mode; startX: number; startY: number; start: ImageCrop } | null>(null);
  const ratio = (frameW / frameH) * (naturalH / naturalW);

  const display = useMemo(() => {
    const maxW = Math.min(680, Math.max(320, window.innerWidth - 260));
    const maxH = Math.min(430, Math.max(240, window.innerHeight - 300));
    const ratio = naturalW / naturalH || 1;
    if (ratio >= maxW / maxH) return { w: maxW, h: Math.round(maxW / ratio) };
    return { w: Math.round(maxH * ratio), h: maxH };
  }, [naturalW, naturalH]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const begin = (event: ReactPointerEvent, mode: Mode) => {
    event.preventDefault();
    event.stopPropagation();
    stageRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { mode, startX: event.clientX, startY: event.clientY, start: crop };
  };

  const move = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startX) / display.w;
    const dy = (event.clientY - drag.startY) / display.h;
    const start = drag.start;
    let { x, y, w, h } = start;
    if (drag.mode === "move") {
      x = clamp(start.x + dx, 0, 1 - w);
      y = clamp(start.y + dy, 0, 1 - h);
      setCrop({ x, y, w, h });
      return;
    }
    if (drag.mode.includes("w")) {
      const nextX = clamp(start.x + dx, 0, start.x + start.w - MIN);
      w = start.x + start.w - nextX;
      x = nextX;
    }
    if (drag.mode.includes("e")) {
      w = clamp(start.w + dx, MIN, 1 - start.x);
    }
    if (drag.mode.includes("n")) {
      const nextY = clamp(start.y + dy, 0, start.y + start.h - MIN);
      h = start.y + start.h - nextY;
      y = nextY;
    }
    if (drag.mode.includes("s")) {
      h = clamp(start.h + dy, MIN, 1 - start.y);
    }
    let next = { x, y, w, h };
    if (ratio > 0) {
      if (drag.mode === "n" || drag.mode === "s") {
        w = h * ratio;
      } else {
        h = w / ratio;
      }
      if (w > 1) { w = 1; h = w / ratio; }
      if (h > 1) { h = 1; w = h * ratio; }
      if (w < MIN) { w = MIN; h = w / ratio; }
      if (h < MIN) { h = MIN; w = h * ratio; }
      if (drag.mode.includes("w")) x = start.x + start.w - w;
      else if (!drag.mode.includes("e")) x = next.x + (next.w - w) / 2;
      if (drag.mode.includes("n")) y = start.y + start.h - h;
      else if (!drag.mode.includes("s")) y = next.y + (next.h - h) / 2;
      next = { x: clamp(x, 0, 1 - w), y: clamp(y, 0, 1 - h), w, h };
    }
    setCrop(next);
  };

  const end = (event: ReactPointerEvent) => {
    if (dragRef.current) stageRef.current?.releasePointerCapture(event.pointerId);
    dragRef.current = null;
  };

  return (
    <div className="crop-modal-mask" onPointerDown={onCancel}>
      <div className="crop-modal" onPointerDown={(event) => event.stopPropagation()}>
        <div className="crop-modal-head">
          <strong>手动裁剪</strong>
          <span>拖动边框或整块选区，只保留框内画面</span>
        </div>
        <div
          ref={stageRef}
          className="crop-stage"
          style={{ width: display.w, height: display.h }}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <img src={src} alt="" draggable={false} style={{ width: display.w, height: display.h }} />
          <div
            className="crop-frame"
            style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}
            onPointerDown={(event) => begin(event, "move")}
          >
            <span className="crop-third v1" />
            <span className="crop-third v2" />
            <span className="crop-third h1" />
            <span className="crop-third h2" />
            {handles.map((handle) => (
              <span
                key={handle.mode}
                className="crop-handle"
                style={{ left: `${handle.x}%`, top: `${handle.y}%`, cursor: handle.cursor }}
                onPointerDown={(event) => begin(event, handle.mode)}
              />
            ))}
          </div>
        </div>
        <div className="crop-modal-foot">
          <span className="crop-size">
            原图 {Math.round(naturalW)}×{Math.round(naturalH)} · 选区 {Math.round(crop.w * 100)}% × {Math.round(crop.h * 100)}% · 框比例 {frameW}:{frameH}
          </span>
          <div className="crop-actions">
            <button onClick={() => setCrop(defaultCrop(naturalW, naturalH, frameW, frameH))}>重置</button>
            <button onClick={onCancel}>取消</button>
            <button className="primary" onClick={() => onApply(crop)}>应用裁剪</button>
          </div>
        </div>
      </div>
    </div>
  );
}
