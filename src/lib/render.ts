import type { Deck, Slide, SlideElement, Theme } from "./model";
import { themeOf } from "./model";

const imageCache = new Map<string, HTMLImageElement>();
const pending = new Set<string>();

export function resolveColor(value: string | undefined, theme: Theme): string {
  if (!value) return "transparent";
  if (value === "bg") return theme.bg;
  if (value === "panel") return theme.panel;
  if (value === "text") return theme.text;
  if (value === "accent") return theme.accent;
  if (value === "muted") return theme.muted;
  if (value === "soft") return theme.soft;
  if (value === "decor") return theme.decor;
  if (value === "white") return "#ffffff";
  if (value === "black") return "#111111";
  return value;
}

function hexToRgba(color: string, alpha: number): string {
  if (!color.startsWith("#") || (color.length !== 7 && color.length !== 4)) return color;
  const raw = color.length === 4 ? color.slice(1).split("").map((c) => c + c).join("") : color.slice(1);
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (!paragraph) { lines.push(""); continue; }
    const tokens = paragraph.match(/[A-Za-z0-9]+(?:[.,:/%-][A-Za-z0-9]+)*|\s+|./gu) ?? [];
    let line = "";
    for (const token of tokens) {
      const next = line + token;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line.trimEnd());
        line = token.trimStart();
      } else {
        line = next;
      }
    }
    if (line.trimEnd()) lines.push(line.trimEnd());
  }
  return lines;
}

function drawText(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  const text = element.text ?? "";
  if (!text) return;
  const size = element.fontSize ?? 28;
  const weight = element.fontWeight ?? 400;
  const lineHeight = size * (element.lineHeight ?? 1.32);
  ctx.font = `${element.italic ? "italic " : ""}${weight} ${size}px ${theme.font}`;
  ctx.fillStyle = resolveColor(element.color, theme);
  ctx.textBaseline = "alphabetic";
  const bullet = Boolean(element.bullet);
  const bulletGap = bullet ? size * 0.95 : 0;
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const wrapped = wrapText(ctx, paragraph || " ", Math.max(20, element.w - 8 - bulletGap));
    if (!wrapped.length) {
      lines.push("");
      continue;
    }
    wrapped.forEach((line, index) => {
      if (!bullet) lines.push(line);
      else if (index === 0) lines.push(`• ${line}`);
      else lines.push(`   ${line}`);
    });
  }
  const total = lines.length * lineHeight;
  let y = element.y + size;
  if (element.valign === "middle") y = element.y + (element.h - total) / 2 + size;
  if (element.valign === "bottom") y = element.y + element.h - total + size;
  for (const line of lines) {
    let x = element.x + 4;
    if (element.align === "center") x = element.x + element.w / 2;
    if (element.align === "right") x = element.x + element.w - 4;
    ctx.textAlign = element.align === "center" ? "center" : element.align === "right" ? "right" : "left";
    ctx.fillText(line, x, y);
    if ((element.underline || element.strike) && line.trim()) {
      const width = ctx.measureText(line).width;
      const left = ctx.textAlign === "center" ? x - width / 2 : ctx.textAlign === "right" ? x - width : x;
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = Math.max(1, size * 0.045);
      if (element.strike) {
        ctx.beginPath();
        ctx.moveTo(left, y - size * 0.34);
        ctx.lineTo(left + width, y - size * 0.34);
        ctx.stroke();
      }
      if (element.underline) {
        ctx.beginPath();
        ctx.moveTo(left, y + Math.max(2, size * 0.08));
        ctx.lineTo(left + width, y + Math.max(2, size * 0.08));
        ctx.stroke();
      }
      ctx.restore();
    }
    y += lineHeight;
  }
}

function drawShape(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  const fill = resolveColor(element.fill, theme);
  const stroke = resolveColor(element.stroke, theme);
  ctx.save();
  ctx.lineWidth = element.strokeWidth ?? 0;
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fill;
  const { x, y, w, h } = element;
  if (element.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "triangle") {
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "line") {
    ctx.beginPath();
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.strokeStyle = stroke === "transparent" ? fill : stroke;
    ctx.lineWidth = Math.max(1, element.strokeWidth ?? h);
    ctx.stroke();
  } else if (element.shape === "arrow") {
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.35);
    ctx.lineTo(x + w * 0.68, y + h * 0.35);
    ctx.lineTo(x + w * 0.68, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w * 0.68, y + h);
    ctx.lineTo(x + w * 0.68, y + h * 0.65);
    ctx.lineTo(x, y + h * 0.65);
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else {
    const radius = element.shape === "roundRect" ? Math.min(w, h) * 0.08 : 0;
    if (radius > 0) roundRect(ctx, x, y, w, h, radius);
    else { ctx.beginPath(); ctx.rect(x, y, w, h); }
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  }
  ctx.restore();
}

function drawTable(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  const rows = element.rows ?? [["琛ㄥご 1", "琛ㄥご 2"], ["鍐呭", "鍐呭"]];
  const count = Math.max(1, rows.length);
  const cols = Math.max(1, ...rows.map((row) => row.length));
  const rh = element.h / count;
  const ratios = element.colWidths && element.colWidths.length === cols ? element.colWidths : Array.from({ length: cols }, () => 1);
  const totalRatio = ratios.reduce((sum, value) => sum + Math.max(0.01, value), 0);
  const colX: number[] = [];
  const colW: number[] = [];
  let cursor = element.x;
  for (let col = 0; col < cols; col += 1) {
    const width = (element.w * Math.max(0.01, ratios[col])) / totalRatio;
    colX.push(cursor);
    colW.push(width);
    cursor += width;
  }
  ctx.save();
  ctx.fillStyle = theme.panel;
  ctx.fillRect(element.x, element.y, element.w, element.h);
  ctx.lineWidth = 1;
  ctx.font = `500 ${Math.max(11, Math.min(24, rh * 0.34))}px ${theme.font}`;
  const merges = (element.merges ?? []).filter((merge) => merge.rows * merge.cols > 1);
  const covered = new Set<string>();
  merges.forEach((merge) => {
    for (let row = merge.row; row < merge.row + merge.rows; row += 1) {
      for (let col = merge.col; col < merge.col + merge.cols; col += 1) {
        if (row !== merge.row || col !== merge.col) covered.add(`${row}:${col}`);
      }
    }
  });
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (covered.has(`${row}:${col}`)) continue;
      const merge = merges.find((item) => item.row === row && item.col === col);
      const spanRows = merge ? Math.min(merge.rows, count - row) : 1;
      const spanCols = merge ? Math.min(merge.cols, cols - col) : 1;
      const x = colX[col];
      const cw = colW.slice(col, col + spanCols).reduce((sum, value) => sum + value, 0);
      const y = element.y + row * rh;
      const ch = rh * spanRows;
      ctx.fillStyle = row === 0 ? resolveColor(element.fill ?? "soft", theme) : theme.panel;
      ctx.fillRect(x, y, cw, ch);
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = resolveColor("text", theme);
      ctx.strokeRect(x, y, cw, ch);
      ctx.globalAlpha = 1;
      ctx.fillStyle = row === 0 ? resolveColor("accent", theme) : resolveColor(element.color ?? "text", theme);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const value = rows[row]?.[col] ?? "";
      ctx.fillText(value, x + 8, y + ch / 2, cw - 16);
    }
  }
  ctx.restore();
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

const SHADOWS = {
  soft: { blur: 18, offset: 6, alpha: 0.28 },
  strong: { blur: 30, offset: 11, alpha: 0.42 },
} as const;

function drawImageShadow(ctx: CanvasRenderingContext2D, element: SlideElement) {
  const preset = element.shadow && element.shadow !== "none" ? SHADOWS[element.shadow] : null;
  if (!preset || element.w <= 0 || element.h <= 0) return;
  const m = ctx.getTransform();
  const scale = Math.max(0.25, Math.hypot(m.a, m.b));
  const pad = preset.blur * 2 + preset.offset + 8;
  const layer = document.createElement("canvas");
  layer.width = Math.max(1, Math.ceil((element.w + pad * 2) * scale));
  layer.height = Math.max(1, Math.ceil((element.h + pad * 2) * scale));
  const lctx = layer.getContext("2d");
  if (!lctx) return;
  lctx.scale(scale, scale);
  lctx.translate(-(element.x - pad), -(element.y - pad));
  const radius = (Math.min(element.w, element.h) * Math.max(0, Math.min(50, element.rounding ?? 0))) / 100;
  lctx.shadowColor = `rgba(40,26,12,${preset.alpha})`;
  lctx.shadowBlur = preset.blur;
  lctx.shadowOffsetX = preset.offset;
  lctx.shadowOffsetY = preset.offset;
  lctx.fillStyle = "#2a1e14";
  roundedRectPath(lctx, element.x, element.y, element.w, element.h, radius);
  lctx.fill();
  lctx.shadowColor = "transparent";
  lctx.shadowBlur = 0;
  lctx.shadowOffsetX = 0;
  lctx.shadowOffsetY = 0;
  lctx.globalCompositeOperation = "destination-out";
  roundedRectPath(lctx, element.x, element.y, element.w, element.h, radius);
  lctx.fill();
  ctx.drawImage(layer, 0, 0, layer.width, layer.height, element.x - pad, element.y - pad, element.w + pad * 2, element.h + pad * 2);
}

function drawImage(ctx: CanvasRenderingContext2D, element: SlideElement) {
  if (!element.src) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.04)";
    ctx.fillRect(element.x, element.y, element.w, element.h);
    ctx.restore();
    return;
  }
  const cached = imageCache.get(element.src);
  if (cached?.complete && cached.naturalWidth > 0) {
    const rounding = Math.max(0, Math.min(50, element.rounding ?? 0));
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, (element.opacity ?? 100) / 100));
    drawImageShadow(ctx, element);
    ctx.save();
    if (element.flipH || element.flipV) {
      const cx = element.x + element.w / 2;
      const cy = element.y + element.h / 2;
      ctx.translate(cx, cy);
      ctx.scale(element.flipH ? -1 : 1, element.flipV ? -1 : 1);
      ctx.translate(-cx, -cy);
    }
    if (rounding > 0) {
      const radius = (Math.min(element.w, element.h) * rounding) / 100;
      roundedRectPath(ctx, element.x, element.y, element.w, element.h, radius);
      ctx.clip();
    }
    if (element.crop && element.w > 0 && element.h > 0) {
      const { x, y, w, h } = element.crop;
      ctx.drawImage(
        cached,
        x * cached.naturalWidth,
        y * cached.naturalHeight,
        Math.max(1, w * cached.naturalWidth),
        Math.max(1, h * cached.naturalHeight),
        element.x,
        element.y,
        element.w,
        element.h,
      );
    } else if (element.fit === "cover" && element.w > 0 && element.h > 0) {
      const sourceRatio = cached.naturalWidth / cached.naturalHeight;
      const targetRatio = element.w / element.h;
      let sx = 0;
      let sy = 0;
      let sw = cached.naturalWidth;
      let sh = cached.naturalHeight;
      if (sourceRatio > targetRatio) {
        sw = cached.naturalHeight * targetRatio;
        sx = (cached.naturalWidth - sw) / 2;
      } else {
        sh = cached.naturalWidth / targetRatio;
        sy = (cached.naturalHeight - sh) / 2;
      }
      ctx.drawImage(cached, sx, sy, sw, sh, element.x, element.y, element.w, element.h);
    } else {
      ctx.drawImage(cached, element.x, element.y, element.w, element.h);
    }
    ctx.restore();
    const borderWidth = Math.max(0, Math.min(16, element.borderWidth ?? 0));
    if (borderWidth > 0) {
      const radius = (Math.min(element.w, element.h) * rounding) / 100;
      ctx.lineWidth = borderWidth;
      ctx.strokeStyle = "#2a1e14";
      roundedRectPath(ctx, element.x, element.y, element.w, element.h, radius);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  if (!pending.has(element.src)) {
    pending.add(element.src);
    const image = new Image();
    image.onload = () => {
      imageCache.set(element.src!, image);
      pending.delete(element.src!);
      window.dispatchEvent(new CustomEvent("lanterna:image"));
    };
    image.onerror = () => pending.delete(element.src!);
    image.src = element.src;
  }
}

export type DrawOptions = {
  visibleCount?: number;
  animId?: string;
  animProgress?: number;
  width?: number;
  height?: number;
  pageNumber?: number;
  totalPages?: number;
  showSlideNumber?: boolean;
  numberStart?: number;
  footer?: string;
};

function drawElement(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme, options: DrawOptions) {
  let alpha = 1;
  let dx = 0;
  let dy = 0;
  let scale = 1;
  if (options.animId === element.id) {
    const kind = element.animation?.kind ?? "fade";
    const progress = Math.max(0, Math.min(1, options.animProgress ?? 1));
    if (kind === "fade") alpha = progress;
    if (kind === "fly") { alpha = progress; dx = (1 - progress) * 70; dy = (1 - progress) * 24; }
    if (kind === "zoom") { alpha = progress; scale = 0.9 + progress * 0.1; }
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  const cx = element.x + element.w / 2;
  const cy = element.y + element.h / 2;
  const rotation = element.rotation ?? 0;
  if (dx || dy || scale !== 1 || rotation) {
    ctx.translate(cx + dx, cy + dy);
    if (rotation) ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
    drawRaw(ctx, element, theme);
  } else {
    drawRaw(ctx, element, theme);
  }
  ctx.restore();
}

function drawRaw(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  if (element.type === "text") drawText(ctx, element, theme);
  else if (element.type === "shape") {
    drawShape(ctx, element, theme);
    if (element.text) drawText(ctx, { ...element, color: element.color ?? "text", valign: element.valign ?? "middle" }, theme);
  } else if (element.type === "image") drawImage(ctx, element);
  else if (element.type === "table") drawTable(ctx, element, theme);
}

function drawChrome(ctx: CanvasRenderingContext2D, theme: Theme, options: DrawOptions) {
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  if (!options.footer && !options.showSlideNumber) return;
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = theme.muted;
  ctx.font = `400 14px ${theme.font}`;
  ctx.textBaseline = "alphabetic";
  if (options.footer) {
    ctx.textAlign = "left";
    ctx.fillText(options.footer, 40, height - 26, Math.max(80, width * 0.55));
  }
  if (options.showSlideNumber && options.pageNumber) {
    const displayNo = options.pageNumber + (options.numberStart ?? 1) - 1;
    ctx.textAlign = "right";
    const label = options.totalPages ? `${displayNo} / ${options.totalPages}` : String(displayNo);
    ctx.fillText(label, width - 40, height - 26);
  }
  ctx.restore();
}

export function drawSlide(ctx: CanvasRenderingContext2D, slide: Slide, theme: Theme, options: DrawOptions = {}) {
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = resolveColor(slide.background ?? theme.bg, theme);
  ctx.fillRect(0, 0, width, height);
  const limit = options.visibleCount ?? slide.elements.length;
  slide.elements.forEach((element, index) => {
    if (index >= limit) return;
    drawElement(ctx, element, theme, options);
  });
  drawChrome(ctx, theme, options);
  ctx.restore();
}

export function drawDeckSlide(deck: Deck, index: number, canvas: HTMLCanvasElement, options: DrawOptions = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const slide = deck.slides[index];
  if (!slide) return;
  drawSlide(ctx, slide, themeOf(deck), {
    ...options,
    width: deck.width,
    height: deck.height,
    pageNumber: options.pageNumber ?? index + 1,
    totalPages: options.totalPages ?? deck.slides.length,
    showSlideNumber: options.showSlideNumber ?? deck.showSlideNumber,
    numberStart: options.numberStart ?? deck.numberStart,
    footer: options.footer ?? deck.footer,
  });
}

export function slideDataUrl(deck: Deck, index: number, scale = 1): string {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(deck.width * scale);
  canvas.height = Math.round(deck.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  drawSlide(ctx, deck.slides[index], themeOf(deck), {
    width: deck.width,
    height: deck.height,
    pageNumber: index + 1,
    totalPages: deck.slides.length,
    showSlideNumber: deck.showSlideNumber,
    footer: deck.footer,
  });
  return canvas.toDataURL("image/png");
}

export function elementAt(slide: Slide, x: number, y: number): SlideElement | null {
  for (let index = slide.elements.length - 1; index >= 0; index -= 1) {
    const element = slide.elements[index];
    let px = x;
    let py = y;
    const rotation = element.rotation ?? 0;
    if (rotation) {
      const cx = element.x + element.w / 2;
      const cy = element.y + element.h / 2;
      const radians = (-rotation * Math.PI) / 180;
      const dx = x - cx;
      const dy = y - cy;
      px = cx + dx * Math.cos(radians) - dy * Math.sin(radians);
      py = cy + dx * Math.sin(radians) + dy * Math.cos(radians);
    }
    if (px >= element.x && px <= element.x + element.w && py >= element.y && py <= element.y + element.h) {
      return element;
    }
  }
  return null;
}

export function nextAnimated(slide: Slide, current: number): number {
  let seen = 0;
  for (let index = 0; index < slide.elements.length; index += 1) {
    if (slide.elements[index].animation) {
      seen += 1;
      if (seen > current) return index + 1;
    }
  }
  return slide.elements.length;
}

/** 鎸?animation.order 鍗囧簭鎺掑垪鍑虹幇鍔ㄧ敾锛涢『搴忕浉鍚屽垯鎸夊浘灞傚厛鍚庛€?*/
export function orderedAnimated(slide: Slide): SlideElement[] {
  return slide.elements
    .map((element, index) => ({ element, index }))
    .filter((item) => !!item.element.animation)
    .sort((a, b) => (a.element.animation?.order ?? 0) - (b.element.animation?.order ?? 0) || a.index - b.index)
    .map((item) => item.element);
}

export function htmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export { hexToRgba };

