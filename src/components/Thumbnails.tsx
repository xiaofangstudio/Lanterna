import { useEffect, useRef } from "react";
import type { Deck, Slide } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide } from "../lib/render";

const THUMB_SCALE = 0.375;

function Thumb({ deck, slide, index }: { deck: Deck; slide: Slide; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(THUMB_SCALE, 0, 0, THUMB_SCALE, 0, 0);
    drawSlide(ctx, slide, themeOf(deck), {
      width: deck.width, height: deck.height, pageNumber: index + 1, totalPages: deck.slides.length,
      showSlideNumber: deck.showSlideNumber, footer: deck.footer,
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }, [deck, slide, index]);
  return (
    <canvas
      ref={ref}
      width={deck.width * THUMB_SCALE}
      height={deck.height * THUMB_SCALE}
      className="thumb-canvas"
      style={{ aspectRatio: `${deck.width} / ${deck.height}` }}
    />
  );
}

type Props = {
  deck: Deck;
  index: number;
  onSelect: (index: number) => void;
  onAdd: () => void;
  onReorder: (from: number, to: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
};

export function Thumbnails({ deck, index, onSelect, onAdd, onReorder, onDuplicate, onDelete }: Props) {
  return (
    <aside className="thumb-rail">
      <div className="rail-head">
        <span>幻灯片</span>
        <span className="rail-count">{deck.slides.length}</span>
      </div>
      <div className="thumb-list">
        {deck.slides.map((slide, slideIndex) => (
          <div
            key={slide.id}
            className={`thumb-item${slideIndex === index ? " active" : ""}${slide.hidden ? " is-hidden" : ""}`}
            draggable
            onDragStart={(event) => event.dataTransfer.setData("text/lanterna", String(slideIndex))}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const from = Number(event.dataTransfer.getData("text/lanterna"));
              if (Number.isFinite(from) && from !== slideIndex) onReorder(from, slideIndex);
            }}
            onClick={() => onSelect(slideIndex)}
          >
            <span className="thumb-index">{String(slideIndex + 1).padStart(2, "0")}</span>
            <Thumb deck={deck} slide={slide} index={slideIndex} />
            <div className="thumb-actions" onClick={(event) => event.stopPropagation()}>
              <button title="复制" onClick={() => onDuplicate(slideIndex)}>⧉</button>
              <button title="删除" onClick={() => onDelete(slideIndex)}>×</button>
            </div>
            {slide.hidden ? <span className="thumb-hidden">已隐藏</span> : null}
          </div>
        ))}
      </div>
      <button className="rail-add" onClick={onAdd}><span>＋</span> 新建幻灯片</button>
    </aside>
  );
}
