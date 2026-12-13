import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import type { Deck, Slide, SlideElement, ShapeKind, TextParagraph, TextRun, TransitionDirection, TransitionKind } from "./model";
import { freshDeck, layoutSlide, themeOf, uid } from "./model";
import { resolveColor } from "./render";

const PT = 1;

const DIR_TO_OOXML: Record<TransitionDirection, string> = { up: "u", down: "d", left: "l", right: "r" };
const DIR_FROM_OOXML: Record<string, TransitionDirection> = { u: "up", d: "down", l: "left", r: "right" };

const transitionXmlFor = (slide: Slide): string => {
  const adv = slide.durationSec && slide.durationSec > 0 ? ` advTm="${Math.round(slide.durationSec * 1000)}"` : "";
  if (slide.transition === "none" || !slide.transition) return adv ? `<p:transition${adv}/>` : "";
  const dir = DIR_TO_OOXML[slide.transitionDir ?? "right"] ?? "r";
  if (slide.transition === "fade") return `<p:transition spd="med"${adv}><p:fade/></p:transition>`;
  if (slide.transition === "push") return `<p:transition spd="med"${adv}><p:push dir="${dir}"/></p:transition>`;
  if (slide.transition === "wipe") return `<p:transition spd="med"${adv}><p:wipe dir="${dir}"/></p:transition>`;
  return "";
};

/** 自动播放的视频在 p:timing 里是 cMediaNode + cond delay="0"，或主序列里的 playFrom 动作；点击播放是 delay="indefinite"。 */
const autoplaySpidsOf = (xml: string): Set<string> => {
  const ids = new Set<string>();
  for (const match of xml.matchAll(/<p:cMediaNode[\s\S]*?<\/p:cMediaNode>/g)) {
    const auto = /<p:cond[^>]*delay="\d+"/.test(match[0]);
    const spid = match[0].match(/<p:spTgt[^>]*spid="(\d+)"/)?.[1];
    if (auto && spid) ids.add(spid);
  }
  for (const match of xml.matchAll(/<p:cmd[^>]*cmd="playFrom[\s\S]*?<\/p:cmd>/g)) {
    const spid = match[0].match(/<p:spTgt[^>]*spid="(\d+)"/)?.[1];
    if (spid) ids.add(spid);
  }
  return ids;
};

const parseTransition = (xml: string): { kind: TransitionKind; dir?: TransitionDirection; advanceSec?: number } => {  const match = xml.match(/<p:transition[^>]*>/);
  if (!match) return { kind: "none" };
  const advMatch = match[0].match(/advTm="(\d+)"/);
  const advanceSec = advMatch ? Math.round(Number(advMatch[1]) / 1000) : undefined;
  const bodyMatch = xml.match(/<p:transition[^>]*>([\s\S]*?)<\/p:transition>/);
  if (!bodyMatch) return { kind: "none", advanceSec };
  const body = bodyMatch[1];
  if (/<p:fade\s*\//.test(body)) return { kind: "fade", advanceSec };
  const push = body.match(/<p:push\s+dir="([^"]+)"/);
  if (push) return { kind: "push", dir: DIR_FROM_OOXML[push[1]] ?? "right", advanceSec };
  const wipe = body.match(/<p:wipe\s+dir="([^"]+)"/);
  if (wipe) return { kind: "wipe", dir: DIR_FROM_OOXML[wipe[1]] ?? "right", advanceSec };
  return { kind: "none", advanceSec };
};

const color = (value: string | undefined, deck: Deck, fallback = "000000") => {
  const resolved = resolveColor(value, themeOf(deck));
  if (resolved === "transparent" || resolved === "none") return fallback;
  return resolved.replace("#", "").slice(0, 6).toUpperCase();
};

const shapeName = (shape: SlideElement["shape"]): string => {
  if (shape === "roundRect") return "roundRect";
  if (shape === "ellipse") return "ellipse";
  if (shape === "triangle") return "triangle";
  if (shape === "line") return "line";
  if (shape === "arrow") return "rightArrow";
  if (shape === "star") return "star5";
  if (shape === "pentagon") return "pentagon";
  if (shape === "hexagon") return "hexagon";
  if (shape === "chevron") return "chevron";
  if (shape === "cylinder") return "can";
  if (shape === "diamond") return "diamond";
  return "rect";
};

const textDecor = (element: SlideElement) => ({
  italic: element.italic === true,
  ...(element.underline ? { underline: { style: "sng" as const } } : {}),
  ...(element.strike ? { strike: "sngStrike" as const } : {}),
});

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error("图片解码失败"));
  img.src = src;
});

async function prepareImageData(element: SlideElement): Promise<string> {
  const src = element.src;
  const rounding = Math.max(0, Math.min(50, element.rounding ?? 0));
  if (!src || (!element.crop && rounding <= 0)) return src ?? "";
  const img = await loadImage(src);
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  let sx = 0;
  let sy = 0;
  let sw = nw;
  let sh = nh;
  if (element.crop) {
    sx = Math.max(0, Math.round(element.crop.x * nw));
    sy = Math.max(0, Math.round(element.crop.y * nh));
    sw = Math.max(1, Math.round(element.crop.w * nw));
    sh = Math.max(1, Math.round(element.crop.h * nh));
  } else if (element.fit === "cover" && element.w > 0 && element.h > 0) {
    const sourceRatio = nw / nh;
    const targetRatio = element.w / element.h;
    if (sourceRatio > targetRatio) {
      sw = nh * targetRatio;
      sx = (nw - sw) / 2;
    } else {
      sh = nw / targetRatio;
      sy = (nh - sh) / 2;
    }
    sx = Math.round(sx);
    sy = Math.round(sy);
    sw = Math.round(sw);
    sh = Math.round(sh);
  }
  const outW = Math.max(1, Math.min(2400, Math.round(element.w * 2)));
  const outH = Math.max(1, Math.min(2400, Math.round(element.h * 2)));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return src;
  if (rounding > 0) {
    const radius = (Math.min(outW, outH) * rounding) / 100;
    ctx.beginPath();
    ctx.moveTo(radius, 0);
    ctx.lineTo(outW - radius, 0);
    ctx.quadraticCurveTo(outW, 0, outW, radius);
    ctx.lineTo(outW, outH - radius);
    ctx.quadraticCurveTo(outW, outH, outW - radius, outH);
    ctx.lineTo(radius, outH);
    ctx.quadraticCurveTo(0, outH, 0, outH - radius);
    ctx.lineTo(0, radius);
    ctx.quadraticCurveTo(0, 0, radius, 0);
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  return canvas.toDataURL("image/png");
}

const imageShadow = (element: SlideElement) => {
  if (element.shadow === "soft") return { type: "outer" as const, color: "2A1E14", blur: 12, offset: 4, angle: 45, opacity: 0.28 };
  if (element.shadow === "strong") return { type: "outer" as const, color: "2A1E14", blur: 20, offset: 7, angle: 45, opacity: 0.42 };
  return undefined;
};

const imageSizing = (element: SlideElement, box: { w: number; h: number }) => {  if (element.crop || (element.rounding ?? 0) > 0) return {};
  if (element.fit !== "cover" || !element.naturalW || !element.naturalH) return {};
  const sourceRatio = element.naturalW / element.naturalH;
  const targetRatio = box.w / box.h;
  if (Math.abs(sourceRatio - targetRatio) < 0.005) return {};
  if (sourceRatio > targetRatio) {
    const width = box.w * targetRatio / sourceRatio;
    return { sizing: { type: "crop" as const, x: (box.w - width) / 2, y: 0, w: width, h: box.h } };
  }
  const height = box.h * sourceRatio / targetRatio;
  return { sizing: { type: "crop" as const, x: 0, y: (box.h - height) / 2, w: box.w, h: height } };
};

export async function deckToPptx(deck: Deck): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  const ratio = deck.height / deck.width;
  const theme = themeOf(deck);
  const richText = (element: SlideElement): PptxGenJS.TextProps[] | undefined => {
    if (!element.paragraphs?.length) return undefined;
    const runs: PptxGenJS.TextProps[] = [];
    for (const paragraph of element.paragraphs) {
      const visible = paragraph.runs.filter((run) => run.text);
      visible.forEach((run, index) => {
        runs.push({
          text: `${index === 0 && paragraph.bullet ? `${paragraph.bullet} ` : ""}${run.text}`,
          options: {
            color: color(run.color ?? element.color ?? "text", deck),
            bold: run.bold ?? (element.fontWeight ?? 400) >= 600,
            italic: run.italic ?? element.italic,
            underline: (run.underline ?? element.underline) ? { style: "sng" as const } : undefined,
            fontSize: (run.fontSize ?? element.fontSize ?? 28) * PT,
            fontFace: run.fontFace ?? element.fontFace ?? theme.font,
            align: paragraph.align ?? element.align ?? "left",
            lineSpacingMultiple: paragraph.lineHeight ?? element.lineHeight ?? 1.18,
            paraSpaceBefore: paragraph.spaceBefore ? paragraph.spaceBefore * PT : undefined,
            paraSpaceAfter: paragraph.spaceAfter ? paragraph.spaceAfter * PT : undefined,
            highlight: run.highlight ? color(run.highlight, deck) : undefined,
            outline: element.textStroke ? { color: color(element.textStroke, deck, "4472C4"), size: Math.max(0.5, (element.textStrokeWidth ?? 1) * PT) } : undefined,
            shadow: element.shadow ? { type: "outer", color: "000000", opacity: 0.35, blur: 4, offset: 2, angle: 90 } : undefined,
            breakLine: index === visible.length - 1,
          },
        });
      });
    }
    return runs.length ? runs : undefined;
  };
  const px = 13.333 / deck.width;
  const pageH = 13.333 * ratio;
  pptx.defineLayout({ name: "LANTERNA", width: 13.333, height: pageH });
  pptx.layout = "LANTERNA";
  pptx.author = "小方工作室 Lanterna";
  pptx.company = "小方工作室";
  pptx.subject = deck.title;
  pptx.title = deck.title;

  for (const [slideIndex, slide] of deck.slides.entries()) {
    const target = pptx.addSlide();
    target.background = { color: color(slide.background ?? theme.bg, deck, "FFFFFF") };
    for (const element of slide.elements) {
      const box = { x: element.x * px, y: element.y * px, w: element.w * px, h: element.h * px };
      const rotate = element.rotation ? { rotate: element.rotation } : {};
      if (element.type === "shape") {
        const shape = shapeName(element.shape);
        const noFill = !element.fill || element.fill === "transparent" || element.fill === "none";
        const noLine = !element.stroke || element.stroke === "transparent" || element.stroke === "none" || (element.strokeWidth ?? 0) <= 0;
        target.addShape(shape as never, {
          ...box,
          ...rotate,
          fill: noFill ? { color: "FFFFFF", transparency: 100 } : { color: color(element.fill!, deck, "FFFFFF"), transparency: 0 },
          line: noLine ? { color: "FFFFFF", transparency: 100, width: 0 } : { color: color(element.stroke!, deck, "CCCCCC"), width: Math.max(0.5, (element.strokeWidth ?? 0) * PT) },
        });
        if (element.text) {
          const narrowVertical = element.text.length >= 4 && !element.text.includes("\n")
            && element.w < (element.fontSize ?? 24) * 2.5 && element.h > (element.fontSize ?? 24) * 3.5;
          target.addText(narrowVertical ? Array.from(element.text).join("\n") : richText(element) ?? element.text, {
            ...box, ...rotate, margin: 0, fontSize: (element.fontSize ?? 24) * PT, color: color(element.color ?? "text", deck),
            bold: (element.fontWeight ?? 400) >= 600, fontFace: element.fontFace ?? theme.font, valign: narrowVertical ? "top" : element.valign ?? "middle", align: element.align ?? "left",
            ...textDecor(element), fit: "none", lineSpacingMultiple: narrowVertical ? 1 : element.lineHeight ?? 1.18,
            outline: element.textStroke ? { color: color(element.textStroke, deck, "4472C4"), size: Math.max(0.5, (element.textStrokeWidth ?? 1) * PT) } : undefined,
            shadow: element.shadow ? { type: "outer", color: "000000", opacity: 0.35, blur: 4, offset: 2, angle: 90 } : undefined,
          });
        }
      } else if (element.type === "text") {
        target.addText(richText(element) ?? element.text ?? "", {
          ...box, ...rotate, margin: 0, fontSize: (element.fontSize ?? 28) * PT,
          color: color(element.color ?? "text", deck), bold: (element.fontWeight ?? 400) >= 600,
          fontFace: element.fontFace ?? theme.font, align: element.align ?? "left", valign: element.valign ?? "top",
          ...textDecor(element), lineSpacingMultiple: element.lineHeight ?? 1.18, fit: "none", breakLine: false,
          outline: element.textStroke ? { color: color(element.textStroke, deck, "4472C4"), size: Math.max(0.5, (element.textStrokeWidth ?? 1) * PT) } : undefined,
          shadow: element.shadow ? { type: "outer", color: "000000", opacity: 0.35, blur: 4, offset: 2, angle: 90 } : undefined,
        });
      } else if (element.type === "image" && element.src) {
        if (element.video) {
          const extn = element.video.startsWith("data:video/webm") ? "webm"
            : element.video.startsWith("data:video/quicktime") ? "mov" : "mp4";
          target.addMedia({
            type: "video", data: element.video, cover: element.src, extn, ...box, ...rotate,
          });
        } else if (element.audio) {
          const extn = element.audio.startsWith("data:audio/mpeg") ? "mp3"
            : element.audio.startsWith("data:audio/wav") ? "wav"
              : element.audio.startsWith("data:audio/ogg") ? "ogg" : "m4a";
          target.addMedia({
            type: "audio", data: element.audio, cover: element.src, extn, ...box, ...rotate,
          });
        } else {
        const data = await prepareImageData(element);
        target.addImage({
          data, ...box, ...rotate, flipH: !!element.flipH, flipV: !!element.flipV, shadow: imageShadow(element), transparency: Math.max(0, Math.min(95, 100 - (element.opacity ?? 100))), ...imageSizing(element, box),
        });
        const borderWidth = Math.max(0, Math.min(16, element.borderWidth ?? 0));
        if (borderWidth > 0) {
          const rounding = Math.max(0, Math.min(50, element.rounding ?? 0));
          target.addShape((rounding > 0 ? "roundRect" : "rect") as never, {
            ...box, ...rotate,
            fill: { color: "FFFFFF", transparency: 100 },
            line: { color: "2A1E14", width: borderWidth * PT },
            ...(rounding > 0 ? { rectRadius: (Math.min(box.w, box.h) * rounding) / 100 } : {}),
          });
        }
        }
      } else if (element.type === "chart") {
        const spec = element.chart;
        if (spec && spec.categories.length) {
          const kind = spec.kind;
          const isPie = kind === "pie" || kind === "doughnut";
          const series = isPie ? spec.series.slice(0, 1) : spec.series;
          const data = series.map((item) => ({ name: item.name, labels: spec.categories, values: item.values }));
          const chartType = kind === "column" ? "bar" : kind;
          target.addChart(chartType as never, data, {
            ...box, ...rotate,
            ...(kind === "column" || kind === "bar" ? { barDir: kind === "column" ? "col" : "bar", barGrouping: "clustered" } : {}),
            showLegend: spec.showLegend,
            showTitle: !!element.text,
            title: element.text ?? "",
            titleColor: color("text", deck, "2A1E14"),
            titleFontSize: 14,
            showValue: spec.showValues,
            dataLabelColor: color("text", deck, "2A1E14"),
            dataLabelFontSize: 9,
            catAxisLabelColor: color("muted", deck, "888888"),
            valAxisLabelColor: color("muted", deck, "888888"),
            catAxisLabelFontSize: 10,
            valAxisLabelFontSize: 10,
            chartColors: ["E8590C", "3B5BDB", "0E9F6E", "B02A37", "7048E8", "0B7285", "D9480F", "1098AD"],
            chartArea: { fill: { color: color("panel", deck, "FFFFFF") }, border: { type: "none" }, roundedCorners: true },
          });
        }
      } else if (element.type === "table") {
        const rows = element.rows ?? [["表头 1", "表头 2"], ["内容", "内容"]];
        const cols = Math.max(1, ...rows.map((row) => row.length));
        const ratios = element.colWidths && element.colWidths.length === cols ? element.colWidths : Array.from({ length: cols }, () => 1);
        const totalRatio = ratios.reduce((sum, value) => sum + Math.max(0.01, value), 0);
        const merges = (element.merges ?? []).filter((merge) => merge.rows * merge.cols > 1);
        const covered = new Set<string>();
        merges.forEach((merge) => {
          for (let row = merge.row; row < merge.row + merge.rows; row += 1) {
            for (let col = merge.col; col < merge.col + merge.cols; col += 1) {
              if (row !== merge.row || col !== merge.col) covered.add(`${row}:${col}`);
            }
          }
        });
        const tableRows: PptxGenJS.TableRow[] = rows.map((row, rowIndex) => {
          const cells: PptxGenJS.TableCell[] = [];
          for (let col = 0; col < cols; col += 1) {
            if (covered.has(`${rowIndex}:${col}`)) continue;
            const merge = merges.find((item) => item.row === rowIndex && item.col === col);
            const spanRows = merge ? Math.min(merge.rows, rows.length - rowIndex) : 1;
            const spanCols = merge ? Math.min(merge.cols, cols - col) : 1;
            const cellFill = element.cellFills?.[rowIndex]?.[col];
            cells.push({
              text: row[col] ?? "",
              options: {
                fill: cellFill
                  ? { color: cellFill.replace(/^#/, ""), transparency: 0 }
                  : element.fill === "transparent"
                    ? { color: "FFFFFF", transparency: 100 }
                    : { color: rowIndex === 0 ? color(element.fill ?? "soft", deck, "F5F1EC") : color("panel", deck, "FFFFFF") },
                color: element.cellColors?.[rowIndex]?.[col] ?? color(element.color ?? "text", deck, "2A1E14"),
                align: "center",
                bold: (element.fontWeight ?? 500) >= 600,
                ...(spanRows > 1 ? { rowspan: spanRows } : {}),
                ...(spanCols > 1 ? { colspan: spanCols } : {}),
              },
            });
          }
          return cells;
        });
        target.addTable(tableRows, {
          ...box, fontFace: element.fontFace ?? theme.font, fontSize: element.fontSize ? element.fontSize * PT : 12,
          colW: ratios.map((value) => (box.w * Math.max(0.01, value)) / totalRatio),
          ...(element.rowHeights && element.rowHeights.length === rows.length
            ? {
                rowH: (() => {
                  const sum = element.rowHeights.reduce((total, value) => total + Math.max(1, value), 0);
                  return element.rowHeights.map((value) => (box.h * Math.max(1, value)) / sum);
                })(),
              }
            : {}),
          border: element.tableBorder
            ? { type: "solid", color: element.tableBorder.color.replace(/^#/, ""), pt: element.tableBorder.width }
            : { type: "solid", color: "66605A", pt: 0.75 },
        });
      }
    }
    if (deck.showSlideNumber) {
      target.addText(`${slideIndex + 1} / ${deck.slides.length}`, {
        x: 13.333 - 1.45, y: pageH - 0.48, w: 1.0, h: 0.28, margin: 0, fontSize: 10,
        color: color("muted", deck, "888888"), fontFace: theme.font, align: "right", valign: "middle",
      });
    }
    if (deck.footer) {
      target.addText(deck.footer, {
        x: 0.38, y: pageH - 0.48, w: 10.0, h: 0.28, margin: 0, fontSize: 10,
        color: color("muted", deck, "888888"), fontFace: theme.font, align: "left", valign: "middle",
        fit: "shrink",
      });
    }
    if (slide.notes?.trim()) {
      target.addNotes(slide.notes.trim());
    }
  }

  const output = await pptx.write({ outputType: "arraybuffer" });
  const bytes = new Uint8Array(output as ArrayBuffer);
  const zip = await JSZip.loadAsync(bytes);
  for (const [slideIndex, slide] of deck.slides.entries()) {
    const gradient = slide.backgroundGradient;
    if (!gradient || gradient.stops.length < 2) continue;
    const stopXml = [...gradient.stops]
      .sort((a, b) => a.pos - b.pos)
      .map((stop) => `<a:gs pos="${Math.max(0, Math.min(100000, Math.round(stop.pos * 100000)))}"><a:srgbClr val="${color(stop.color, deck, "FFFFFF")}"/></a:gs>`)
      .join("");
    const angle = Math.round(((((gradient.angle - 90) % 360) + 360) % 360) * 60000);
    const bgXml = `<p:bg><p:bgPr><a:gradFill rotWithShape="1"><a:gsLst>${stopXml}</a:gsLst><a:lin ang="${angle}" scaled="1"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>`;
    const path = `ppt/slides/slide${slideIndex + 1}.xml`;
    const xml = await zip.file(path)?.async("string");
    if (!xml) continue;
    const next = /<p:bg>[\s\S]*?<\/p:bg>/.test(xml)
      ? xml.replace(/<p:bg>[\s\S]*?<\/p:bg>/, bgXml)
      : xml.replace(/<p:spTree>/, `${bgXml}<p:spTree>`);
    zip.file(path, next);
  }
  for (const [slideIndex, slide] of deck.slides.entries()) {
    if (!slide.elements.some((element) => element.type === "table" && element.fill === "transparent")) continue;
    const path = `ppt/slides/slide${slideIndex + 1}.xml`;
    const xml = await zip.file(path)?.async("string");
    if (!xml) continue;
    const next = xml.replace(/<a:tcPr([^>]*)>([\s\S]*?)<\/a:tcPr>/g, (_match, attrs: string, inner: string) => {
      const body = inner.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/g, "");
      return `<a:tcPr${attrs}><a:noFill/>${body}</a:tcPr>`;
    });
    zip.file(path, next);
  }
  for (const slideIndex of deck.slides.keys()) {
    const path = `ppt/slides/slide${slideIndex + 1}.xml`;
    const xml = await zip.file(path)?.async("string");
    if (!xml || !xml.includes("<a:highlight>")) continue;
    const next = xml.replace(/<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/g, (block) =>
      block.includes("<a:highlight>") && !block.includes("<a:effectLst")
        ? block.replace("<a:highlight>", "<a:effectLst/><a:highlight>")
        : block,
    );
    zip.file(path, next);
  }
  // pptxgenjs 只写 <a:latin>，PowerPoint 会把中文丢给主题字体；补一条 <a:ea> 保持同一套字。
  // 另外：带数字/西文的 run 按 PowerPoint 的习惯把 latin 交回 Arial，否则小数点会被中文字体撑开。
  for (const slideIndex of deck.slides.keys()) {
    const path = `ppt/slides/slide${slideIndex + 1}.xml`;
    const xml = await zip.file(path)?.async("string");
    if (!xml || !xml.includes("<a:latin")) continue;
    const next = xml.replace(/(<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>)(<a:t>([\s\S]*?)<\/a:t>)/g, (_all, block: string, textTag: string, text: string) => {
      const original = block.match(/<a:latin typeface="([^"]*)"/)?.[1];
      let nextBlock = block;
      if (/[A-Za-z0-9]/.test(text)) {
        nextBlock = nextBlock.replace(/(<a:latin typeface=")[^"]*(")/, "$1Arial$2");
      }
      if (original) {
        if (!nextBlock.includes("<a:ea ")) {
          nextBlock = nextBlock.replace(/(<a:latin typeface="[^"]*")([^>]*)\/>/, `$1$2/><a:ea typeface="${original}"/>`);
        } else {
          nextBlock = nextBlock.replace(/(<a:ea typeface=")[^"]*(")/, `$1${original}$2`);
        }
      }
      return nextBlock + textTag;
    });
    zip.file(path, next);
  }
  // 先做媒体去重（pptxgenjs 会为同一张图写出多份），拿到 hash→路径 的映射，
  // sidecar 里就能直接引用已有媒体，既去掉重复副本，也不再内嵌一份 base64。
  const sha256 = async (bytes: Uint8Array) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource)))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  const mediaByHash = new Map<string, string>();
  try {
    const media = Object.keys(zip.files).filter((path) => path.startsWith("ppt/media/") && !zip.files[path].dir);
    const seen = new Map<string, string>();
    const aliases = new Map<string, string>();
    for (const path of media) {
      const bytes = await zip.file(path)?.async("uint8array");
      if (!bytes) continue;
      const hash = await sha256(bytes);
      const first = seen.get(hash);
      if (first) {
        aliases.set(path.split("/").pop()!, first.split("/").pop()!);
        zip.remove(path);
      } else {
        seen.set(hash, path);
        mediaByHash.set(hash, path);
      }
    }
    if (aliases.size) {
      for (const name of Object.keys(zip.files)) {
        if (!name.startsWith("ppt/slides/_rels/") || !name.endsWith(".rels")) continue;
        const xml = await zip.file(name)?.async("string");
        if (!xml) continue;
        let next = xml;
        for (const [duplicate, canonical] of aliases) next = next.split(duplicate).join(canonical);
        zip.file(name, next);
      }
    }
  } catch {
    // 去重失败不影响导出，只是文件略大。
  }
  const mediaIndex = new Map<string, string>();
  let mediaSeq = 0;
  const externalize = async (src: string | undefined): Promise<string | undefined> => {
    if (!src || !src.startsWith("data:")) return src;
    const cached = mediaIndex.get(src);
    if (cached) return cached;
    const match = src.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
    if (!match) return src;
    const mime = match[1] || "image/png";
    const isBase64 = Boolean(match[2]);
    const ext = mime.includes("jpeg") ? "jpeg" : mime.includes("gif") ? "gif" : mime.includes("svg") ? "svg" : mime.includes("mp4") ? "mp4" : mime.includes("webm") ? "webm" : mime.includes("audio") ? "mp3" : "png";
    const payload = isBase64 ? match[3] : btoa(unescape(encodeURIComponent(match[3])));
    const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
    const shared = mediaByHash.get(await sha256(bytes));
    let path = shared;
    if (!path) {
      path = `ppt/lanterna-media/lanterna-media-${++mediaSeq}.${ext}`;
      zip.file(path, payload, { base64: true });
    }
    const token = `media:${path}`;
    mediaIndex.set(src, token);
    return token;
  };
  const leanSlides: Deck["slides"] = [];
  for (const slide of deck.slides) {
    const elements: Deck["slides"][number]["elements"] = [];
    for (const element of slide.elements) {
      elements.push(element.src ? { ...element, src: await externalize(element.src) } : element);
    }
    leanSlides.push({ ...slide, elements });
  }
  const leanDeck = { ...deck, slides: leanSlides };
  const json = JSON.stringify(leanDeck);
  const encoded = btoa(unescape(encodeURIComponent(json)));
  zip.file("ppt/lanterna.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><lanterna version="1" encoding="base64">${encoded}</lanterna>`);
  const types = await zip.file("[Content_Types].xml")?.async("string");
  if (types && !types.includes("/ppt/lanterna.xml")) {
    zip.file("[Content_Types].xml", types.replace("</Types>", '<Override PartName="/ppt/lanterna.xml" ContentType="application/vnd.fangstudio.lanterna+json"/></Types>'));
  }
  const rels = await zip.file("ppt/_rels/presentation.xml.rels")?.async("string");
  if (rels && !rels.includes("lanterna.xml")) {
    zip.file("ppt/_rels/presentation.xml.rels", rels.replace("</Relationships>", '<Relationship Id="rIdLanterna" Type="http://schemas.fangstudio.com/lanterna/2026" Target="lanterna.xml"/></Relationships>'));
  }
  for (const [index, slide] of deck.slides.entries()) {
    const transition = transitionXmlFor(slide);
    if (!transition) continue;
    const name = `ppt/slides/slide${index + 1}.xml`;
    const xml = await zip.file(name)?.async("string");
    if (!xml) continue;
    const injected = xml.includes("<p:transition")
      ? xml
      : xml.includes("</p:clrMapOvr>")
        ? xml.replace("</p:clrMapOvr>", `</p:clrMapOvr>${transition}`)
        : xml.replace("</p:cSld>", `</p:cSld>${transition}`);
    zip.file(name, injected);
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

const decodeXmlText = (xml: string): string => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "application/xml");
  return Array.from(doc.getElementsByTagName("a:t")).map((node) => node.textContent ?? "").join("\n");
};

const orderSlides = async (zip: JSZip): Promise<string[]> => {  const relsText = await zip.file("ppt/_rels/presentation.xml.rels")?.async("string");
  const presentation = await zip.file("ppt/presentation.xml")?.async("string");
  if (!relsText || !presentation) return [];
  const rels = new Map<string, string>();
  for (const match of relsText.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    rels.set(match[1], match[2]);
  }
  const ordered: string[] = [];
  for (const match of presentation.matchAll(/<p:sldId[^>]*r:id="([^"]+)"/g)) {
    const target = rels.get(match[1]);
    if (target) ordered.push(target.startsWith("ppt/") ? target : `ppt/${target.replace(/^\.\//, "")}`);
  }
  return ordered;
};

const slideNotesOf = async (zip: JSZip, slideName: string): Promise<string> => {
  const base = slideName.split("/").pop() ?? "";
  const relsName = `ppt/slides/_rels/${base}.rels`;
  const relsText = await zip.file(relsName)?.async("string");
  if (!relsText) return "";
  const match = relsText.match(/<Relationship[^>]*Type="[^"]*\/notesSlide"[^>]*Target="([^"]+)"/);
  if (!match) return "";
  let target = match[1];
  if (target.startsWith("../")) target = `ppt/${target.slice(3)}`;
  else if (target.startsWith("ppt/")) target = target;
  else target = `ppt/notesSlides/${target.replace(/^\.\//, "")}`;
  const xml = await zip.file(target)?.async("string");
  if (!xml) return "";
  return decodeXmlText(xml).split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
};

type Xfrm = { x: number; y: number; w: number; h: number };
type GroupXfrm = { ox: number; oy: number; sx: number; sy: number; cx: number; cy: number };

const IDENTITY: GroupXfrm = { ox: 0, oy: 0, sx: 1, sy: 1, cx: 0, cy: 0 };

const kids = (node: Element | undefined | null, name: string): Element[] =>
  node ? Array.from(node.children).filter((child) => child.localName === name) : [];

const kid = (node: Element | undefined | null, name: string): Element | undefined => kids(node, name)[0];

const numAttr = (node: Element | undefined | null, name: string, fallback = 0): number => {
  const raw = node?.getAttribute(name);
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) ? value : fallback;
};

const parseXfrm = (node: Element | undefined | null): Xfrm | null => {
  const xfrm = kid(node, "xfrm");
  if (!xfrm) return null;
  const off = kid(xfrm, "off");
  const ext = kid(xfrm, "ext");
  if (!off || !ext) return null;
  return { x: numAttr(off, "x"), y: numAttr(off, "y"), w: numAttr(ext, "cx"), h: numAttr(ext, "cy") };
};

const applyGroup = (frame: Xfrm, group: GroupXfrm): Xfrm => ({
  x: group.ox + (frame.x - group.cx) * group.sx,
  y: group.oy + (frame.y - group.cy) * group.sy,
  w: frame.w * group.sx,
  h: frame.h * group.sy,
});

const schemePalette = (deck: Deck): Record<string, string> => {
  const theme = themeOf(deck);
  return {
    bg1: theme.bg, lt1: theme.panel, tx1: theme.text, dk1: theme.text,
    bg2: theme.soft, lt2: theme.soft, tx2: theme.muted, dk2: theme.muted,
    accent1: theme.accent, accent2: theme.decor, accent3: theme.accent,
    accent4: theme.muted, accent5: theme.decor, accent6: theme.soft,
    hlink: theme.accent, folHlink: theme.muted,
  };
};

const relsPathFor = (part: string): string => {
  const slash = part.lastIndexOf("/");
  const dir = slash >= 0 ? part.slice(0, slash + 1) : "";
  const base = part.slice(slash + 1);
  return `${dir}_rels/${base}.rels`;
};

const relTarget = async (zip: JSZip, part: string, typeSuffix: string): Promise<string | undefined> => {
  const text = await zip.file(relsPathFor(part))?.async("string");
  if (!text) return undefined;
  for (const match of text.matchAll(/<Relationship[^>]*Type="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    if (match[1].endsWith(typeSuffix)) {
      return match[2].startsWith("../") ? `ppt/${match[2].slice(3)}` : match[2].startsWith("/") ? match[2].slice(1) : match[2];
    }
  }
  return undefined;
};

const themeSchemeOf = async (zip: JSZip, slideName: string): Promise<Record<string, string> | undefined> => {
  const layout = await relTarget(zip, slideName, "/slideLayout");
  if (!layout) return undefined;
  const master = await relTarget(zip, layout, "/slideMaster");
  if (!master) return undefined;
  const themePath = await relTarget(zip, master, "/theme");
  if (!themePath) return undefined;
  const xml = await zip.file(themePath)?.async("string");
  if (!xml) return undefined;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const clr = descendants(doc.documentElement, "clrScheme")[0];
  if (!clr) return undefined;
  const map: Record<string, string> = {};
  for (const node of Array.from(clr.children)) {
    const key = node.localName;
    const srgb = kid(node, "srgbClr")?.getAttribute("val");
    const sys = kid(node, "sysClr")?.getAttribute("lastClr");
    const color = srgb ?? sys;
    if (color) map[key] = `#${color.slice(0, 6)}`;
  }
  const fontScheme = descendants(doc.documentElement, "fontScheme")[0];
  const major = kid(kid(fontScheme, "majorFont"), "latin")?.getAttribute("typeface");
  const minor = kid(kid(fontScheme, "minorFont"), "latin")?.getAttribute("typeface");
  if (major) map.fontMajor = major;
  if (minor) map.fontMinor = minor;
  return map;
};

const fillHex = (fill: Element | undefined, scheme: Record<string, string>): string | undefined => {
  if (!fill) return undefined;
  const srgb = kid(fill, "srgbClr");
  if (srgb) return `#${(srgb.getAttribute("val") ?? "").slice(0, 6)}`;
  const schemeClr = kid(fill, "schemeClr");
  if (schemeClr) {
    const key = schemeClr.getAttribute("val") ?? "";
    return scheme[key] ?? scheme.accent1;
  }
  const sysClr = kid(fill, "sysClr");
  if (sysClr) {
    const last = sysClr.getAttribute("lastClr");
    if (last) return `#${last}`;
  }
  const prstClr = kid(fill, "prstClr");
  if (prstClr) {
    const preset = prstClr.getAttribute("val") ?? "";
    if (preset === "black") return "#111111";
    if (preset === "white") return "#ffffff";
  }
  return undefined;
};

const solidOf = (parent: Element | undefined): Element | undefined => kid(parent, "solidFill");

const gradientOf = (parent: Element | undefined, scheme: Record<string, string>): { angle: number; stops: { pos: number; color: string }[] } | undefined => {
  const grad = kid(parent, "gradFill");
  if (!grad) return undefined;
  const gsLst = kid(grad, "gsLst");
  const stops = (gsLst ? kids(gsLst, "gs") : []).map((gs) => ({
    pos: Math.max(0, Math.min(1, numAttr(gs, "pos") / 100000)),
    color: fillHex(gs, scheme) ?? "#ffffff",
  })).filter((stop) => stop.color);
  if (stops.length < 2) return undefined;
  const angle = 90 + numAttr(kid(grad, "lin"), "ang") / 60000;
  return { angle: ((Math.round(angle) % 360) + 360) % 360, stops };
};

type ImportedText = {
  text: string;
  paragraphs?: TextParagraph[];
  fontSize?: number;
  fontWeight?: number;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  bullet?: boolean;
  color?: string;
  fontFace?: string;
  fontFaceLatin?: string;
  textStroke?: string;
  textStrokeWidth?: number;
  shadow?: "soft" | "strong";
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  lineHeight?: number;
  vertical?: boolean;
  insets?: { l: number; t: number; r: number; b: number };
};

const descendants = (node: Element, name: string): Element[] =>
  Array.from(node.getElementsByTagName("*")).filter((child) => child.localName === name);

const textOf = (node: Element): string => descendants(node, "t").map((child) => child.textContent ?? "").join("");

const readTextBody = (txBody: Element | undefined, scheme: Record<string, string>): ImportedText | null => {
  if (!txBody) return null;
  const ps = kids(txBody, "p");
  const text = ps.map((paragraph) => textOf(paragraph)).join("\n");
  if (!text.trim()) return null;
  const firstRun = ps.flatMap((paragraph) => kids(paragraph, "r")).find((run) => (kid(run, "t")?.textContent ?? "").trim());
  const rPr = firstRun ? kid(firstRun, "rPr") : undefined;
  const bodyPr = kid(txBody, "bodyPr");
  const pPr = kid(ps[0], "pPr");
  const sizeRaw = rPr ? numAttr(rPr, "sz", 0) : 0;
  const pAlign = pPr?.getAttribute("algn");
  const anchor = bodyPr?.getAttribute("anchor");
  const insetPx = (name: string, fallback: number) => {
    const raw = bodyPr?.getAttribute(name);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value / 9525 : fallback;
  };
  const insets = { l: insetPx("lIns", 9.6), t: insetPx("tIns", 4.8), r: insetPx("rIns", 9.6), b: insetPx("bIns", 4.8) };
  const mapFont = (face: string | undefined) => face?.startsWith("+mj") ? scheme.fontMajor : face?.startsWith("+mn") ? scheme.fontMinor : face;
  const fontFace = rPr ? mapFont(kid(rPr, "ea")?.getAttribute("typeface") ?? kid(rPr, "latin")?.getAttribute("typeface") ?? undefined) : undefined;
  const latinFace = rPr ? mapFont(kid(rPr, "latin")?.getAttribute("typeface") ?? undefined) : undefined;
  const textLine = rPr ? kid(rPr, "ln") : undefined;
  const textLineNoFill = Boolean(kid(textLine, "noFill"));
  const lineSpacing = kid(pPr, "lnSpc");
  const linePts = numAttr(kid(lineSpacing, "spcPts"), "val") / 100;
  const linePct = numAttr(kid(lineSpacing, "spcPct"), "val") / 100000;
  const lineHeight = sizeRaw > 0
    ? (linePts > 0 ? linePts / (sizeRaw / 100) : linePct > 0 ? linePct : undefined)
    : undefined;
  const rich: TextParagraph[] = ps.map((paragraph): TextParagraph => {
    const paraPr = kid(paragraph, "pPr");
    const paraAlign = paraPr?.getAttribute("algn");
    const paraSpc = kid(paraPr, "lnSpc");
    const paraPts = numAttr(kid(paraSpc, "spcPts"), "val") / 100;
    const paraPct = numAttr(kid(paraSpc, "spcPct"), "val") / 100000;
    const runs: TextRun[] = kids(paragraph, "r").flatMap((run) => {      const runText = kid(run, "t")?.textContent ?? "";
      if (!runText) return [];
      const runPr = kid(run, "rPr");
      const runFont = runPr ? mapFont(kid(runPr, "ea")?.getAttribute("typeface") ?? kid(runPr, "latin")?.getAttribute("typeface") ?? undefined) : undefined;
      const runLatin = runPr ? mapFont(kid(runPr, "latin")?.getAttribute("typeface") ?? undefined) : undefined;
      const runSize = numAttr(runPr, "sz", 0);
      return [{
        text: runText,
        color: fillHex(solidOf(runPr), scheme),
        bold: runPr?.getAttribute("b") === "1" || undefined,
        italic: runPr?.getAttribute("i") === "1" || undefined,
        underline: (runPr?.getAttribute("u") ?? "none") !== "none" || undefined,
        fontSize: runSize > 0 ? Math.round(runSize / 100) : undefined,
        fontFace: runFont,
        fontFaceLatin: runLatin && runLatin !== runFont ? runLatin : undefined,
        highlight: fillHex(kid(runPr, "highlight"), scheme),
      }];
    });
    return {
      runs,
      align: paraAlign === "ctr" ? "center" : paraAlign === "r" ? "right" : paraAlign === "l" ? "left" : undefined,
      bullet: kid(paraPr, "buNone") ? undefined : (kid(paraPr, "buChar")?.getAttribute("char") ?? (kid(paraPr, "buAutoNum") ? "•" : undefined)),
      lineHeight: paraPct > 0
        ? paraPct
        : paraPts > 0
          ? paraPts / Math.max(1, ...runs.map((run) => run.fontSize ?? (sizeRaw / 100)))
          : undefined,
      spaceBefore: numAttr(kid(kid(paraPr, "spcBef"), "spcPts"), "val") > 0
        ? (numAttr(kid(kid(paraPr, "spcBef"), "spcPts"), "val") / 100) 
        : numAttr(kid(kid(paraPr, "spcBef"), "spcPct"), "val") > 0
          ? (numAttr(kid(kid(paraPr, "spcBef"), "spcPct"), "val") / 100000) * Math.max(1, ...runs.map((run) => run.fontSize ?? sizeRaw / 100))
          : undefined,
      spaceAfter: numAttr(kid(kid(paraPr, "spcAft"), "spcPts"), "val") > 0
        ? (numAttr(kid(kid(paraPr, "spcAft"), "spcPts"), "val") / 100) 
        : numAttr(kid(kid(paraPr, "spcAft"), "spcPct"), "val") > 0
          ? (numAttr(kid(kid(paraPr, "spcAft"), "spcPct"), "val") / 100000) * Math.max(1, ...runs.map((run) => run.fontSize ?? sizeRaw / 100))
          : undefined,
    };
  }).filter((paragraph) => paragraph.runs.length > 0);
  return {
    text,
    paragraphs: rich.length ? rich : undefined,
    fontSize: sizeRaw > 0 ? Math.round(sizeRaw / 100) : undefined,
    fontWeight: rPr?.getAttribute("b") === "1" ? 700 : undefined,
    italic: rPr?.getAttribute("i") === "1" || undefined,
    underline: (rPr?.getAttribute("u") ?? "none") !== "none" || undefined,
    strike: (rPr?.getAttribute("strike") ?? "noStrike") !== "noStrike" || undefined,
    bullet: Boolean(kid(pPr, "buChar") || kid(pPr, "buAutoNum")) || undefined,
    color: fillHex(solidOf(rPr), scheme),
    fontFace,
    fontFaceLatin: latinFace && latinFace !== fontFace ? latinFace : undefined,
    textStroke: textLineNoFill ? undefined : fillHex(solidOf(textLine), scheme) ?? (textLine ? "#000000" : undefined),
    textStrokeWidth: textLineNoFill ? undefined : textLine ? Math.max(0, numAttr(textLine, "w") / 12700) || 1 : undefined,
    shadow: rPr && descendants(kid(rPr, "effectLst") ?? rPr, "outerShdw").length ? "soft" : undefined,
    align: pAlign === "ctr" ? "center" : pAlign === "r" ? "right" : pAlign === "l" ? "left" : undefined,
    valign: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : "top",
    lineHeight,
    vertical: ["eaVert", "vert", "mongolianVert"].includes(bodyPr?.getAttribute("vert") ?? "") || undefined,
    insets,
  };
};

const shapeKindOf = (prst: string | undefined): SlideElement["shape"] => {
  if (prst === "roundRect") return "roundRect";
  if (prst === "ellipse" || prst === "oval") return "ellipse";
  if (prst === "triangle" || prst === "isosTriangle") return "triangle";
  if (prst === "rightArrow" || prst === "leftArrow" || prst === "upArrow" || prst === "downArrow") return "arrow";
  if (prst === "line" || prst === "straightConnector1") return "line";
  if (prst === "star5" || prst === "star6" || prst === "star8") return "star";
  if (prst === "pentagon" || prst === "homePlate") return "pentagon";
  if (prst === "hexagon") return "hexagon";
  if (prst === "chevron") return "chevron";
  if (prst === "can" || prst === "flowChartMagneticDisk") return "cylinder";
  if (prst === "diamond" || prst === "flowChartDecision") return "diamond";
  return "rect";
};

const mimeOf = (path: string): string | undefined => {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "bmp") return "image/bmp";
  if (ext === "webp") return "image/webp";
  return undefined;
};

const videoMimeOf = (path: string): string | undefined => {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "mp4" || ext === "m4v") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  return undefined;
};

const audioMimeOf = (path: string): string | undefined => {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "wav") return "audio/wav";
  if (ext === "m4a" || ext === "aac") return "audio/mp4";
  if (ext === "ogg" || ext === "oga") return "audio/ogg";
  if (ext === "wma") return "audio/x-ms-wma";
  return undefined;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
};

type SlideContext = {
  zip: JSZip;
  rels: Map<string, string>;
  scheme: Record<string, string>;
  scale: number;
  slideW: number;
  slideH: number;
  warnings: string[];
  /** 原稿里 p:timing 标记为自动播放的图形 id（p:cMediaNode → spTgt spid） */
  autoplaySpids?: Set<string>;
  counters: { text: number; shape: number; image: number; table: number; chart: number; group: number; skipped: number };
};

const relsForSlide = async (zip: JSZip, slideName: string): Promise<Map<string, string>> => {
  const base = slideName.split("/").pop() ?? "";
  const relsText = await zip.file(`ppt/slides/_rels/${base}.rels`)?.async("string");
  const map = new Map<string, string>();
  if (!relsText) return map;
  for (const match of relsText.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    map.set(match[1], match[2]);
  }
  return map;
};

const resolveMediaPath = (target: string): string => {
  if (target.startsWith("../")) return `ppt/${target.slice(3)}`;
  if (target.startsWith("/")) return target.slice(1);
  if (target.startsWith("ppt/")) return target;
  return `ppt/slides/${target.replace(/^\.\//, "")}`;
};

const fallbackPlaceholder = (type: string | undefined, ctx: SlideContext, scale: number): Xfrm => {
  const w = ctx.slideW / scale;
  const h = ctx.slideH / scale;
  if (type === "title" || type === "ctrTitle") return { x: 0.06 * w, y: 0.09 * h, w: 0.88 * w, h: 0.18 * h };
  if (type === "subTitle") return { x: 0.06 * w, y: 0.34 * h, w: 0.88 * w, h: 0.2 * h };
  return { x: 0.06 * w, y: 0.24 * h, w: 0.88 * w, h: 0.55 * h };
};

const parseShape = (sp: Element, group: GroupXfrm, ctx: SlideContext): SlideElement | null => {
  const frame = parseXfrm(kid(sp, "spPr"));
  if (!frame) {
    const ph = kid(kid(kid(sp, "nvSpPr"), "nvPr"), "ph");
    const type = ph?.getAttribute("type") ?? "body";
    const fallback = fallbackPlaceholder(type, ctx, ctx.scale);
    return parseShapeWith(sp, fallback, ph, group, ctx);
  }
  return parseShapeWith(sp, frame, kid(kid(kid(sp, "nvSpPr"), "nvPr"), "ph"), group, ctx);
};

const parseShapeWith = (sp: Element, frame: Xfrm, ph: Element | undefined, group: GroupXfrm, ctx: SlideContext): SlideElement | null => {
  const spPr = kid(sp, "spPr");
  const txBody = kid(sp, "txBody");
  const cnv = kid(kid(sp, "nvSpPr"), "cNvSpPr");
  const text = readTextBody(txBody, ctx.scheme);
  const phType = ph?.getAttribute("type") ?? undefined;
  if (text && text.fontSize === undefined) {
    if (phType === "title" || phType === "ctrTitle") text.fontSize = 44;
    else if (phType === "subTitle") text.fontSize = 28;
    else text.fontSize = 24;
  }
  if (text && !text.color) {
    const fontRef = kid(kid(sp, "style"), "fontRef");
    text.color = fillHex(fontRef, ctx.scheme);
  }
  const isTextBox = cnv?.getAttribute("txBox") === "1" || Boolean(ph);
  const prst = kid(spPr, "prstGeom")?.getAttribute("prst") ?? undefined;
  const box = applyGroup(frame, group);
  let geometry = { x: box.x * ctx.scale, y: box.y * ctx.scale, w: Math.max(2, box.w * ctx.scale), h: Math.max(2, box.h * ctx.scale) };
  // 竖排文字（eaVert）：把文本框横过来再旋转 90°，画布与导出的 PPT 都能得到从上到下的竖排效果。
  let verticalRotate = false;
  if (text?.vertical) {
    const cx = geometry.x + geometry.w / 2;
    const cy = geometry.y + geometry.h / 2;
    geometry = { x: cx - geometry.h / 2, y: cy - geometry.w / 2, w: geometry.h, h: geometry.w };
    verticalRotate = true;
  }

  if (isTextBox || (!prst && text)) {
    if (!text) return null;
    return {
      id: uid("text"), type: "text", ...geometry,
      text: text.text, paragraphs: text.paragraphs, fontSize: text.fontSize, fontWeight: text.fontWeight,
      italic: text.italic, underline: text.underline, strike: text.strike, bullet: text.bullet,
      color: text.color ?? ctx.scheme.tx1, fontFace: text.fontFace, fontFaceLatin: text.fontFaceLatin,
      textStroke: text.textStroke, textStrokeWidth: text.textStrokeWidth, shadow: text.shadow,
      align: text.align, valign: text.valign, lineHeight: text.lineHeight, insets: text.insets,
      ...(verticalRotate ? { rotation: 90 } : {}),
    };
  }

  const fillRef = kid(kid(sp, "style"), "fillRef");
  const lineRef = kid(kid(sp, "style"), "lnRef");
  const fillNoFill = Boolean(kid(spPr, "noFill"));
  const fill = fillNoFill ? undefined : fillHex(solidOf(spPr), ctx.scheme) ?? fillHex(fillRef, ctx.scheme);
  const fillGradient = gradientOf(spPr, ctx.scheme);
  const line = kid(spPr, "ln");
  const lineNoFill = Boolean(kid(line, "noFill"));
  const stroke = lineNoFill ? undefined : fillHex(solidOf(line), ctx.scheme) ?? fillHex(lineRef, ctx.scheme);
  const strokeWidth = line ? Math.max(0, numAttr(line, "w") / 12700 / 0.75) : 0;
  return {
    id: uid("shape"), type: "shape", ...geometry,
    shape: shapeKindOf(prst),
    fill: fill ?? (fillGradient ? fillGradient.stops[0].color : "transparent"),
    fillGradient,
    stroke: stroke ?? "transparent",
    strokeWidth: strokeWidth || undefined,
    text: text?.text, paragraphs: text?.paragraphs, fontSize: text?.fontSize, fontWeight: text?.fontWeight,
    italic: text?.italic, underline: text?.underline, strike: text?.strike,
    color: text?.color ?? ctx.scheme.tx1, fontFace: text?.fontFace,
    textStroke: text?.textStroke, textStrokeWidth: text?.textStrokeWidth, shadow: text?.shadow,
    align: text?.align, valign: text?.valign, insets: text?.insets,
    ...(verticalRotate ? { rotation: 90 } : {}),
  };
};

const parsePicture = async (pic: Element, group: GroupXfrm, ctx: SlideContext): Promise<SlideElement | null> => {
  const frame = parseXfrm(kid(pic, "spPr"));
  if (!frame) return null;
  const blip = kid(kid(pic, "blipFill"), "blip");
  const embed = blip?.getAttribute("r:embed") ?? blip?.getAttribute("embed");
  if (!embed) return null;
  const target = ctx.rels.get(embed);
  if (!target) return null;
  const mediaPath = resolveMediaPath(target);
  const mime = mimeOf(mediaPath);
  if (!mime) {
    ctx.warnings.push(`跳过不支持的图片格式：${mediaPath.split("/").pop() ?? mediaPath}`);
    ctx.counters.skipped += 1;
    return null;
  }
  const file = ctx.zip.file(mediaPath);
  if (!file) return null;
  const bytes = await file.async("uint8array");
  const src = `data:${mime};base64,${bytesToBase64(bytes)}`;
  const videoRef = descendants(pic, "videoFile")[0];
  const videoLink = videoRef?.getAttribute("r:link") ?? videoRef?.getAttribute("link");
  const videoTarget = videoLink ? ctx.rels.get(videoLink) : undefined;
  const videoPath = videoTarget ? resolveMediaPath(videoTarget) : undefined;
  const videoType = videoPath ? videoMimeOf(videoPath) : undefined;
  const videoFile = videoPath && videoType ? ctx.zip.file(videoPath) : undefined;
  const video = videoFile && videoType
    ? `data:${videoType};base64,${bytesToBase64(await videoFile.async("uint8array"))}`
    : undefined;
  const shapeId = descendants(pic, "cNvPr")[0]?.getAttribute("id") ?? "";
  const autoplay = Boolean(video && shapeId && ctx.autoplaySpids?.has(shapeId));
  if (videoRef && !video) {
    ctx.warnings.push(`视频 ${videoPath?.split("/").pop() ?? ""} 格式暂不支持播放，已保留封面`);
  }
  const audioRef = descendants(pic, "audioFile")[0];
  const audioLink = audioRef?.getAttribute("r:link") ?? audioRef?.getAttribute("link");
  const audioTarget = audioLink ? ctx.rels.get(audioLink) : undefined;
  const audioPath = audioTarget ? resolveMediaPath(audioTarget) : undefined;
  const audioType = audioPath ? audioMimeOf(audioPath) : undefined;
  const audioFile = audioPath && audioType ? ctx.zip.file(audioPath) : undefined;
  const audio = audioFile && audioType
    ? `data:${audioType};base64,${bytesToBase64(await audioFile.async("uint8array"))}`
    : undefined;
  if (audioRef && !audio) {
    ctx.warnings.push(`音频 ${audioPath?.split("/").pop() ?? ""} 格式暂不支持播放，已保留图标`);
  }
  const xfrm = kid(kid(pic, "spPr"), "xfrm");
  const srcRect = kid(kid(pic, "blipFill"), "srcRect");
  const box = applyGroup(frame, group);
  const l = numAttr(srcRect, "l") / 100000;
  const t = numAttr(srcRect, "t") / 100000;
  const r = numAttr(srcRect, "r") / 100000;
  const b = numAttr(srcRect, "b") / 100000;
  return {
    id: uid("img"), type: "image",
    x: box.x * ctx.scale, y: box.y * ctx.scale, w: Math.max(2, box.w * ctx.scale), h: Math.max(2, box.h * ctx.scale),
    src, fit: "stretch", video, audio,
    autoplay: autoplay || undefined,
    flipH: xfrm?.getAttribute("flipH") === "1" || undefined,
    flipV: xfrm?.getAttribute("flipV") === "1" || undefined,
    crop: l + t + r + b > 0 ? { x: l, y: t, w: Math.max(0.01, 1 - l - r), h: Math.max(0.01, 1 - t - b) } : undefined,
  };
};

const parseTable = (frame: Element, group: GroupXfrm, ctx: SlideContext): SlideElement | null => {
  const tbl = kid(kid(kid(frame, "graphic"), "graphicData"), "tbl");
  const xfrm = parseXfrm(frame);
  if (!tbl || !xfrm) return null;
  const tblGrid = kid(tbl, "tblGrid");
  const grid = tblGrid ? kids(tblGrid, "gridCol").map((col) => numAttr(col, "w", 1)) : [];
  const cols = Math.max(1, grid.length);
  const trs = kids(tbl, "tr");
  const rawRowHeights = trs.map((tr) => numAttr(tr, "h", 0));
  const rowHeights = rawRowHeights.some((value) => value > 0) ? rawRowHeights : undefined;
  const rows: string[][] = [];
  const fills: (string | null)[][] = [];
  const colors: (string | null)[][] = [];
  const merges: NonNullable<SlideElement["merges"]> = [];
  trs.forEach((tr, rowIndex) => {
    const cells: string[] = [];
    const cellFills: (string | null)[] = [];
    const cellColors: (string | null)[] = [];
    let colIndex = 0;
    for (const tc of kids(tr, "tc")) {
      const span = Math.max(1, numAttr(tc, "gridSpan", 1));
      const rowSpan = Math.max(1, numAttr(tc, "rowSpan", 1));
      const text = textOf(tc);
      const hMerge = tc.getAttribute("hMerge") === "1";
      const vMerge = tc.getAttribute("vMerge") === "1";
      if (!hMerge && !vMerge) {
        cells[colIndex] = text;
        // 单元格底色：tcPr/solidFill，导出的 truth 里表格第一行和数值列都有底色
        const tcPr = kid(tc, "tcPr");
        const fillHexValue = tcPr && !kid(tcPr, "noFill") ? fillHex(solidOf(tcPr), ctx.scheme) : undefined;
        if (fillHexValue) cellFills[colIndex] = fillHexValue;
        const firstRun = descendants(tc, "r")[0];
        const runColor = firstRun ? fillHex(solidOf(kid(firstRun, "rPr")), ctx.scheme) : undefined;
        if (runColor) cellColors[colIndex] = runColor;
        if (span > 1 || rowSpan > 1) merges.push({ row: rowIndex, col: colIndex, rows: rowSpan, cols: span });
      }
      colIndex += span;
    }
    rows.push(Array.from({ length: cols }, (_, index) => cells[index] ?? ""));
    fills.push(Array.from({ length: cols }, (_, index) => cellFills[index] ?? null));
    colors.push(Array.from({ length: cols }, (_, index) => cellColors[index] ?? null));
  });
  if (!rows.length) return null;
  // 表格线：取第一个带线的 tcPr，原稿里基本是统一的黑色 0.5pt
  const firstTcPr = trs.length ? kid(kids(trs[0], "tc")[0], "tcPr") : undefined;
  const borderLine = firstTcPr ? kid(firstTcPr, "lnT") ?? kid(firstTcPr, "lnL") ?? kid(firstTcPr, "lnB") : undefined;
  const borderWidthEmu = borderLine ? numAttr(borderLine, "w", 0) : 0;
  const tableBorder =
    borderLine && borderWidthEmu > 0 && !kid(borderLine, "noFill")
      ? { color: fillHex(solidOf(borderLine), ctx.scheme) ?? "#000000", width: Math.max(0.25, borderWidthEmu / 12700) }
      : undefined;
  const box = applyGroup(xfrm, group);
  const firstSize = descendants(tbl, "rPr").map((run) => numAttr(run, "sz", 0)).find((size) => size > 0);
  const firstFont = descendants(tbl, "rPr").flatMap((run) => [kid(run, "ea"), kid(run, "latin")]).find(Boolean)?.getAttribute("typeface") ?? undefined;
  return {
    id: uid("table"), type: "table",
    x: box.x * ctx.scale, y: box.y * ctx.scale, w: Math.max(2, box.w * ctx.scale), h: Math.max(2, box.h * ctx.scale),
    fontSize: firstSize ? Math.round(firstSize / 100) : undefined,
    fontFace: firstFont, fontWeight: 700, align: "center", fill: "transparent",
    rows, rowHeights, cellFills: fills.some((row) => row.some(Boolean)) ? fills : undefined, tableBorder,
    cellColors: colors.some((row) => row.some(Boolean)) ? colors : undefined,
    colWidths: grid.length ? grid : undefined, merges: merges.length ? merges : undefined,
  };
};

const parseChart = async (frame: Element, group: GroupXfrm, ctx: SlideContext): Promise<SlideElement | null> => {
  const chartRef = kid(kid(kid(frame, "graphic"), "graphicData"), "chart");
  const relId = chartRef?.getAttribute("r:id") ?? chartRef?.getAttribute("id");
  const target = relId ? ctx.rels.get(relId) : undefined;
  const xfrm = parseXfrm(frame);
  if (!target || !xfrm) return null;
  const path = resolveMediaPath(target);
  const xml = await ctx.zip.file(path)?.async("string");
  if (!xml) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  const specs: { tag: string; kind: NonNullable<SlideElement["chart"]>["kind"] }[] = [
    { tag: "barChart", kind: "column" }, { tag: "lineChart", kind: "line" },
    { tag: "areaChart", kind: "area" }, { tag: "radarChart", kind: "radar" }, { tag: "pieChart", kind: "pie" }, { tag: "doughnutChart", kind: "doughnut" },
  ];
  const plot = specs.map((spec) => ({ ...spec, node: descendants(root, spec.tag)[0] })).find((spec) => spec.node);
  if (!plot?.node) return null;
  const kind = plot.tag === "barChart" && kid(plot.node, "barDir")?.getAttribute("val") === "bar" ? "bar" : plot.kind;
  const pointsOf = (series: Element, tag: string): string[] => {
    const container = kid(series, tag);
    const ref = kid(container, "strRef") ?? kid(container, "numRef") ?? kid(container, "multiLvlStrRef") ?? kid(container, "strLit") ?? kid(container, "numLit");
    const cache = kid(ref, "strCache") ?? kid(ref, "numCache") ?? kid(ref, "multiLvlStrCache") ?? kid(ref, "strLit") ?? kid(ref, "numLit");
    if (!cache) return [];
    return descendants(cache, "pt")
      .sort((a, b) => numAttr(a, "idx") - numAttr(b, "idx"))
      .map((point) => kid(point, "v")?.textContent?.trim() ?? "");
  };
  const categories = pointsOf(kids(plot.node, "ser")[0], "cat");
  const series = kids(plot.node, "ser").map((item, index) => {
    const nameCache = kid(kid(kid(item, "tx"), "strRef"), "strCache");
    const cachedName = nameCache ? kid(descendants(nameCache, "pt")[0], "v")?.textContent?.trim() : "";
    return {
      name: cachedName || textOf(kid(item, "tx") ?? item).trim() || `系列 ${index + 1}`,
      values: pointsOf(item, "val").map((value) => Number(value) || 0),
    };
  });
  if (!categories.length || !series.length) return null;
  const box = applyGroup(xfrm, group);
  const title = descendants(root, "title")[0];
  return {
    id: uid("chart"), type: "chart",
    x: box.x * ctx.scale, y: box.y * ctx.scale, w: Math.max(2, box.w * ctx.scale), h: Math.max(2, box.h * ctx.scale),
    text: title ? textOf(title).trim() || undefined : undefined,
    chart: {
      kind, categories, series,
      showLegend: Boolean(descendants(root, "legend")[0]),
      showValues: descendants(root, "dLbls").some((labels) => kid(labels, "showVal")?.getAttribute("val") === "1"),
    },
  };
};

/** 从 a:solidFill / a:ln 里取颜色：优先 srgbClr，其次主题色 schemeClr。 */
const schemeColor = (node: Element | null | undefined, scheme: Record<string, string>): string | undefined => {
  if (!node) return undefined;
  const srgb = descendants(node, "srgbClr")[0]?.getAttribute("val");
  if (srgb) return `#${srgb.replace(/^#/, "")}`;
  const key = descendants(node, "schemeClr")[0]?.getAttribute("val");
  if (key && scheme[key]) return scheme[key];
  return undefined;
};

const parseSmartArt = async (frame: Element, group: GroupXfrm, ctx: SlideContext): Promise<SlideElement[]> => {
  const relIds = kid(kid(kid(frame, "graphic"), "graphicData"), "relIds");
  const relId = relIds?.getAttribute("r:dm") ?? relIds?.getAttribute("dm");
  const target = relId ? ctx.rels.get(relId) : undefined;
  const xfrm = parseXfrm(frame);
  if (!target || !xfrm) return [];
  const dataPath = resolveMediaPath(target);
  const doc = new DOMParser().parseFromString(await ctx.zip.file(dataPath)?.async("string") ?? "", "application/xml");
  const texts = descendants(doc.documentElement, "t")
    .map((node) => node.textContent?.trim() ?? "")
    .filter((value, index, all) => Boolean(value) && all.indexOf(value) === index);
  const box = applyGroup(xfrm, group);
  const w = Math.max(2, box.w * ctx.scale);
  const h = Math.max(2, box.h * ctx.scale);

  // SmartArt 的排版结果在 diagrams/drawingN.xml 里：形状位置、填充、描边、文字都已经是最终坐标。
  // 优先按这份“已排版好的图”还原；读不到时才退化成一段纯文字。
  const drawingPath = dataPath.replace(/data(\d+)\.xml$/, "drawing$1.xml");
  const drawingXml = drawingPath === dataPath ? "" : await ctx.zip.file(drawingPath)?.async("string") ?? "";
  const shapes: SlideElement[] = [];
  if (drawingXml) {
    const drawing = new DOMParser().parseFromString(drawingXml, "application/xml");
    const sx = w / Math.max(1, xfrm.w);
    const sy = h / Math.max(1, xfrm.h);
    const picks = descendants(drawing.documentElement, "sp");
    for (const sp of picks) {
      const spPr = kid(sp, "spPr");
      const at = parseXfrm(spPr);
      if (!at) continue;
      const geometry = kid(spPr, "prstGeom")?.getAttribute("prst") ?? "rect";
      const fillNode = kid(spPr, "solidFill");
      const fill = fillNode ? schemeColor(fillNode, ctx.scheme) : undefined;
      const ln = kid(spPr, "ln");
      const stroke = ln ? schemeColor(kid(ln, "solidFill"), ctx.scheme) : undefined;
      const strokeWidth = ln ? numAttr(ln, "w") / 12700 : undefined;
      const txBody = kid(sp, "txBody");
      const imported = txBody ? readTextBody(txBody, ctx.scheme) : null;
      const shapeW = Math.max(2, at.w * sx);
      const shapeH = Math.max(2, at.h * sy);
      const artText = imported?.text?.trim() ?? "";
      let artSize = imported?.fontSize ?? 28;
      if (artText) {
        // SmartArt 的 sz 是“设计字号”，PowerPoint 会按形状自动缩放。这里按可用宽高反推一个能放下的字号。
        const insetX = imported?.insets ? imported.insets.l + imported.insets.r : 30;
        const insetY = imported?.insets ? imported.insets.t + imported.insets.b : 30;
        const units = Array.from(artText).reduce((sum, ch) => sum + (/[\u0000-\u00ff]/.test(ch) ? 0.56 : 1), 0);
        const availW = Math.max(8, shapeW - insetX);
        const availH = Math.max(8, shapeH - insetY);
        if (units * artSize > availW) artSize = (availW / units) * 0.68;
        const lines = Math.max(1, Math.ceil((units * artSize) / availW));
        if (lines * artSize * 1.25 > availH) artSize = availH / (lines * 1.25);
        artSize = Math.max(10, Math.floor(artSize * 0.9));
      }
      const shape = (geometry === "roundRect" ? "roundRect" : geometry === "ellipse" ? "ellipse" : "rect") as ShapeKind;
      shapes.push({
        id: uid("art"), type: "shape",
        x: box.x * ctx.scale + at.x * sx,
        y: box.y * ctx.scale + at.y * sy,
        w: shapeW,
        h: shapeH,
        shape,
        fill: fill ?? ctx.scheme.accent1,
        stroke: stroke ?? "transparent",
        strokeWidth,
        text: imported?.text,
        paragraphs: imported?.paragraphs?.map((paragraph) => ({
          ...paragraph,
          runs: paragraph.runs.map((run) => ({ ...run, fontSize: artSize })),
        })),
        fontSize: artSize,
        fontWeight: imported?.fontWeight,
        color: imported?.color ?? ctx.scheme.lt1,
        align: imported?.align ?? "center",
        valign: imported?.valign ?? "middle",
        insets: imported?.insets,
        lineHeight: imported?.lineHeight,
      });
    }
  }
  if (shapes.length) return shapes;
  if (!texts.length) return [];
  const size = Math.max(10, Math.min(28, Math.floor(h / Math.max(2, texts.length) / 1.7)));
  return [{
    id: uid("text"), type: "text",
    x: box.x * ctx.scale, y: box.y * ctx.scale, w, h,
    text: texts.join("\n"),
    paragraphs: texts.map((value) => ({ runs: [{ text: value, fontSize: size }] })),
    fontSize: size,
    color: ctx.scheme.tx1,
    align: "center",
    valign: "middle",
  }];
};

const parseGroup = async (groupEl: Element, parent: GroupXfrm, ctx: SlideContext): Promise<SlideElement[]> => {
  const own = parseXfrm(kid(groupEl, "grpSpPr"));
  const chOff = kid(kid(groupEl, "grpSpPr"), "chOff");
  const chExt = kid(kid(groupEl, "grpSpPr"), "chExt");
  const group: GroupXfrm = own && chOff && chExt
    ? {
        ox: own.x, oy: own.y,
        sx: own.w / Math.max(1, numAttr(chExt, "cx")), sy: own.h / Math.max(1, numAttr(chExt, "cy")),
        cx: numAttr(chOff, "x"), cy: numAttr(chOff, "y"),
      }
    : IDENTITY;
  const absolute: GroupXfrm = {
    ox: parent.ox + (group.ox - parent.cx) * parent.sx,
    oy: parent.oy + (group.oy - parent.cy) * parent.sy,
    sx: parent.sx * group.sx,
    sy: parent.sy * group.sy,
    cx: group.cx,
    cy: group.cy,
  };
  ctx.counters.group += 1;
  return parseElements(groupEl, absolute, ctx);
};

const hasPlaceholder = (node: Element): boolean => descendants(node, "ph").length > 0;

const inheritedElements = async (zip: JSZip, part: string, base: SlideContext): Promise<SlideElement[]> => {
  const xml = await zip.file(part)?.async("string");
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const tree = Array.from(doc.getElementsByTagName("*")).find((node) => node.localName === "spTree");
  if (!tree) return [];
  const clone = tree.cloneNode(false) as Element;
  for (const child of Array.from(tree.children)) {
    if (!hasPlaceholder(child)) clone.appendChild(child.cloneNode(true));
  }
  if (!clone.children.length) return [];
  const ctx: SlideContext = { ...base, rels: await relsForSlide(zip, part) };
  return parseElements(clone, IDENTITY, ctx);
};

const parseElements = async (root: Element, group: GroupXfrm, ctx: SlideContext): Promise<SlideElement[]> => {
  const result: SlideElement[] = [];
  for (const node of Array.from(root.children)) {
    if (node.localName === "sp") {
      const element = parseShape(node, group, ctx);
      if (element) {
        if (element.type === "text") ctx.counters.text += 1;
        else ctx.counters.shape += 1;
        result.push(element);
      }
    } else if (node.localName === "pic") {
      const element = await parsePicture(node, group, ctx);
      if (element) {
        ctx.counters.image += 1;
        result.push(element);
      }
    } else if (node.localName === "graphicFrame") {
      const chart = await parseChart(node, group, ctx);
      const table = chart ? null : parseTable(node, group, ctx);
      if (chart) {
        ctx.counters.chart += 1;
        result.push(chart);
      } else if (table) {
        ctx.counters.table += 1;
        result.push(table);
      } else {
        const art = await parseSmartArt(node, group, ctx);
        if (art.length) {
          ctx.counters.shape += art.length;
          ctx.warnings.push(`智能图形按 drawing 还原 ${art.length} 个形状（组合与旋转动画不保留）`);
          result.push(...art);
        } else {
          ctx.counters.skipped += 1;
          ctx.warnings.push("跳过智能图形：当前版本按占位忽略");
        }
      }
    } else if (node.localName === "grpSp") {
      result.push(...await parseGroup(node, group, ctx));
    } else if (node.localName === "cxnSp") {
      const element = parseShape(node, group, ctx);
      if (element) {
        ctx.counters.shape += 1;
        result.push(element);
      }
    }
  }
  return result;
};

type ParsedBackground = {
  color?: string;
  gradient?: { angle: number; stops: { pos: number; color: string }[] };
  image?: string;
};

const parseBackground = async (xml: string, ctx: SlideContext): Promise<ParsedBackground | undefined> => {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const bg = Array.from(doc.getElementsByTagName("*")).find((node) => node.localName === "bg");
  const bgPr = kid(bg, "bgPr");
  if (!bgPr) return undefined;
  const grad = kid(bgPr, "gradFill");
  if (grad) {
    const gsLst = kid(grad, "gsLst");
    const stops = (gsLst ? kids(gsLst, "gs") : []).map((gs) => ({
      pos: Math.max(0, Math.min(1, numAttr(gs, "pos") / 100000)),
      color: fillHex(gs, ctx.scheme) ?? "#ffffff",
    })).filter((stop) => stop.color);
    if (stops.length >= 2) {
      const angle = 90 + numAttr(kid(grad, "lin"), "ang") / 60000;
      return { gradient: { angle: ((Math.round(angle) % 360) + 360) % 360, stops }, color: stops[0].color };
    }
  }
  const blip = kid(kid(bgPr, "blipFill"), "blip");
  const embed = blip?.getAttribute("r:embed") ?? blip?.getAttribute("embed");
  if (embed) {
    const target = ctx.rels.get(embed);
    const path = target ? resolveMediaPath(target) : "";
    const file = path ? ctx.zip.file(path) : undefined;
    const mime = mimeOf(path);
    if (file && mime) return { image: `data:${mime};base64,${bytesToBase64(await file.async("uint8array"))}` };
  }
  const fill = solidOf(bgPr);
  if (fillHex(fill, ctx.scheme)) return { color: fillHex(fill, ctx.scheme) };
  const bgRef = kid(bgPr, "bgRef");
  const refColor = fillHex(bgRef, ctx.scheme);
  return refColor ? { color: refColor } : undefined;
};

const slideSizeOf = async (zip: JSZip): Promise<{ cx: number; cy: number }> => {
  const xml = await zip.file("ppt/presentation.xml")?.async("string");
  if (!xml) return { cx: 12192000, cy: 6858000 };
  const match = xml.match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/);
  if (!match) return { cx: 12192000, cy: 6858000 };
  return { cx: Number(match[1]), cy: Number(match[2]) };
};

export type ImportResult = { deck: Deck; warnings: string[]; native: boolean };

export async function pptxToDeck(bytes: Uint8Array, fallbackTitle = "导入演示"): Promise<ImportResult> {
  const zip = await JSZip.loadAsync(bytes);
  const native = zip.file("ppt/lanterna.xml");
  if (native) {
    try {
      const xml = await native.async("string");
      const parser = new DOMParser();
      const doc = parser.parseFromString(xml, "application/xml");
      const encoded = doc.documentElement.textContent?.trim() ?? "";
      const binary = atob(encoded);
      const decoded = new TextDecoder("utf-8").decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
      const deck = JSON.parse(decoded) as Deck;
      if (Array.isArray(deck.slides) && deck.slides.length) {
        const mimeOf = (path: string) => {
          const ext = path.split(".").pop()?.toLowerCase() ?? "png";
          if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
          if (ext === "gif") return "image/gif";
          if (ext === "svg") return "image/svg+xml";
          if (ext === "mp4") return "video/mp4";
          if (ext === "webm") return "video/webm";
          if (ext === "mp3") return "audio/mpeg";
          return "image/png";
        };
        for (const slide of deck.slides) {
          for (const element of slide.elements) {
            if (!element.src?.startsWith("media:")) continue;
            const path = element.src.slice("media:".length);
            const file = zip.file(path);
            if (!file) {
              element.src = "";
              continue;
            }
            element.src = `data:${mimeOf(path)};base64,${await file.async("base64")}`;
          }
        }
        return { deck: normalizeDeck(deck), warnings: [], native: true };
      }
    } catch {
      // fall through to text import
    }
  }

  const ordered = await orderSlides(zip);
  const names = ordered.length
    ? ordered
    : Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  const size = await slideSizeOf(zip);
  const ratio = size.cy / Math.max(1, size.cx);
  const deckWidth = ratio >= 1.5 ? 1280 : 960;
  const deckHeight = Math.max(2, Math.round(deckWidth * ratio));
  const scale = deckWidth / size.cx;
  const baseDeck = freshDeck(fallbackTitle || "导入演示");
  baseDeck.width = deckWidth;
  baseDeck.height = deckHeight;
  const importedTheme = names.length ? await themeSchemeOf(zip, names[0]) : undefined;
  const scheme = { ...schemePalette(baseDeck), ...(importedTheme ?? {}) };
  const slides: Slide[] = [];
  const warnings: string[] = [];
  const counters = { text: 0, shape: 0, image: 0, table: 0, chart: 0, group: 0, skipped: 0 };

  for (const name of names) {
    const xml = await zip.file(name)?.async("string");
    if (!xml) continue;
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const ctx: SlideContext = {
      zip, rels: await relsForSlide(zip, name), scheme,
      scale, slideW: baseDeck.width, slideH: baseDeck.height,
      warnings, counters,
      autoplaySpids: autoplaySpidsOf(xml),
    };
    const tree = Array.from(doc.getElementsByTagName("*")).find((node) => node.localName === "spTree");
    const layoutName = await relTarget(zip, name, "/slideLayout");
    const masterName = layoutName ? await relTarget(zip, layoutName, "/slideMaster") : undefined;
    const elements = tree ? await parseElements(tree, IDENTITY, ctx) : [];
    const masterElements = masterName ? await inheritedElements(zip, masterName, ctx) : [];
    const layoutElements = layoutName ? await inheritedElements(zip, layoutName, ctx) : [];
    let bg = await parseBackground(xml, ctx);
    if (!bg && layoutName) {
      const layoutXml = await zip.file(layoutName)?.async("string");
      if (layoutXml) bg = await parseBackground(layoutXml, { ...ctx, rels: await relsForSlide(zip, layoutName) });
    }
    if (!bg && masterName) {
      const masterXml = await zip.file(masterName)?.async("string");
      if (masterXml) bg = await parseBackground(masterXml, { ...ctx, rels: await relsForSlide(zip, masterName) });
    }
    const decorated = [...masterElements, ...layoutElements, ...elements];
    if (bg?.image) {
      decorated.unshift({
        id: uid("img"), type: "image", x: 0, y: 0, w: baseDeck.width, h: baseDeck.height,
        src: bg.image, fit: "stretch",
      });
      ctx.counters.image += 1;
    }
    const slide: Slide = {
      id: uid("slide"),
      layout: "blank",
      transition: "fade",
      notes: await slideNotesOf(zip, name),
      background: bg?.color,
      backgroundGradient: bg?.gradient,
      elements: decorated.length
        ? decorated
        : [{ id: uid("text"), type: "text", x: 80, y: 80, w: 1120, h: 160, text: "（本页无可识别元素）", fontSize: 32, color: scheme.tx1 }],
    };
    const transition = parseTransition(xml);
    slide.transition = transition.kind;
    if (transition.dir) slide.transitionDir = transition.dir;
    if (transition.advanceSec) slide.durationSec = transition.advanceSec;
    const show = xml.match(/<p:sld[^>]*show="0"/);
    if (show) slide.hidden = true;
    slides.push(slide);
  }

  const deck = freshDeck(fallbackTitle || "导入演示");
  deck.width = baseDeck.width;
  deck.height = baseDeck.height;
  deck.slides = slides.length ? slides : [layoutSlide("title")];
  deck.useTimings = deck.slides.some((item) => (item.durationSec ?? 0) > 0);
  if (slides.length) {
    warnings.unshift(
      `已导入 ${slides.length} 页：文本 ${counters.text}、形状 ${counters.shape}、图片 ${counters.image}、表格 ${counters.table}、图表 ${counters.chart}`,
    );
    if (counters.group) warnings.push(`展开组合 ${counters.group} 个（组合关系不保留）`);
    if (counters.skipped) warnings.push(`跳过 ${counters.skipped} 个暂不支持的对象（智能图形/媒体）`);
    warnings.push("已继承母版/版式背景与装饰；字体、渐变、阴影按原 PPT 主题还原；视频按封面导入，放映时可播放");
  }
  return { deck, native: false, warnings };
}

function normalizeDeck(deck: Deck): Deck {
  const base = freshDeck(deck.title || "未命名演示");
  return {
    ...base,
    ...deck,
    title: deck.title || "未命名演示",
    theme: deck.theme || "ember",
    width: deck.width || 1280,
    height: deck.height || 720,
    showSlideNumber: deck.showSlideNumber ?? false,
    footer: deck.footer ?? "",
    slides: (deck.slides ?? []).map((slide) => ({
      ...slide,
      id: slide.id || uid("slide"),
      transition: (slide.transition as string) === "reveal" ? "fade" : (slide.transition ?? "fade"),
      transitionDir: slide.transitionDir,
      notes: slide.notes ?? "",
      elements: (slide.elements ?? []).map((element) => ({
        ...element,
        id: element.id || uid("el"),
        rotation: Number.isFinite(element.rotation) ? element.rotation : undefined,
      })),
    })),
  };
}

export function deckText(deck: Deck): string {
  return deck.slides.map((slide, index) => {
    const title = slide.elements.find((element) => element.type === "text" && element.fontSize && element.fontSize >= 40)?.text ?? "";
    const body = slide.elements
      .map((element) => {
        if (element.type === "text") return element.text ?? "";
        if (element.type === "table") return (element.rows ?? []).map((row) => row.join("\t")).join("\n");
        return "";
      })
      .filter((value) => value.trim() && value !== title)
      .join("\n");
    return `【第 ${index + 1} 页】${title ? `\n${title}` : ""}${body ? `\n${body}` : ""}${slide.notes ? `\n备注：${slide.notes}` : ""}`;
  }).join("\n\n");
}
