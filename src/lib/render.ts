import type { Deck, Slide, SlideElement, TextRun, Theme } from "./model";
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

/** 把一段文字按“西文/数字”和“中日韩”切开，两半用各自的字体排版 */
function splitByScript(text: string): { text: string; latin: boolean }[] {
  const out: { text: string; latin: boolean }[] = [];
  let current = "";
  let currentLatin: boolean | null = null;
  for (const char of text) {
    const latin = char.charCodeAt(0) < 128;
    if (currentLatin === null || latin === currentLatin) {
      current += char;
      currentLatin = latin;
    } else {
      out.push({ text: current, latin: currentLatin });
      current = char;
      currentLatin = latin;
    }
  }
  if (current) out.push({ text: current, latin: currentLatin === true });
  return out;
}

function faceFor(run: TextRun, element: SlideElement, theme: Theme, latin: boolean): string {
  if (latin && run.fontFaceLatin) return run.fontFaceLatin;
  if (latin && element.fontFaceLatin && !run.fontFace) return element.fontFaceLatin;
  return run.fontFace || element.fontFace || theme.font;
}

function drawRichText(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme): boolean {
  const paragraphs = element.paragraphs;
  if (!paragraphs?.length) return false;
  const baseSize = element.fontSize ?? 28;
  const weight = element.fontWeight ?? 400;
  const insets = element.insets ?? { l: 4, t: 4, r: 4, b: 4 };
  const maxWidth = Math.max(20, element.w - insets.l - insets.r);
  type VisualLine = { runs: TextRun[]; size: number; lineHeight: number; align?: "left" | "center" | "right"; bullet?: string; indent?: number; before?: number };
  const visual: VisualLine[] = [];
  for (const paragraph of paragraphs) {
    const runs = paragraph.runs.filter((run) => run.text);
    if (!runs.length) continue;
    const size = Math.max(baseSize, ...runs.map((run) => run.fontSize ?? baseSize));
    const ratio = paragraph.lineHeight ?? element.lineHeight ?? 1.18;
    const lineHeight = Math.max(size * 0.9, size * ratio);
    const indent = paragraph.bullet ? size * 0.95 : 0;
    let bulletPending = paragraph.bullet;
    let beforePending = paragraph.spaceBefore;
    let line: TextRun[] = [];
    let lineWidth = 0;
    const flush = () => {
      if (line.length) visual.push({ runs: line, size, lineHeight, align: paragraph.align, bullet: bulletPending, indent, before: beforePending });
      bulletPending = undefined;
      beforePending = undefined;
      line = [];
      lineWidth = 0;
    };
    for (const run of runs) {
      const tokens = run.text.match(/[A-Za-z0-9]+(?:[.,:/%-][A-Za-z0-9]+)*|\s+|./gu) ?? [];
      for (const token of tokens) {
        const runSize = run.fontSize ?? baseSize;
        const weightOf = run.bold ? 700 : weight;
        const styleOf = (run.italic ?? element.italic) ? "italic " : "";
        const tokenWidth = splitByScript(token).reduce((sum, piece) => {
          ctx.font = `${styleOf}${weightOf} ${runSize}px ${faceFor(run, element, theme, piece.latin)}`;
          return sum + ctx.measureText(piece.text).width;
        }, 0);
        if (lineWidth > 0 && lineWidth + tokenWidth > maxWidth) flush();
        if (tokenWidth > maxWidth && token.length > 1) {
          for (const piece of splitByScript(token)) {
            const face = faceFor(run, element, theme, piece.latin);
            ctx.font = `${styleOf}${weightOf} ${runSize}px ${face}`;
            const pieceWidth = ctx.measureText(piece.text).width;
            if (pieceWidth <= maxWidth) {
              if (lineWidth > 0 && lineWidth + pieceWidth > maxWidth) flush();
              line.push({ ...run, text: piece.text, fontFace: face });
              lineWidth += pieceWidth;
              continue;
            }
            for (const char of piece.text) {
              ctx.font = `${styleOf}${weightOf} ${runSize}px ${face}`;
              const charWidth = ctx.measureText(char).width;
              if (lineWidth > 0 && lineWidth + charWidth > maxWidth) flush();
              line.push({ ...run, text: char, fontFace: face });
              lineWidth += charWidth;
            }
          }
        } else {
          for (const piece of splitByScript(token)) {
            const face = faceFor(run, element, theme, piece.latin);
            line.push({ ...run, text: piece.text, fontFace: face });
          }
          lineWidth += tokenWidth;
        }
      }
    }
    flush();
  }
  if (!visual.length) return false;
  const total = visual.reduce((sum, line) => sum + line.lineHeight + (line.before ?? 0), 0);
  let cursor = element.y + insets.t;
  if (element.valign === "middle") cursor = element.y + (element.h - total) / 2;
  if (element.valign === "bottom") cursor = element.y + element.h - insets.b - total;
  for (const line of visual) {
    cursor += line.before ?? 0;
    const baseline = cursor + line.size * 0.92;
    const widths = line.runs.map((run) => {
      const runSize = run.fontSize ?? baseSize;
      ctx.font = `${(run.italic ?? element.italic) ? "italic " : ""}${run.bold ? 700 : weight} ${runSize}px ${run.fontFace || element.fontFace || theme.font}`;
      return ctx.measureText(run.text).width;
    });
    const lineWidth = widths.reduce((sum, width) => sum + width, 0);
    const align = line.align ?? element.align;
    const bulletOffset = line.indent ?? 0;
    let x = element.x + insets.l;
    if (align === "center") x = element.x + element.w / 2 - (lineWidth + bulletOffset) / 2;
    if (align === "right") x = element.x + element.w - insets.r - lineWidth - bulletOffset;
    if (line.bullet) {
      ctx.font = `${weight} ${line.size}px ${element.fontFace || theme.font}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = resolveColor(element.color, theme);
      ctx.fillText(line.bullet, x, baseline);
      x += bulletOffset;
    }
    line.runs.forEach((run, index) => {
      const runSize = run.fontSize ?? baseSize;
      ctx.font = `${(run.italic ?? element.italic) ? "italic " : ""}${run.bold ? 700 : weight} ${runSize}px ${run.fontFace || element.fontFace || theme.font}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = resolveColor(run.color ?? element.color, theme);
      if (run.highlight) {
        ctx.fillStyle = resolveColor(run.highlight, theme);
        ctx.fillRect(x - 1, baseline - runSize * 0.9, widths[index] + 2, runSize * 1.18);
        ctx.fillStyle = resolveColor(run.color ?? element.color, theme);
      }
      ctx.save();
      const shadow = element.shadow === "strong" ? { blur: 12, offset: 4, alpha: 0.4 } : element.shadow === "soft" ? { blur: 6, offset: 2, alpha: 0.3 } : null;
      if (shadow) {
        ctx.shadowColor = `rgba(0,0,0,${shadow.alpha})`;
        ctx.shadowBlur = shadow.blur;
        ctx.shadowOffsetX = shadow.offset;
        ctx.shadowOffsetY = shadow.offset;
      }
      if (element.textStroke && (element.textStrokeWidth ?? 0) > 0) {
        ctx.strokeStyle = resolveColor(element.textStroke, theme);
        ctx.lineWidth = Math.max(0.4, element.textStrokeWidth ?? 1);
        ctx.strokeText(run.text, x, baseline);
        ctx.shadowColor = "transparent";
      }
      ctx.fillText(run.text, x, baseline);
      ctx.restore();
      if (run.underline ?? element.underline) {
        ctx.save();
        ctx.strokeStyle = resolveColor(run.color ?? element.color, theme);
        ctx.lineWidth = Math.max(1, runSize * 0.045);
        ctx.beginPath();
        ctx.moveTo(x, baseline + Math.max(2, runSize * 0.08));
        ctx.lineTo(x + widths[index], baseline + Math.max(2, runSize * 0.08));
        ctx.stroke();
        ctx.restore();
      }
      x += widths[index];
    });
    cursor += line.lineHeight;
  }
  return true;
}

function drawText(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  if (drawRichText(ctx, element, theme)) return;
  const text = element.text ?? "";
  if (!text) return;
  const size = element.fontSize ?? 28;
  const weight = element.fontWeight ?? 400;
  let lineHeight = size * (element.lineHeight ?? 1.32);
  const insets = element.insets ?? { l: 4, t: 4, r: 4, b: 4 };
  // 中文竖排：PowerPoint 里常见“窄框 + 大字号”把每字挤成一行，这里按字竖排还原。
  const narrowVertical = !element.paragraphs && text.length >= 4 && !text.includes("\n")
    && element.w < size * 2.5 && element.h > size * 3.5;
  ctx.font = `${element.italic ? "italic " : ""}${weight} ${size}px ${element.fontFace || theme.font}`;
  ctx.fillStyle = resolveColor(element.color, theme);
  ctx.textBaseline = "alphabetic";
  const bullet = Boolean(element.bullet);
  const bulletGap = bullet ? size * 0.95 : 0;
  const lines: string[] = [];
  if (narrowVertical) {
    lines.push(...Array.from(text));
    lineHeight = Math.min(size * 1.2, Math.max(size * 0.9, (element.h - insets.t - insets.b) / lines.length));
  } else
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
  let y = element.y + insets.t + size;
  if (element.valign === "middle") y = element.y + (element.h - total) / 2 + size;
  if (element.valign === "bottom") y = element.y + element.h - insets.b - total + size;
  for (const line of lines) {
    let x = element.x + insets.l;
    if (element.align === "center") x = element.x + element.w / 2;
    if (element.align === "right") x = element.x + element.w - insets.r;
    ctx.textAlign = element.align === "center" ? "center" : element.align === "right" ? "right" : "left";
    const shadow = element.shadow === "strong" ? { blur: 12, offset: 4, alpha: 0.4 } : element.shadow === "soft" ? { blur: 6, offset: 2, alpha: 0.3 } : null;
    ctx.save();
    if (shadow) {
      ctx.shadowColor = `rgba(0,0,0,${shadow.alpha})`;
      ctx.shadowBlur = shadow.blur;
      ctx.shadowOffsetX = shadow.offset;
      ctx.shadowOffsetY = shadow.offset;
    }
    if (element.textStroke && (element.textStrokeWidth ?? 0) > 0) {
      ctx.strokeStyle = resolveColor(element.textStroke, theme);
      ctx.lineWidth = Math.max(0.4, element.textStrokeWidth ?? 1);
      ctx.strokeText(line, x, y);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    }
    ctx.fillText(line, x, y);
    ctx.restore();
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

function shapeFill(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme): string | CanvasGradient {
  const gradient = element.fillGradient;
  if (!gradient || gradient.stops.length < 2) return resolveColor(element.fill, theme);
  const angle = ((gradient.angle ?? 180) * Math.PI) / 180;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  const { x, y, w, h } = element;
  const length = Math.abs(w * dx) + Math.abs(h * dy);
  const paint = ctx.createLinearGradient(
    x + w / 2 - dx * length / 2, y + h / 2 - dy * length / 2,
    x + w / 2 + dx * length / 2, y + h / 2 + dy * length / 2,
  );
  [...gradient.stops].sort((a, b) => a.pos - b.pos).forEach((stop) => paint.addColorStop(Math.max(0, Math.min(1, stop.pos)), resolveColor(stop.color, theme)));
  return paint;
}

function drawShape(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  const fill = resolveColor(element.fill, theme);
  const stroke = resolveColor(element.stroke, theme);
  ctx.save();
  ctx.lineWidth = element.strokeWidth ?? 0;
  ctx.strokeStyle = stroke;
  ctx.fillStyle = shapeFill(ctx, element, theme);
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
  } else if (element.shape === "star") {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const outer = Math.min(Math.abs(w), Math.abs(h)) / 2;
    const inner = outer * 0.45;
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(angle) * radius;
      const py = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "pentagon") {
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const px = x + w / 2 + Math.cos(angle) * Math.abs(w / 2);
      const py = y + h / 2 + Math.sin(angle) * Math.abs(h / 2);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "hexagon") {
    ctx.beginPath();
    ctx.moveTo(x + w * 0.25, y);
    ctx.lineTo(x + w * 0.75, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w * 0.75, y + h);
    ctx.lineTo(x + w * 0.25, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "diamond") {
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w / 2, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "chevron") {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * 0.72, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w * 0.72, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x + w * 0.28, y + h / 2);
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    if (ctx.lineWidth > 0 && stroke !== "transparent") ctx.stroke();
  } else if (element.shape === "cylinder") {
    const rx = Math.abs(w / 2);
    const ry = Math.max(6, Math.abs(h) * 0.12);
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h - ry, rx, ry, 0, 0, Math.PI, false);
    ctx.lineTo(x, y + ry);
    ctx.ellipse(x + w / 2, y + ry, rx, ry, 0, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h - ry);
    ctx.closePath();
    if (fill !== "transparent" && fill !== "none") ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + ry, rx, ry, 0, 0, Math.PI * 2);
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
  const rawHeights = element.rowHeights && element.rowHeights.length === count ? element.rowHeights : null;
  const rowH = rawHeights
    ? (() => {
        const sum = rawHeights.reduce((total, value) => total + Math.max(1, value), 0);
        return rawHeights.map((value) => (element.h * Math.max(1, value)) / sum);
      })()
    : Array.from({ length: count }, () => rh);
  const rowY: number[] = [];
  let yCursor = element.y;
  rowH.forEach((value) => { rowY.push(yCursor); yCursor += value; });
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
  ctx.font = `${Math.round(element.fontWeight ?? 500)} ${element.fontSize ?? Math.max(11, Math.min(24, rh * 0.34))}px ${element.fontFace || theme.font}`;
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
      const y = rowY[row];
      const ch = rowH.slice(row, row + spanRows).reduce((sum, value) => sum + value, 0);
      const cellFill = element.cellFills?.[row]?.[col];
      if (cellFill) {
        ctx.fillStyle = cellFill;
        ctx.fillRect(x, y, cw, ch);
      } else if (row === 0 && element.fill === undefined) {
        ctx.fillStyle = theme.panel;
        ctx.fillRect(x, y, cw, ch);
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = theme.accent;
        ctx.fillRect(x, y, cw, ch);
        ctx.restore();
      } else if (row === 0 && element.fill === "transparent") {
        ctx.fillStyle = theme.panel;
        ctx.fillRect(x, y, cw, ch);
      } else {
        ctx.fillStyle = row === 0 ? resolveColor(element.fill ?? "soft", theme) : theme.panel;
        ctx.fillRect(x, y, cw, ch);
      }
      ctx.globalAlpha = element.tableBorder ? 1 : 0.55;
      ctx.strokeStyle = element.tableBorder?.color ?? resolveColor("text", theme);
      ctx.lineWidth = element.tableBorder ? Math.max(0.6, element.tableBorder.width * (96 / 72)) : 1;
      ctx.strokeRect(x, y, cw, ch);
      ctx.globalAlpha = 1;
      const cellColor = element.cellColors?.[row]?.[col];
      ctx.fillStyle = cellColor ?? (row === 0 ? resolveColor(element.color ?? "text", theme) : resolveColor(element.color ?? "text", theme));
      ctx.textAlign = element.align ?? "center";
      ctx.textBaseline = "middle";
      const value = rows[row]?.[col] ?? "";
      const tx = element.align === "left" ? x + 8 : element.align === "right" ? x + cw - 8 : x + cw / 2;
      ctx.fillText(value, tx, y + ch / 2, cw - 16);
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
  if (element.video) drawVideoBadge(ctx, element);
  if (element.audio) drawAudioBadge(ctx, element);
}

function drawAudioBadge(ctx: CanvasRenderingContext2D, element: SlideElement) {
  const size = Math.min(element.w, element.h) * 0.34;
  const cx = element.x + element.w / 2;
  const cy = element.y + element.h / 2;
  ctx.save();
  ctx.fillStyle = "rgba(16,18,24,.62)";
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${Math.round(size * 0.5)}px ${"sans-serif"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("♪", cx, cy + 1);
  ctx.restore();
}

function drawVideoBadge(ctx: CanvasRenderingContext2D, element: SlideElement) {
  const size = Math.min(element.w, element.h) * 0.28;
  const cx = element.x + element.w / 2;
  const cy = element.y + element.h / 2;
  ctx.save();
  ctx.fillStyle = "rgba(16,18,24,.62)";
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.94)";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.13, cy - size * 0.2);
  ctx.lineTo(cx + size * 0.24, cy);
  ctx.lineTo(cx - size * 0.13, cy + size * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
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

const CHART_COLORS = ["#E8590C", "#3B5BDB", "#0E9F6E", "#B02A37", "#7048E8", "#0B7285", "#D9480F", "#1098AD"];

function chartSpecOf(element: SlideElement) {
  return element.chart ?? { kind: "column", categories: ["一月", "二月", "三月", "四月"], series: [{ name: "系列 1", values: [32, 45, 38, 52] }], showLegend: true, showValues: false };
}

function drawChart(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  const spec = chartSpecOf(element);
  const { x, y, w, h } = element;
  ctx.save();
  ctx.fillStyle = theme.panel;
  ctx.strokeStyle = theme.decor;
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
  const pad = Math.max(10, Math.min(w, h) * 0.045);
  const titleH = element.text ? Math.min(42, h * 0.15) : 0;
  if (element.text) {
    ctx.fillStyle = theme.text;
    ctx.font = `700 ${Math.max(12, Math.min(20, w * 0.035))}px ${theme.titleFont}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(element.text, x + pad, y + pad + titleH / 2, w - pad * 2);
  }
  const legendH = spec.showLegend ? Math.min(30, h * 0.11) : 0;
  const plot = { x: x + pad + 32, y: y + pad + titleH, w: w - pad * 2 - 40, h: h - pad * 2 - titleH - 26 - legendH };
  if (plot.w <= 20 || plot.h <= 20) { ctx.restore(); return; }
  if (spec.kind === "pie" || spec.kind === "doughnut") {
    drawPieChart(ctx, spec, plot, theme, pad);
  } else if (spec.kind === "radar") {
    drawRadarChart(ctx, spec, plot, theme);
  } else {
    drawAxisChart(ctx, spec, plot, theme, pad);
  }
  if (spec.showLegend) {
    const items = spec.kind === "pie" || spec.kind === "doughnut" ? spec.categories : spec.series.map((item) => item.name);
    ctx.font = `400 11px ${theme.font}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    let lx = x + pad;
    const ly = y + h - pad - legendH / 2;
    for (let i = 0; i < items.length; i += 1) {
      const label = items[i] ?? "";
      ctx.fillStyle = CHART_COLORS[i % CHART_COLORS.length];
      ctx.fillRect(lx, ly - 4, 9, 9);
      ctx.fillStyle = theme.muted;
      const width = ctx.measureText(label).width;
      if (lx + 14 + width > x + w - pad) break;
      ctx.fillText(label, lx + 14, ly);
      lx += 14 + width + 16;
    }
  }
  ctx.restore();
}

function drawAxisChart(ctx: CanvasRenderingContext2D, spec: ReturnType<typeof chartSpecOf>, plot: { x: number; y: number; w: number; h: number }, theme: Theme, pad: number) {
  const values = spec.series.flatMap((item) => item.values).filter((value) => Number.isFinite(value));
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const span = Math.max(1, max - min);
  const yOf = (value: number) => plot.y + plot.h - ((value - min) / span) * plot.h;
  const lineCount = 4;
  ctx.font = `400 10px ${theme.font}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= lineCount; i += 1) {
    const gy = plot.y + (plot.h * i) / lineCount;
    ctx.strokeStyle = i === lineCount ? theme.decor : (i % 2 === 0 ? theme.decor : "rgba(0,0,0,0.04)");
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x, gy);
    ctx.lineTo(plot.x + plot.w, gy);
    ctx.stroke();
    const value = min + (span * (lineCount - i)) / lineCount;
    ctx.fillStyle = theme.muted;
    ctx.fillText(Math.round(value).toString(), plot.x - 6, gy);
  }
  const count = Math.max(1, spec.categories.length);
  const group = plot.w / count;
  const names = spec.series;
  if (spec.kind === "column") {
    const barW = Math.max(3, (group * 0.72) / Math.max(1, names.length));
    names.forEach((series, seriesIndex) => {
      spec.categories.forEach((_, categoryIndex) => {
        const value = series.values[categoryIndex] ?? 0;
        const left = plot.x + group * categoryIndex + (group - barW * names.length) / 2 + barW * seriesIndex;
        const top = yOf(Math.max(min, value));
        const height = Math.max(1, yOf(min) - top);
        ctx.fillStyle = CHART_COLORS[seriesIndex % CHART_COLORS.length];
        ctx.fillRect(left, top, Math.max(2, barW - 2), height);
        if (spec.showValues) {
          ctx.fillStyle = theme.muted;
          ctx.font = `400 9px ${theme.font}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText(String(value), left + barW / 2, top - 2);
        }
      });
    });
  } else if (spec.kind === "bar") {
    const rowH = plot.h / Math.max(1, names.length * count);
    names.forEach((series, seriesIndex) => {
      spec.categories.forEach((_, categoryIndex) => {
        const value = series.values[categoryIndex] ?? 0;
        const left = plot.x;
        const width = ((Math.max(min, value) - min) / span) * plot.w;
        const top = plot.y + (seriesIndex * count + categoryIndex) * rowH + rowH * 0.18;
        ctx.fillStyle = CHART_COLORS[seriesIndex % CHART_COLORS.length];
        ctx.fillRect(left, top, Math.max(1, width), Math.max(2, rowH * 0.64));
        if (spec.showValues) {
          ctx.fillStyle = theme.muted;
          ctx.font = `400 9px ${theme.font}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(String(value), left + width + 4, top + rowH * 0.32);
        }
      });
    });
  } else {
    names.forEach((series, seriesIndex) => {
      const color = CHART_COLORS[seriesIndex % CHART_COLORS.length];
      const points = spec.categories.map((_, index) => ({ x: plot.x + (group * index) + group / 2, y: yOf(series.values[index] ?? 0) }));
      if (spec.kind === "area") {
        ctx.beginPath();
        ctx.moveTo(points[0]?.x ?? plot.x, plot.y + plot.h);
        points.forEach((point) => ctx.lineTo(point.x, point.y));
        ctx.lineTo(points[points.length - 1]?.x ?? plot.x + plot.w, plot.y + plot.h);
        ctx.closePath();
        ctx.fillStyle = color + "33";
        ctx.fill();
      }
      ctx.beginPath();
      points.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      points.forEach((point, index) => {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        if (spec.showValues) {
          ctx.fillStyle = theme.muted;
          ctx.font = `400 9px ${theme.font}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText(String(series.values[index] ?? 0), point.x, point.y - 6);
        }
      });
    });
  }
  ctx.fillStyle = theme.muted;
  ctx.font = `400 10px ${theme.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  spec.categories.forEach((label, index) => {
    ctx.fillText(label, plot.x + group * index + group / 2, plot.y + plot.h + 8, Math.max(24, group - 4));
  });
}

function drawRadarChart(ctx: CanvasRenderingContext2D, spec: ReturnType<typeof chartSpecOf>, plot: { x: number; y: number; w: number; h: number }, theme: Theme) {
  const categories = spec.categories.length >= 3 ? spec.categories : [...spec.categories, ...Array.from({ length: 3 - spec.categories.length }, (_, index) => `项${index + 1}`)];
  const count = categories.length;
  const cx = plot.x + plot.w / 2;
  const cy = plot.y + plot.h / 2;
  const radius = Math.max(10, Math.min(plot.w, plot.h) / 2 - 16);
  const angleAt = (index: number) => -Math.PI / 2 + (Math.PI * 2 * index) / count;
  const max = Math.max(1, ...spec.series.flatMap((series) => series.values.map((value) => Math.abs(value))));
  ctx.strokeStyle = theme.decor;
  ctx.lineWidth = 1;
  for (let ring = 1; ring <= 4; ring += 1) {
    ctx.beginPath();
    for (let index = 0; index < count; index += 1) {
      const point = radius * ring / 4;
      const px = cx + Math.cos(angleAt(index)) * point;
      const py = cy + Math.sin(angleAt(index)) * point;
      if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  for (let index = 0; index < count; index += 1) {
    const px = cx + Math.cos(angleAt(index)) * radius;
    const py = cy + Math.sin(angleAt(index)) * radius;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.fillStyle = theme.muted;
    ctx.font = `400 10px ${theme.font}`;
    ctx.textAlign = Math.abs(Math.cos(angleAt(index))) < 0.2 ? "center" : Math.cos(angleAt(index)) > 0 ? "left" : "right";
    ctx.textBaseline = Math.sin(angleAt(index)) > 0.5 ? "top" : Math.sin(angleAt(index)) < -0.5 ? "bottom" : "middle";
    ctx.fillText(categories[index], cx + Math.cos(angleAt(index)) * (radius + 6), cy + Math.sin(angleAt(index)) * (radius + 6), Math.max(30, radius * 0.7));
  }
  spec.series.forEach((series, seriesIndex) => {
    const color = CHART_COLORS[seriesIndex % CHART_COLORS.length];
    const points = categories.map((_, index) => {
      const ratio = Math.min(1, Math.abs(series.values[index] ?? 0) / max);
      return { x: cx + Math.cos(angleAt(index)) * radius * ratio, y: cy + Math.sin(angleAt(index)) * radius * ratio, value: series.values[index] ?? 0 };
    });
    ctx.beginPath();
    points.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
    ctx.closePath();
    ctx.fillStyle = color + "2E";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    points.forEach((point) => {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (spec.showValues) {
        ctx.fillStyle = theme.muted;
        ctx.font = `400 9px ${theme.font}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(String(point.value), point.x, point.y - 4);
      }
    });
  });
}

function drawPieChart(ctx: CanvasRenderingContext2D, spec: ReturnType<typeof chartSpecOf>, plot: { x: number; y: number; w: number; h: number }, theme: Theme, pad: number) {
  const values = (spec.series[0]?.values ?? []).map((value) => Math.max(0, value));
  const total = values.reduce((sum, value) => sum + value, 0) || 1;
  const cx = plot.x + plot.w / 2;
  const cy = plot.y + plot.h / 2 + 2;
  const radius = Math.max(12, Math.min(plot.w, plot.h) / 2 - 8);
  let angle = -Math.PI / 2;
  values.forEach((value, index) => {
    const sweep = (value / total) * Math.PI * 2;
    if (sweep <= 0) return;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, angle, angle + sweep);
    ctx.closePath();
    ctx.fillStyle = CHART_COLORS[index % CHART_COLORS.length];
    ctx.fill();
    if (spec.showValues && value / total >= 0.06) {
      const mid = angle + sweep / 2;
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.max(10, Math.min(14, radius * 0.16))}px ${theme.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(value), cx + Math.cos(mid) * radius * 0.68, cy + Math.sin(mid) * radius * 0.68);
    }
    angle += sweep;
  });
  if (spec.kind === "doughnut") {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = theme.panel;
    ctx.fill();
    ctx.strokeStyle = theme.decor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawRaw(ctx: CanvasRenderingContext2D, element: SlideElement, theme: Theme) {
  if (element.type === "text") drawText(ctx, element, theme);
  else if (element.type === "shape") {
    drawShape(ctx, element, theme);
    if (element.text) drawText(ctx, { ...element, color: element.color ?? "text", valign: element.valign ?? "middle" }, theme);
  } else if (element.type === "image") drawImage(ctx, element);
  else if (element.type === "table") drawTable(ctx, element, theme);
  else if (element.type === "chart") drawChart(ctx, element, theme);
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
  const stops = slide.backgroundGradient?.stops;
  if (stops && stops.length >= 2) {
    const angle = ((slide.backgroundGradient?.angle ?? 180) * Math.PI) / 180;
    const dx = Math.sin(angle);
    const dy = -Math.cos(angle);
    const length = Math.abs(width * dx) + Math.abs(height * dy);
    const gradient = ctx.createLinearGradient(
      width / 2 - dx * length / 2, height / 2 - dy * length / 2,
      width / 2 + dx * length / 2, height / 2 + dy * length / 2,
    );
    [...stops].sort((a, b) => a.pos - b.pos).forEach((stop) => gradient.addColorStop(Math.max(0, Math.min(1, stop.pos)), resolveColor(stop.color, theme)));
    ctx.fillStyle = gradient;
  } else {
    ctx.fillStyle = resolveColor(slide.background ?? theme.bg, theme);
  }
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

