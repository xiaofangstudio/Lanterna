import { useEffect, useState } from "react";
import type { AnimKind, Deck, ImageFit, LayoutKind, Slide, SlideElement, ThemeId, TransitionDirection, TransitionKind } from "../lib/model";
import { THEMES } from "../lib/model";
import { orderedAnimated } from "../lib/render";
import { tableSize } from "../lib/search";
import type { AlignBaseline, AlignWhere, DistributeAxis } from "../lib/align";

type Props = {
  deck: Deck;
  slide: Slide;
  selected: SlideElement | null;
  selectedIds: string[];
  selectionBbox: { x: number; y: number; w: number; h: number } | null;
  onPatchElement: (id: string, patch: Partial<SlideElement>, commit?: boolean) => void;
  onPatchSlide: (patch: Partial<Slide>, commit?: boolean) => void;
  onPatchDeck: (patch: Partial<Deck>, key?: string) => void;
  onAspect: (width: number, height?: number) => void;
  onAlign: (where: AlignWhere) => void;
  onDistribute: (axis: DistributeAxis) => void;
  onAlignBaseline: AlignBaseline;
  onSetAlignBaseline: (baseline: AlignBaseline) => void;
  onLayerEdge: (edge: "front" | "back") => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onLayer: (direction: -1 | 1) => void;
  onTheme: (theme: ThemeId) => void;
  onLayout: (layout: LayoutKind) => void;
  onReplaceImage: () => void;
  onCropImage: (id: string, ratio: "16:9" | "4:3" | "1:1" | "source") => void;
  onFitImage: (id: string, fit: ImageFit) => void;
  onResizeTable: (id: string, action: "row+" | "row-" | "col+" | "col-") => void;
};

const TRANSITIONS: { id: TransitionKind; label: string }[] = [
  { id: "fade", label: "淡出" }, { id: "push", label: "推进" }, { id: "wipe", label: "擦除" },
  { id: "none", label: "无" },
];

const TRANSITION_DIRS: { id: TransitionDirection; label: string }[] = [
  { id: "up", label: "向上" }, { id: "down", label: "向下" },
  { id: "left", label: "向左" }, { id: "right", label: "向右" },
];

const LAYOUTS: { id: LayoutKind; label: string }[] = [
  { id: "title", label: "标题页" }, { id: "content", label: "内容页" }, { id: "two", label: "两栏" },
  { id: "image", label: "图片页" }, { id: "blank", label: "空白" },
];

function ColorField({ label, value, onChange }: { label: string; value?: string; onChange: (value: string) => void }) {
  const token = value && !value.startsWith("#") ? value : "";
  return (
    <label className="field color-field">
      <span>{label}</span>
      <div className="color-row">
        <input
          type="color"
          value={value?.startsWith("#") ? value : "#ffffff"}
          onChange={(event) => onChange(event.target.value)}
        />
        <select value={token} onChange={(event) => onChange(event.target.value)}>
          <option value="">自定义</option>
          <option value="text">主题文字</option>
          <option value="accent">主题强调</option>
          <option value="muted">主题次要</option>
          <option value="soft">浅色块</option>
          <option value="white">白色</option>
        </select>
      </div>
    </label>
  );
}

function NumberField({ label, value, onChange, step = 1, min }: { label: string; value: number; onChange: (value: number) => void; step?: number; min?: number }) {
  const format = (input: number) => (step < 1 ? String(Math.round(input * 100) / 100) : String(Math.round(input)));
  const [draft, setDraft] = useState(format(value));
  useEffect(() => setDraft(format(value)), [value, step]);
  return (
    <label className="field mini">
      <span>{label}</span>
      <input
        type="number"
        value={draft}
        step={step}
        min={min}
        onChange={(event) => {
          setDraft(event.target.value);
          const parsed = Number(event.target.value);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
      />
    </label>
  );
}

export function Inspector({ deck, slide, selected, selectedIds, selectionBbox, onPatchElement, onPatchSlide, onPatchDeck, onAspect, onAlign, onDistribute, onAlignBaseline, onSetAlignBaseline, onLayerEdge, onDelete, onDuplicate, onLayer, onTheme, onLayout, onReplaceImage, onCropImage, onFitImage, onResizeTable }: Props) {
  const animation = selected?.animation;
  const multi = selectedIds.length > 1;
  const animated = orderedAnimated(slide);
  const animRank = selected && animation ? animated.findIndex((element) => element.id === selected.id) + 1 : 0;
  const moveAnimation = (edge: "first" | "last") => {
    if (!selected || !animation) return;
    const orders = animated.map((element) => element.animation?.order ?? 0);
    const order = edge === "first" ? Math.min(...orders, 0) - 1 : Math.max(...orders, 0) + 1;
    onPatchElement(selected.id, { animation: { ...animation, order } }, true);
  };
  return (
    <aside className="inspector">
      <div className="inspector-head">
        <span>{multi ? `已选 ${selectedIds.length} 个对象` : selected ? (selected.type === "text" ? "文字" : selected.type === "shape" ? "形状" : selected.type === "image" ? "图片" : "表格") : "页面设置"}</span>
        {(selected || multi) && <div className="head-actions"><button onClick={onDuplicate}>复制</button><button onClick={onDelete}>删除</button></div>}
      </div>
      <div className="inspector-body">
        {multi && (
          <section className="inspector-section">
            <h4>选区包围盒</h4>
            <div className="field-row">
              <label className="field mini"><span>X</span><input value={Math.round(selectionBbox?.x ?? 0)} readOnly /></label>
              <label className="field mini"><span>Y</span><input value={Math.round(selectionBbox?.y ?? 0)} readOnly /></label>
            </div>
            <div className="field-row">
              <label className="field mini"><span>宽</span><input value={Math.round(selectionBbox?.w ?? 0)} readOnly /></label>
              <label className="field mini"><span>高</span><input value={Math.round(selectionBbox?.h ?? 0)} readOnly /></label>
            </div>
            <div className="rb-baseline-row" role="group" aria-label="对齐基准">
              <button className={`rb-choice${onAlignBaseline === "page" ? " active" : ""}`} aria-pressed={onAlignBaseline === "page"} onClick={() => onSetAlignBaseline("page")}>页面</button>
              <button className={`rb-choice${onAlignBaseline === "selection" ? " active" : ""}`} aria-pressed={onAlignBaseline === "selection"} onClick={() => onSetAlignBaseline("selection")}>选区</button>
            </div>
            <div className="align-grid">
              <button onClick={() => onAlign("left")}>左对齐</button>
              <button onClick={() => onAlign("centerH")}>水平居中</button>
              <button onClick={() => onAlign("right")}>右对齐</button>
              <button onClick={() => onAlign("top")}>顶对齐</button>
              <button onClick={() => onAlign("middle")}>垂直居中</button>
              <button onClick={() => onAlign("bottom")}>底对齐</button>
            </div>
            <div className="layer-row">
              <button disabled={selectedIds.length < 3} onClick={() => onDistribute("h")}>横向分布</button>
              <button disabled={selectedIds.length < 3} onClick={() => onDistribute("v")}>纵向分布</button>
            </div>
            {selectedIds.length < 3 && <p className="hint">分布需要 3 个及以上对象。</p>}
          </section>
        )}
        {!selected && (
          <>
            <section className="inspector-section">
              <h4>版式</h4>
              <div className="layout-grid">
                {LAYOUTS.map((layout) => (
                  <button key={layout.id} className={`layout-tile${slide.layout === layout.id ? " active" : ""}`} onClick={() => onLayout(layout.id)}>
                    <span className={`layout-glyph ${layout.id}`}><i /><i /><i /></span>
                    {layout.label}
                  </button>
                ))}
              </div>
            </section>
            <section className="inspector-section">
              <h4>页面</h4>
              <label className="field"><span>画布比例</span>
                <div className="aspect-row">
                  <button className={deck.width === 960 ? "active" : ""} onClick={() => onAspect(960, 720)}>4:3</button>
                  <button className={deck.width === 1280 ? "active" : ""} onClick={() => onAspect(1280, 720)}>16:9</button>
                </div>
              </label>
              <label className="field"><span>幻灯片编号</span>
                <button className={`toggle-mini${deck.showSlideNumber ? " active" : ""}`} onClick={() => onPatchDeck({ showSlideNumber: !deck.showSlideNumber })}>
                  {deck.showSlideNumber ? "显示" : "隐藏"}
                </button>
              </label>
              <label className="field"><span>页脚</span>
                <input className="footer-input" value={deck.footer ?? ""} placeholder="例如：小方工作室 · 2026" onChange={(event) => onPatchDeck({ footer: event.target.value })} />
              </label>
              <label className="field"><span>背景</span>
                <div className="color-row">
                  <input type="color" value={slide.background ?? "#ffffff"} onChange={(event) => onPatchSlide({ background: event.target.value }, false)} onBlur={() => onPatchSlide({}, true)} />
                  <button className="ghost-mini" onClick={() => onPatchSlide({ background: undefined })}>跟随主题</button>
                </div>
              </label>
              <label className="field"><span>切换</span>
                <select value={slide.transition} onChange={(event) => onPatchSlide({ transition: event.target.value as TransitionKind })}>
                  {TRANSITIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              {(slide.transition === "push" || slide.transition === "wipe") && (
                <label className="field"><span>方向</span>
                  <select value={slide.transitionDir ?? "right"} onChange={(event) => onPatchSlide({ transitionDir: event.target.value as TransitionDirection })}>
                    {TRANSITION_DIRS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                </label>
              )}
            </section>
            <section className="inspector-section">
              <h4>主题换肤</h4>
              <div className="theme-list">
                {THEMES.map((theme) => (
                  <button key={theme.id} className={`theme-chip${deck.theme === theme.id ? " active" : ""}`} onClick={() => onTheme(theme.id)}>
                    <span className="theme-dots"><i style={{ background: theme.bg }} /><i style={{ background: theme.text }} /><i style={{ background: theme.accent }} /></span>
                    {theme.name}
                  </button>
                ))}
              </div>
              <p className="hint">换肤只改配色，文字、位置和动画保持不动。</p>
            </section>
            <section className="inspector-section">
              <h4>备注</h4>
              <textarea className="notes-input" value={slide.notes} rows={5} placeholder="讲者视图会显示这里的备注" onChange={(event) => onPatchSlide({ notes: event.target.value }, false)} onBlur={() => onPatchSlide({}, true)} />
            </section>
          </>
        )}
        {selected && (
          <>
            {(selected.type === "text" || selected.type === "shape") && (
              <section className="inspector-section">
                <h4>内容</h4>
                <textarea
                  className="text-input"
                  rows={selected.type === "text" ? 4 : 2}
                  value={selected.text ?? ""}
                  onChange={(event) => onPatchElement(selected.id, { text: event.target.value }, false)}
                  onBlur={() => onPatchElement(selected.id, {}, true)}
                />
                {"fontSize" in selected && (
                  <div className="field-row">
                    <NumberField label="字号" value={selected.fontSize ?? 28} min={8} onChange={(value) => onPatchElement(selected.id, { fontSize: Math.max(8, value) }, true)} />
                    <label className="field mini"><span>字重</span>
                      <select value={selected.fontWeight ?? 400} onChange={(event) => onPatchElement(selected.id, { fontWeight: Number(event.target.value) }, true)}>
                        <option value={400}>常规</option><option value={500}>中等</option><option value={700}>加粗</option>
                      </select>
                    </label>
                  </div>
                )}
               {"fontSize" in selected && (
                  <div className="field-row">
                    <label className="field mini"><span>对齐</span>
                      <select value={selected.align ?? "left"} onChange={(event) => onPatchElement(selected.id, { align: event.target.value as SlideElement["align"] }, true)}>
                        <option value="left">左</option><option value="center">中</option><option value="right">右</option>
                      </select>
                    </label>
                    <NumberField label="行高" value={selected.lineHeight ?? 1.32} step={0.05} min={0.8} onChange={(value) => onPatchElement(selected.id, { lineHeight: value }, true)} />
                  </div>
                )}
                <ColorField label="文字颜色" value={selected.color} onChange={(value) => onPatchElement(selected.id, { color: value }, true)} />
                {"fontSize" in selected && (
                  <div className="field-row style-row">
                    <button className={`style-toggle${selected.italic ? " active" : ""}`} title="斜体" onClick={() => onPatchElement(selected.id, { italic: !selected.italic }, true)}><i>I</i></button>
                    <button className={`style-toggle${selected.underline ? " active" : ""}`} title="下划线" onClick={() => onPatchElement(selected.id, { underline: !selected.underline }, true)}><u>U</u></button>
                    <button className={`style-toggle${selected.strike ? " active" : ""}`} title="删除线" onClick={() => onPatchElement(selected.id, { strike: !selected.strike }, true)}><s>S</s></button>
                    <span className="style-note">斜体 / 下划线 / 删除线</span>
                  </div>
                )}
              </section>
            )}
            {(selected.type === "shape" || selected.type === "table") && (
              <section className="inspector-section">
                <h4>{selected.type === "shape" ? "形状" : "表格"}</h4>
                {selected.type === "table" && (
                  <>
                    <textarea className="text-input mono" rows={5} value={(selected.rows ?? []).map((row) => row.join("\t")).join("\n")} onChange={(event) => onPatchElement(selected.id, { rows: event.target.value.split("\n").map((line) => line.split("\t")) }, false)} onBlur={() => onPatchElement(selected.id, {}, true)} />
                    <div className="table-size-row">
                      <span>{tableSize(selected.rows ?? []).rows} 行 · {tableSize(selected.rows ?? []).cols} 列</span>
                      <div className="table-tools">
                        <button onClick={() => onResizeTable(selected.id, "row+")}>+行</button>
                        <button onClick={() => onResizeTable(selected.id, "row-")}>−行</button>
                        <button onClick={() => onResizeTable(selected.id, "col+")}>+列</button>
                        <button onClick={() => onResizeTable(selected.id, "col-")}>−列</button>
                      </div>
                    </div>
                  </>
                )}
                <ColorField label="填充" value={selected.fill} onChange={(value) => onPatchElement(selected.id, { fill: value }, true)} />
                {"stroke" in selected && <ColorField label="描边" value={selected.stroke} onChange={(value) => onPatchElement(selected.id, { stroke: value }, true)} />}
                {"shape" in selected && <NumberField label="线宽" value={selected.strokeWidth ?? 1} min={0} onChange={(value) => onPatchElement(selected.id, { strokeWidth: value }, true)} />}
              </section>
            )}
            {selected.type === "image" && (
              <section className="inspector-section">
                <h4>图片</h4>
                <button className="block-button" onClick={onReplaceImage}>替换图片</button>
                <div className="fit-row">
                  <button className={selected.fit === "cover" ? "active" : ""} onClick={() => onFitImage(selected.id, "cover")}>填充框</button>
                  <button className={!selected.fit || selected.fit === "stretch" ? "active" : ""} onClick={() => onFitImage(selected.id, "stretch")}>拉伸</button>
                </div>
                <div className="crop-grid">
                  <button onClick={() => onCropImage(selected.id, "16:9")}>裁 16:9</button>
                  <button onClick={() => onCropImage(selected.id, "4:3")}>裁 4:3</button>
                  <button onClick={() => onCropImage(selected.id, "1:1")}>裁 1:1</button>
                  <button onClick={() => onCropImage(selected.id, "source")}>原图比例</button>
                </div>
                <p className="hint">填充框会居中裁掉多余部分；拉伸会把整张图压进框内。{selected.naturalW ? ` 源图 ${selected.naturalW}×${selected.naturalH}` : ""}</p>
              </section>
            )}
            <section className="inspector-section">
              <h4>位置与尺寸</h4>
              <div className="field-row">
                <NumberField label="X" value={selected.x} onChange={(value) => onPatchElement(selected.id, { x: value }, true)} />
                <NumberField label="Y" value={selected.y} onChange={(value) => onPatchElement(selected.id, { y: value }, true)} />
              </div>
              <div className="field-row">
                <NumberField label="宽" value={selected.w} min={8} onChange={(value) => onPatchElement(selected.id, { w: value }, true)} />
                <NumberField label="高" value={selected.h} min={8} onChange={(value) => onPatchElement(selected.id, { h: value }, true)} />
              </div>
              <div className="field-row rotation-row">
                <NumberField label="旋转°" value={selected.rotation ?? 0} step={15} min={-180} onChange={(value) => onPatchElement(selected.id, { rotation: Math.max(-180, Math.min(180, value)) }, true)} />
                <button className="ghost-mini" onClick={() => onPatchElement(selected.id, { rotation: ((selected.rotation ?? 0) - 90 + 540) % 360 - 180 }, true)}>左转 90°</button>
                <button className="ghost-mini" onClick={() => onPatchElement(selected.id, { rotation: ((selected.rotation ?? 0) + 90 + 540) % 360 - 180 }, true)}>右转 90°</button>
              </div>
              <div className="align-grid">
                <button onClick={() => onAlign("left")}>左对齐</button>
                <button onClick={() => onAlign("centerH")}>水平居中</button>
                <button onClick={() => onAlign("right")}>右对齐</button>
                <button onClick={() => onAlign("top")}>顶对齐</button>
                <button onClick={() => onAlign("middle")}>垂直居中</button>
                <button onClick={() => onAlign("bottom")}>底对齐</button>
              </div>
              <div className="layer-row">
                <button onClick={() => onLayerEdge("back")}>置于底层</button>
                <button onClick={() => onLayer(-1)}>下移一层</button>
                <button onClick={() => onLayer(1)}>上移一层</button>
                <button onClick={() => onLayerEdge("front")}>置于顶层</button>
              </div>
            </section>
            <section className="inspector-section">
              <h4>出现动画</h4>
              <label className="field"><span>类型</span>
                <select value={animation?.kind ?? "none"} onChange={(event) => {
                  const kind = event.target.value;
                  onPatchElement(selected.id, { animation: kind === "none" ? undefined : { kind: kind as AnimKind, delay: animation?.delay ?? 0, duration: animation?.duration ?? 350, order: animation?.order ?? 0 } }, true);
                }}>
                  <option value="none">无</option><option value="fade">淡入</option><option value="fly">飞入</option><option value="zoom">缩放</option>
                </select>
              </label>
              {animation && (
                <>
                  <div className="field-row">
                    <NumberField label="延迟 ms" value={animation.delay} min={0} step={50} onChange={(value) => onPatchElement(selected.id, { animation: { ...animation, delay: value } }, true)} />
                    <NumberField label="时长 ms" value={animation.duration} min={100} step={50} onChange={(value) => onPatchElement(selected.id, { animation: { ...animation, duration: value } }, true)} />
                  </div>
                  <div className="layer-row">
                    <button onClick={() => moveAnimation("first")}>排到最前</button>
                    <button onClick={() => moveAnimation("last")}>排到最后</button>
                    <span className="animation-rank">{animRank} / {animated.length}</span>
                  </div>
                  <p className="hint">出现顺序在这里调整，放映时按这个顺序逐个触发。</p>
                </>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
