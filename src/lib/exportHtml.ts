import type { Deck, Theme } from "./model";
import { themeOf } from "./model";
import { htmlEscape, slideDataUrl } from "./render";

const cssBase = (theme: Theme) => `
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#111;color:#fff;font-family:${theme.font},sans-serif}
.stage{position:relative;width:100vw;height:100vh;display:flex;align-items:center;justify-content:center;overflow:hidden}
.slide{position:absolute;inset:0;display:none;align-items:center;justify-content:center}
.slide.active{display:flex}
.slide img{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;box-shadow:0 24px 80px rgba(0,0,0,.45)}
.transition-fade{animation:fade .35s ease both}
.transition-push{animation:push .38s cubic-bezier(.22,.8,.28,1) both}
.transition-wipe{animation:wipe .4s ease both}
.transition-reveal{animation:reveal .4s ease both}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes push{from{transform:translateX(8%);opacity:.3}to{transform:translateX(0);opacity:1}}
@keyframes wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes reveal{from{clip-path:inset(100% 0 0 0)}to{clip-path:inset(0 0 0 0)}}
.hud{position:fixed;left:18px;bottom:16px;display:flex;gap:8px;align-items:center;padding:7px 10px;border-radius:999px;background:rgba(0,0,0,.5);font-size:12px;color:#ddd;opacity:0;transition:.2s}
.hud.show{opacity:1}
button{border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#fff;border-radius:8px;padding:6px 10px;font:inherit;cursor:pointer}
.notes{position:fixed;right:18px;bottom:16px;width:300px;max-height:45vh;overflow:auto;padding:14px;border-radius:12px;background:rgba(15,15,15,.88);border:1px solid rgba(255,255,255,.16);font-size:13px;line-height:1.6;white-space:pre-wrap;display:none}
.notes.show{display:block}
`;

const notesBlock = (notes: string) =>
  notes.trim() ? `<div class="notes">${htmlEscape(notes)}</div>` : "";

export function buildPdfHtml(deck: Deck, includeNotes: boolean): string {
  const theme = themeOf(deck);
  const imageW = 13.333;
  const imageH = imageW * (deck.height / deck.width);
  const pageH = imageH + (includeNotes ? 1.7 : 0);
  const images = deck.slides.map((slide, index) => {
    const image = slideDataUrl(deck, index, 1.5);
    if (!includeNotes) return `<section class="page"><img src="${image}"/></section>`;
    return `<section class="page"><img src="${image}"/><div class="note"><b>第 ${index + 1} 页备注</b><br/>${htmlEscape(slide.notes || "（无备注）").replace(/\n/g, "<br/>")}</div></section>`;
  }).join("\n");
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${htmlEscape(deck.title)}</title><style>
@page{size:${imageW}in ${pageH}in;margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}
.page{width:${imageW}in;height:${pageH}in;page-break-after:always;position:relative;overflow:hidden}
.page:last-child{page-break-after:auto}
.page img{display:block;width:${imageW}in;height:${imageH}in}
.note{height:1.7in;padding:.18in .3in;font-family:${theme.font},sans-serif;font-size:10.5pt;line-height:1.5;color:#555;border-top:1px solid #ddd}
</style></head><body>${images}</body></html>`;
}

/** 讲义：把多页幻灯片排到一张纸上，供打印分发。 */
export function buildHandoutHtml(deck: Deck, perSheet: 2 | 4 | 6): string {
  const theme = themeOf(deck);
  const cols = 2;
  const rows = perSheet / cols;
  const images = deck.slides.map((slide, index) => {
    const image = slideDataUrl(deck, index, 1.5);
    return `<div class="cell"><img src="${image}" alt="第 ${index + 1} 页"/><span class="num">${index + 1}</span></div>`;
  });
  const pages: string[] = [];
  for (let start = 0; start < images.length; start += perSheet) {
    const cells = images.slice(start, start + perSheet).join("\n");
    const blanks = Array.from({ length: Math.max(0, perSheet - (images.length - start)) }, () => `<div class="cell blank"></div>`).join("");
    pages.push(`<section class="sheet"><div class="grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">${cells}${blanks}</div><footer>${htmlEscape(deck.title)} · 第 ${start / perSheet + 1} 张</footer></section>`);
  }
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${htmlEscape(deck.title)} · 讲义</title><style>
@page{size:A4 landscape;margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;font-family:${theme.font},sans-serif}
.sheet{width:297mm;height:210mm;padding:7mm 8mm 11mm;page-break-after:always;position:relative;display:flex;flex-direction:column}
.sheet:last-child{page-break-after:auto}
.grid{flex:1;display:grid;gap:.16in;min-height:0}
.cell{position:relative;display:flex;align-items:center;justify-content:center;background:#fff;border:1px solid #ddd;overflow:hidden}
.cell img{max-width:100%;max-height:100%;object-fit:contain}
.cell.blank{border-style:dashed;border-color:#eee}
.num{position:absolute;right:5px;bottom:3px;font-size:9pt;color:#888}
footer{margin-top:.12in;font-size:9pt;color:#777;text-align:center}
</style></head><body>${pages.join("\n")}</body></html>`;
}

export function buildPlaybackHtml(deck: Deck): string {
  const theme = themeOf(deck);
  const slides = deck.slides.map((slide, index) => {
    const image = slideDataUrl(deck, index, 1);
    return `<section class="slide${index === 0 ? " active" : ""}" data-transition="${slide.transition}" data-notes="${htmlEscape(slide.notes)}"><img src="${image}" alt="第 ${index + 1} 页"/></section>`;
  }).join("\n");
  const notes = deck.slides.map((slide) => htmlEscape(slide.notes)).join("\u0001");
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${htmlEscape(deck.title)} · Lanterna 放映</title><style>${cssBase(theme)}</style></head><body>
<div class="stage" id="stage">${slides}</div>
<div class="hud show" id="hud"><span id="counter">1 / ${deck.slides.length}</span><span>← → 翻页 · F 全屏 · N 备注</span><button id="full">全屏</button></div>
<div class="notes" id="notes"></div>
<script>
const notes=${JSON.stringify(notes)}.split("\\u0001");
const items=[...document.querySelectorAll(".slide")];let index=0;let notesOn=false;
const counter=document.getElementById("counter"),noteBox=document.getElementById("notes");
function show(next){if(next<0||next>=items.length)return;const current=items[index];current.classList.remove("active");
index=next;const slide=items[index];slide.classList.add("active");const transition=slide.dataset.transition||"fade";
slide.classList.remove("transition-fade","transition-push","transition-wipe","transition-reveal");
slide.style.animation="none";void slide.offsetWidth;
if(transition!=="none")slide.classList.add("transition-"+transition);
counter.textContent=(index+1)+" / "+items.length;noteBox.textContent=notes[index]||"（本页无备注）";}
document.addEventListener("keydown",(event)=>{if(event.key==="ArrowRight"||event.key==="ArrowDown"||event.key==="PageDown"){event.preventDefault();show(index+1)}if(event.key==="ArrowLeft"||event.key==="ArrowUp"||event.key==="PageUp"){event.preventDefault();show(index-1)}if(event.key==="Home")show(0);if(event.key==="End")show(items.length-1);if(event.key==="n"||event.key==="N"){notesOn=!notesOn;noteBox.classList.toggle("show",notesOn)}if(event.key==="f"||event.key==="F"){document.documentElement.requestFullscreen?.()}});
document.getElementById("stage").addEventListener("click",()=>show(index+1));
document.getElementById("full").addEventListener("click",(event)=>{event.stopPropagation();document.documentElement.requestFullscreen?.()});
</script></body></html>`;
}

export { notesBlock };
