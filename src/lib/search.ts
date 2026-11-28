import type { Deck } from "./model";

export type SearchOptions = { caseSensitive?: boolean; includeNotes?: boolean };
export type TextMatch = {
  slide: number;
  elementId: string | null;
  field: "text" | "cell" | "notes";
  row?: number;
  col?: number;
  start: number;
  length: number;
  text: string;
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const matchesIn = (text: string, query: string, caseSensitive: boolean): number[] => {
  if (!query) return [];
  const haystack = caseSensitive ? text : text.toLocaleLowerCase();
  const needle = caseSensitive ? query : query.toLocaleLowerCase();
  const hits: number[] = [];
  let from = 0;
  while (from <= haystack.length) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) break;
    hits.push(at);
    from = at + Math.max(1, needle.length);
  }
  return hits;
};

export function findMatches(deck: Deck, query: string, options: SearchOptions = {}): TextMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const caseSensitive = options.caseSensitive === true;
  const includeNotes = options.includeNotes === true;
  const found: TextMatch[] = [];
  deck.slides.forEach((slide, slideIndex) => {
    slide.elements.forEach((element) => {
      if (element.type === "text" || element.type === "shape") {
        const text = element.text ?? "";
        for (const start of matchesIn(text, trimmed, caseSensitive)) {
          found.push({ slide: slideIndex, elementId: element.id, field: "text", start, length: trimmed.length, text });
        }
      }
      if (element.type === "table") {
        (element.rows ?? []).forEach((row, rowIndex) => {
          row.forEach((cell, colIndex) => {
            for (const start of matchesIn(cell, trimmed, caseSensitive)) {
              found.push({ slide: slideIndex, elementId: element.id, field: "cell", row: rowIndex, col: colIndex, start, length: trimmed.length, text: cell });
            }
          });
        });
      }
    });
    if (includeNotes) {
      for (const start of matchesIn(slide.notes ?? "", trimmed, caseSensitive)) {
        found.push({ slide: slideIndex, elementId: null, field: "notes", start, length: trimmed.length, text: slide.notes ?? "" });
      }
    }
  });
  return found;
}

const replaceAllText = (text: string, query: string, replacement: string, caseSensitive: boolean): { text: string; count: number } => {
  if (!query) return { text, count: 0 };
  const re = new RegExp(escapeRegExp(query), caseSensitive ? "g" : "gi");
  let count = 0;
  const next = text.replace(re, () => { count += 1; return replacement; });
  return { text: next, count };
};

export function replaceAll(deck: Deck, query: string, replacement: string, options: SearchOptions = {}): { deck: Deck; count: number } {
  const trimmed = query.trim();
  if (!trimmed) return { deck, count: 0 };
  const caseSensitive = options.caseSensitive === true;
  const includeNotes = options.includeNotes === true;
  let count = 0;
  const slides = deck.slides.map((slide) => {
    const elements = slide.elements.map((element) => {
      if (element.type === "text" || element.type === "shape") {
        const result = replaceAllText(element.text ?? "", trimmed, replacement, caseSensitive);
        count += result.count;
        return result.count ? { ...element, text: result.text } : element;
      }
      if (element.type === "table" && element.rows) {
        let changed = false;
        const rows = element.rows.map((row) => row.map((cell) => {
          const result = replaceAllText(cell, trimmed, replacement, caseSensitive);
          count += result.count;
          if (result.count) changed = true;
          return result.text;
        }));
        return changed ? { ...element, rows } : element;
      }
      return element;
    });
    if (includeNotes) {
      const result = replaceAllText(slide.notes, trimmed, replacement, caseSensitive);
      count += result.count;
      if (result.count) return { ...slide, notes: result.text, elements };
    }
    return { ...slide, elements };
  });
  return { deck: count ? { ...deck, slides } : deck, count };
}

export function replaceMatch(deck: Deck, match: TextMatch, replacement: string): Deck {
  const slides = deck.slides.map((slide, slideIndex) => {
    if (slideIndex !== match.slide) return slide;
    if (match.field === "notes") {
      return { ...slide, notes: slide.notes.slice(0, match.start) + replacement + slide.notes.slice(match.start + match.length) };
    }
    const elements = slide.elements.map((element) => {
      if (element.id !== match.elementId) return element;
      if (match.field === "text") {
        return { ...element, text: (element.text ?? "").slice(0, match.start) + replacement + (element.text ?? "").slice(match.start + match.length) };
      }
      if (match.field === "cell" && element.rows) {
        const rows = element.rows.map((row, rowIndex) => row.map((cell, colIndex) => {
          if (rowIndex !== match.row || colIndex !== match.col) return cell;
          return cell.slice(0, match.start) + replacement + cell.slice(match.start + match.length);
        }));
        return { ...element, rows };
      }
      return element;
    });
    return { ...slide, elements };
  });
  return { ...deck, slides };
}

export function tableSize(rows: string[][]): { rows: number; cols: number } {
  return { rows: rows.length, cols: Math.max(1, ...rows.map((row) => row.length)) };
}

export function resizeTable(rows: string[][], action: "row+" | "row-" | "col+" | "col-"): string[][] {
  const cols = Math.max(1, ...rows.map((row) => row.length));
  if (action === "row+") return [...rows, Array.from({ length: cols }, () => "")];
  if (action === "row-") return rows.length > 1 ? rows.slice(0, -1) : rows;
  if (action === "col+") return rows.map((row) => [...row, ""]);
  if (cols <= 1) return rows;
  return rows.map((row) => row.slice(0, -1));
}
