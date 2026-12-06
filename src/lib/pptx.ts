import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import type { Deck, Slide, SlideElement, TransitionDirection, TransitionKind } from "./model";
import { freshDeck, layoutSlide, themeOf, uid } from "./model";
import { resolveColor } from "./render";

const PT = 0.75;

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

const parseTransition = (xml: string): { kind: TransitionKind; dir?: TransitionDirection; advanceSec?: number } => {
  const match = xml.match(/<p:transition[^>]*>/);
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
  const px = 13.333 / deck.width;
  const pageH = 13.333 * ratio;
  pptx.defineLayout({ name: "LANTERNA", width: 13.333, height: pageH });
  pptx.layout = "LANTERNA";
  pptx.author = "小方工作室 Lanterna";
  pptx.company = "小方工作室";
  pptx.subject = deck.title;
  pptx.title = deck.title;
  const theme = themeOf(deck);

  for (const [slideIndex, slide] of deck.slides.entries()) {
    const target = pptx.addSlide();
    target.background = { color: color(slide.background ?? theme.bg, deck, "FFFFFF") };
    for (const element of slide.elements) {
      const box = { x: element.x * px, y: element.y * px, w: element.w * px, h: element.h * px };
      const rotate = element.rotation ? { rotate: element.rotation } : {};
      if (element.type === "shape") {
        const shape = shapeName(element.shape);
        target.addShape(shape as never, {
          ...box,
          ...rotate,
          fill: { color: color(element.fill ?? "FFFFFF", deck, "FFFFFF"), transparency: 0 },
          line: { color: color(element.stroke ?? element.fill, deck, "CCCCCC"), width: Math.max(0.5, (element.strokeWidth ?? 0) * PT) },
        });
        if (element.text) {
          target.addText(element.text, {
            ...box, ...rotate, margin: 0, fontSize: (element.fontSize ?? 24) * PT, color: color(element.color ?? "text", deck),
            bold: (element.fontWeight ?? 400) >= 600, fontFace: theme.font, valign: "middle", align: element.align ?? "left",
            ...textDecor(element), fit: "shrink",
          });
        }
      } else if (element.type === "text") {
        target.addText(element.text ?? "", {
          ...box, ...rotate, margin: 0, fontSize: (element.fontSize ?? 28) * PT,
          color: color(element.color ?? "text", deck), bold: (element.fontWeight ?? 400) >= 600,
          fontFace: theme.font, align: element.align ?? "left", valign: element.valign ?? "top",
          ...textDecor(element), lineSpacingMultiple: element.lineHeight ?? 1.18, fit: "shrink", breakLine: false,
        });
      } else if (element.type === "image" && element.src) {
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
            cells.push({
              text: row[col] ?? "",
              options: {
                fill: { color: rowIndex === 0 ? color(element.fill ?? "soft", deck, "F5F1EC") : color("panel", deck, "FFFFFF") },
                color: rowIndex === 0 ? color("accent", deck, "E8590C") : color(element.color ?? "text", deck, "2A1E14"),
                bold: rowIndex === 0,
                ...(spanRows > 1 ? { rowspan: spanRows } : {}),
                ...(spanCols > 1 ? { colspan: spanCols } : {}),
              },
            });
          }
          return cells;
        });
        target.addTable(tableRows, {
          ...box, fontFace: theme.font, fontSize: 12,
          colW: ratios.map((value) => (box.w * Math.max(0.01, value)) / totalRatio),
          border: { type: "solid", color: color("muted", deck, "D7D2CC"), pt: 0.75 },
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
  const json = JSON.stringify(deck);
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
  const merged = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return merged;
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
  const slides: Slide[] = [];
  for (const name of names) {
    const xml = await zip.file(name)?.async("string");
    if (!xml) continue;
    const lines = decodeXmlText(xml).split("\n").map((line) => line.trim()).filter(Boolean);
    const slide = layoutSlide("content");
    slide.id = uid("slide");
    slide.elements = layoutSlide("content").elements.map((element) => ({ ...element, id: uid("text") }));
    const title = lines.shift() ?? "导入页";
    const body = lines.join("\n");
    slide.elements = slide.elements.filter((element) => element.type !== "shape").slice(0, 2);
    slide.elements[0] = { ...slide.elements[0], text: title, fontSize: 50, fontWeight: 700, placeholder: undefined };
    if (slide.elements[1]) slide.elements[1] = { ...slide.elements[1], text: body || "（本页无文字）", fontSize: 28, placeholder: undefined };
    slide.notes = await slideNotesOf(zip, name);
    const transition = parseTransition(xml);
    slide.transition = transition.kind;
    if (transition.dir) slide.transitionDir = transition.dir;
    if (transition.advanceSec) slide.durationSec = transition.advanceSec;
    slides.push(slide);
  }
  const deck = freshDeck(fallbackTitle || "导入演示");
  deck.slides = slides.length ? slides : [layoutSlide("title")];
  deck.useTimings = deck.slides.some((item) => (item.durationSec ?? 0) > 0);
  deck.slides[0].layout = "title";
  return {
    deck,
    native: false,
    warnings: [
      `已导入 ${slides.length} 页，按文本重建`,
      "版式、图片、表格、动画与母版按文本降级",
    ],
  };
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
