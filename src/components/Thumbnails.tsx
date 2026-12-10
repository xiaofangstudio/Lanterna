import { Fragment, useEffect, useRef } from "react";
import type { Deck, Slide } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide } from "../lib/render";

const THUMB_SCALE = 0.375;

function Thumb({ deck, slide, index }: { deck: Deck; slide: Slide; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive) return;
      const canvas = ref.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(THUMB_SCALE, 0, 0, THUMB_SCALE, 0, 0);
      drawSlide(ctx, slide, themeOf(deck), {
        width: deck.width, height: deck.height, pageNumber: index + 1, totalPages: deck.slides.length,
        showSlideNumber: deck.showSlideNumber, footer: deck.footer,
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };
    paint();
    // 图片是异步解码的，解码完成后再补画一次，否则缩略图永远是空白占位
    window.addEventListener("lanterna:image", paint);
    return () => {
      alive = false;
      window.removeEventListener("lanterna:image", paint);
    };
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
  selected: number[];
  onPick: (index: number, shift: boolean, additive: boolean) => void;
  onAdd: () => void;
  onReorder: (from: number, to: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onDeleteSelected: () => void;
  onDuplicateSelected: () => void;
  onHideSelected: () => void;
  onShowSelected: () => void;
  onClearSelected: () => void;
  size: "small" | "normal" | "large";
  onSize: (size: "small" | "normal" | "large") => void;
};

const SIZES: Array<"small" | "normal" | "large"> = ["small", "normal", "large"];

export function Thumbnails({
  deck, index, selected, onPick, onAdd, onReorder, onDuplicate, onDelete,
  onDeleteSelected, onDuplicateSelected, onHideSelected, onShowSelected, onClearSelected, size, onSize,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const sizeIndex = SIZES.indexOf(size);
  const step = (delta: number) => {
    const next = SIZES[Math.min(SIZES.length - 1, Math.max(0, sizeIndex + delta))];
    if (next !== size) onSize(next);
  };
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>(".thumb-item.active");
    if (!list || !active) return;
    const top = active.offsetTop;
    const bottom = top + active.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top - 8;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 8;
  }, [index, size]);
  return (
    <aside className="thumb-rail">
      <div className="rail-head">
        <span>幻灯片</span>
        <div className="rail-right">
          <span className="rail-count">{deck.slides.length}</span>
          <div className="rail-size" title="缩略图大小">
            <button type="button" onClick={() => step(-1)} disabled={sizeIndex === 0} title="缩小缩略图" aria-label="缩小缩略图">−</button>
            <button type="button" onClick={() => step(1)} disabled={sizeIndex === SIZES.length - 1} title="放大缩略图" aria-label="放大缩略图">＋</button>
          </div>
        </div>
      </div>
      {selected.length > 0 ? (
        <div className="thumb-batch">
          <span className="thumb-batch-count">已选 {selected.length} 页</span>
          <button type="button" className="thumb-batch-hide" onClick={onHideSelected} title="放映时跳过这些页">
            隐藏
          </button>
          <button type="button" className="thumb-batch-show" onClick={onShowSelected} title="恢复这些页的放映">
            恢复
          </button>
          <button type="button" className="thumb-batch-dup" onClick={onDuplicateSelected} title="复制选中的页，接在选区最后一张之后">
            复制
          </button>
          <button
            type="button"
            className="thumb-batch-del"
            onClick={onDeleteSelected}
            disabled={selected.length >= deck.slides.length}
            title={selected.length >= deck.slides.length ? "至少要留一页" : "删除选中的幻灯片（Ctrl+Z 可撤销）"}
          >
            批量删除
          </button>
          <button type="button" className="thumb-batch-clear" onClick={onClearSelected} title="清空多选">
            取消
          </button>
        </div>
      ) : (
        <div className="thumb-hint">Ctrl 点选多页，Shift 选一段</div>
      )}
      <div className="thumb-list" ref={listRef}>
        {deck.slides.map((slide, slideIndex) => {
          const nextSection = slide.section
            ? deck.slides.slice(slideIndex + 1).findIndex((item) => item.section)
            : -1;
          const span = slide.section
            ? nextSection === -1 ? deck.slides.length - slideIndex : nextSection + 1
            : 0;
          return (
          <Fragment key={slide.id}>
          {slide.section ? (
            <div className="thumb-section" title={`${slide.section} · ${span} 页`}>
              <span>{slide.section}</span>
              <em>{span}</em>
            </div>
          ) : null}
          <div
            className={`thumb-item${slideIndex === index ? " active" : ""}${slide.hidden ? " is-hidden" : ""}${selected.includes(slideIndex) ? " selected" : ""}`}
            draggable
            onDragStart={(event) => event.dataTransfer.setData("text/lanterna", String(slideIndex))}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const from = Number(event.dataTransfer.getData("text/lanterna"));
              if (Number.isFinite(from) && from !== slideIndex) onReorder(from, slideIndex);
            }}
            onClick={(event) => onPick(slideIndex, event.shiftKey, event.ctrlKey || event.metaKey)}
          >
            <span className="thumb-index">{String(slideIndex + 1).padStart(2, "0")}</span>
            <Thumb deck={deck} slide={slide} index={slideIndex} />
            {selected.includes(slideIndex) ? <span className="thumb-tick">✓</span> : null}
            <div className="thumb-actions" onClick={(event) => event.stopPropagation()}>
              <button title="复制" onClick={() => onDuplicate(slideIndex)}>⧉</button>
              <button title="删除" onClick={() => onDelete(slideIndex)}>×</button>
            </div>
            {slide.hidden ? <span className="thumb-hidden">已隐藏</span> : null}
          </div>
          </Fragment>
          );
        })}
      </div>
      <button className="rail-add" onClick={onAdd}><span>＋</span> 新建幻灯片</button>
    </aside>
  );
}
