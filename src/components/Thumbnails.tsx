import { useEffect, useRef } from "react";
import type { Deck } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide } from "../lib/render";

function Thumb({ deck, index }: { deck: Deck; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) drawSlide(ctx, deck.slides[index], themeOf(deck));
  }, [deck, index]);
  return <canvas ref={ref} width={1280} height={720} className="thumb-canvas" />;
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
            className={`thumb-item${slideIndex === index ? " active" : ""}`}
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
            <Thumb deck={deck} index={slideIndex} />
            <div className="thumb-actions" onClick={(event) => event.stopPropagation()}>
              <button title="复制" onClick={() => onDuplicate(slideIndex)}>⧉</button>
              <button title="删除" onClick={() => onDelete(slideIndex)}>×</button>
            </div>
          </div>
        ))}
      </div>
      <button className="rail-add" onClick={onAdd}><span>＋</span> 新建幻灯片</button>
    </aside>
  );
}
