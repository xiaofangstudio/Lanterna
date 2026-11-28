import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import type { Deck, Slide, SlideElement } from "./model";
import { freshDeck, layoutSlide, themeOf, uid } from "./model";
import { resolveColor } from "./render";

const PX = 13.333 / 1280;
const PT = 0.75;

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

export async function deckToPptx(deck: Deck): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  const ratio = deck.height / deck.width;
  pptx.defineLayout({ name: "LANTERNA", width: 13.333, height: 13.333 * ratio });
  pptx.layout = "LANTERNA";
  pptx.author = "小方工作室 Lanterna";
  pptx.company = "小方工作室";
  pptx.subject = deck.title;
  pptx.title = deck.title;
  const theme = themeOf(deck);

  for (const slide of deck.slides) {
    const target = pptx.addSlide();
    target.background = { color: color(slide.background ?? theme.bg, deck, "FFFFFF") };
    for (const element of slide.elements) {
      const box = { x: element.x * PX, y: element.y * PX, w: element.w * PX, h: element.h * PX };
      if (element.type === "shape") {
        const shape = shapeName(element.shape);
        target.addShape(shape as never, {
          ...box,
          fill: { color: color(element.fill ?? "FFFFFF", deck, "FFFFFF"), transparency: 0 },
          line: { color: color(element.stroke ?? element.fill, deck, "CCCCCC"), width: Math.max(0.5, (element.strokeWidth ?? 0) * PT) },
        });
        if (element.text) {
          target.addText(element.text, {
            ...box, margin: 0, fontSize: (element.fontSize ?? 24) * PT, color: color(element.color ?? "text", deck),
            bold: (element.fontWeight ?? 400) >= 600, fontFace: theme.font, valign: "middle", align: element.align ?? "left",
            fit: "shrink",
          });
        }
      } else if (element.type === "text") {
        target.addText(element.text ?? "", {
          ...box, margin: 0, fontSize: (element.fontSize ?? 28) * PT,
          color: color(element.color ?? "text", deck), bold: (element.fontWeight ?? 400) >= 600,
          fontFace: theme.font, align: element.align ?? "left", valign: element.valign ?? "top",
          lineSpacingMultiple: element.lineHeight ?? 1.18, fit: "shrink", breakLine: false,
        });
      } else if (element.type === "image" && element.src) {
        target.addImage({ data: element.src, ...box });
      } else if (element.type === "table") {
        const rows = element.rows ?? [["表头 1", "表头 2"], ["内容", "内容"]];
        target.addTable(rows.map((row, rowIndex) => row.map((value) => ({
          text: value,
          options: {
            fill: { color: rowIndex === 0 ? color(element.fill ?? "soft", deck, "F5F1EC") : color("panel", deck, "FFFFFF") },
            color: rowIndex === 0 ? color("accent", deck, "E8590C") : color(element.color ?? "text", deck, "2A1E14"),
            bold: rowIndex === 0,
          },
        }))), {
          ...box, fontFace: theme.font, fontSize: 12,
          border: { type: "solid", color: color("muted", deck, "D7D2CC"), pt: 0.75 },
        });
      }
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
  const merged = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return merged;
}

const decodeXmlText = (xml: string): string => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "application/xml");
  return Array.from(doc.getElementsByTagName("a:t")).map((node) => node.textContent ?? "").join("\n");
};

const orderSlides = async (zip: JSZip): Promise<string[]> => {
  const relsText = await zip.file("ppt/_rels/presentation.xml.rels")?.async("string");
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
    slides.push(slide);
  }
  const deck = freshDeck(fallbackTitle || "导入演示");
  deck.slides = slides.length ? slides : [layoutSlide("title")];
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
    slides: (deck.slides ?? []).map((slide) => ({
      ...slide,
      id: slide.id || uid("slide"),
      transition: slide.transition ?? "fade",
      notes: slide.notes ?? "",
      elements: (slide.elements ?? []).map((element) => ({ ...element, id: element.id || uid("el") })),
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
