import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { CanvasStage } from "./components/CanvasStage";
import { FindPanel } from "./components/FindPanel";
import { Inspector } from "./components/Inspector";
import { Present } from "./components/Present";
import { Thumbnails } from "./components/Thumbnails";
import { Welcome } from "./components/Welcome";
import type { Deck, LayoutKind, Slide, SlideElement, ThemeId, TransitionKind } from "./lib/model";
import { THEMES, cloneDeck, cloneSlide, freshDeck, layoutSlide, themeOf, uid } from "./lib/model";
import { buildHandoutHtml, buildPdfHtml, buildPlaybackHtml } from "./lib/exportHtml";
import { deckToPptx, pptxToDeck } from "./lib/pptx";
import { findMatches, replaceAll, replaceMatch, resizeTable } from "./lib/search";
import type { SearchOptions, TextMatch } from "./lib/search";
import {
  closePresenter, exportPdf, loadRecent, pickExport, pickFolder, pickImage, pickPptx, pickSavePptx, readBytes,
  remember, titleFromPath, writeBytes, writeText,
} from "./lib/tauri";
import type { Recent } from "./lib/tauri";

type Screen = "welcome" | "editor";
type Busy = { label: string; detail?: string } | null;
type Toast = { text: string; tone: "ok" | "warn" | "error" } | null;

const shapeOptions: { shape: SlideElement["shape"]; label: string; glyph: string }[] = [
  { shape: "rect", label: "矩形", glyph: "▭" }, { shape: "roundRect", label: "圆角矩形", glyph: "▢" },
  { shape: "ellipse", label: "椭圆", glyph: "◯" }, { shape: "triangle", label: "三角形", glyph: "△" },
  { shape: "arrow", label: "箭头", glyph: "➜" }, { shape: "line", label: "线条", glyph: "—" },
];

const transitionOptions: { id: TransitionKind; label: string }[] = [
  { id: "fade", label: "淡入" }, { id: "push", label: "推进" }, { id: "wipe", label: "擦除" },
  { id: "reveal", label: "揭开" }, { id: "none", label: "无切换" },
];

function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    back: <><path d="M12 3 5 8l7 5" /><path d="M5 8h7" /></>,
    undo: <><path d="M6 9 3 6l3-3" /><path d="M3 6h8a4 4 0 0 1 0 8H8" /></>,
    redo: <><path d="M10 9l3-3-3-3" /><path d="M13 6H5a4 4 0 0 0 0 8h3" /></>,
    text: <><path d="M3 4h10M8 4v9M6 13h4" /></>,
    shape: <><rect x="2.5" y="2.5" width="7" height="7" rx="1" /><circle cx="11" cy="11" r="3.2" /></>,
    image: <><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="m2.5 10 3.5-3 3 3 2-2 3 3.5" /><circle cx="5.5" cy="6" r="1" /></>,
    table: <><rect x="2" y="3" width="12" height="10" rx="1" /><path d="M2 7h12M7 7v6M11 7v6" /></>,
    layout: <><rect x="2" y="3" width="12" height="10" rx="1" /><path d="M2 6h12M7 6v7" /></>,
    theme: <><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5a5.5 5.5 0 0 1 0 11" /><circle cx="10.5" cy="5.5" r=".8" /><circle cx="10.5" cy="10.5" r=".8" /></>,
    transition: <><path d="M2 8h12M10 4l4 4-4 4" /></>,
    play: <><path d="M5 3.5 13 8 5 12.5Z" /></>,
    speaker: <><rect x="2" y="3" width="12" height="8" rx="1" /><path d="M5 14h6M8 11v3" /></>,
    save: <><path d="M3 3h8l2 2v8H3z" /><path d="M5 3v4h6V3M5 13v-4h6v4" /></>,
    export: <><path d="M8 12V3M5 6l3-3 3 3" /><path d="M3 10v3h10v-3" /></>,
    plus: <><path d="M8 3v10M3 8h10" /></>,
    notes: <><path d="M3 4h10M3 8h10M3 12h6" /></>,
    search: <><circle cx="7" cy="7" r="4" /><path d="m10 10 4 4" /></>,
    close: <><path d="m4 4 8 8M12 4 4 12" /></>,
  };
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} className="icon" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? <circle cx="8" cy="8" r="4" />}
    </svg>
  );
}

function dataUrlBytes(dataUrl: string): Uint8Array {
  const raw = atob(dataUrl.split(",")[1] ?? "");
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

function bytesDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  return `data:${mime};base64,${btoa(binary)}`;
}

function imageMime(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

function joinPath(folder: string, file: string): string {
  return `${folder.replace(/[\\/]+$/, "")}\\${file}`;
}

function probeImage(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth || 1, height: image.naturalHeight || 1 });
    image.onerror = () => resolve({ width: 1, height: 1 });
    image.src = src;
  });
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("welcome");
  const [deck, setDeck] = useState<Deck>(() => freshDeck());
  const deckRef = useRef(deck);
  const [path, setPath] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [index, setIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recents, setRecents] = useState<Recent[]>(() => loadRecent());
  const [notesOpen, setNotesOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [present, setPresent] = useState<{ start: number } | null>(null);
  const [presenterLabel, setPresenterLabel] = useState<string | null>(null);
  const presenterWindowRef = useRef<WebviewWindow | null>(null);
  const presenterSeq = useRef(0);
  const [zoom, setZoom] = useState(0.6);
  const [historyTick, setHistoryTick] = useState(0);
  const past = useRef<Deck[]>([]);
  const future = useRef<Deck[]>([]);
  const lastHistory = useRef({ key: "", at: 0 });
  const toastTimer = useRef<number | null>(null);

  const setDeckNow = (next: Deck) => { deckRef.current = next; setDeck(next); };
  const notify = (text: string, tone: "ok" | "warn" | "error" = "ok") => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  };

  const pushHistory = (key = "change") => {
    const now = performance.now();
    if (key === lastHistory.current.key && now - lastHistory.current.at < 900) {
      lastHistory.current.at = now;
      return;
    }
    past.current = [...past.current.slice(-49), cloneDeck(deckRef.current)];
    future.current = [];
    lastHistory.current = { key, at: now };
    setHistoryTick((value) => value + 1);
  };

  const updateDeck = (updater: (current: Deck) => Deck, key?: string) => {
    if (key) pushHistory(key);
    const next = updater(deckRef.current);
    setDeckNow(next);
    setDirty(true);
  };

  const updateSlide = (updater: (slide: Slide) => Slide, key?: string) => {
    const slideId = deckRef.current.slides[index]?.id;
    if (!slideId) return;
    updateDeck((current) => ({
      ...current,
      slides: current.slides.map((slide) => (slide.id === slideId ? updater(slide) : slide)),
    }), key);
  };

  const undo = () => {
    const previous = past.current.pop();
    if (!previous) return;
    future.current = [...future.current, cloneDeck(deckRef.current)];
    setDeckNow(previous);
    setIndex((value) => Math.min(value, previous.slides.length - 1));
    setDirty(true);
    setSelectedId(null); setEditingId(null);
    setHistoryTick((value) => value + 1);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current = [...past.current, cloneDeck(deckRef.current)];
    setDeckNow(next);
    setIndex((value) => Math.min(value, next.slides.length - 1));
    setDirty(true);
    setSelectedId(null); setEditingId(null);
    setHistoryTick((value) => value + 1);
  };

  const rememberCurrent = (deckValue: Deck, filePath: string) => {
    setRecents(remember(deckValue.title, filePath, deckValue.slides.length, deckValue.theme));
  };

  const savePptxTo = useCallback(async (filePath: string, options?: { silent?: boolean }) => {
    const target = /\.pptx$/i.test(filePath) ? filePath : `${filePath}.pptx`;
    const silent = options?.silent === true;
    const snapshot = deckRef.current;
    if (!silent) setBusy({ label: "正在写入 .pptx", detail: "保留标准格式，附加 Lanterna 原生数据" });
    try {
      const bytes = await deckToPptx(snapshot);
      await writeBytes(target, bytes);
      setPath(target);
      if (deckRef.current === snapshot) setDirty(false);
      rememberCurrent(snapshot, target);
      if (!silent) notify(`已保存 ${Math.round(bytes.length / 1024)} KB`);
      return true;
    } catch (error) {
      if (!silent) notify(`保存失败：${String(error)}`, "error");
      return false;
    } finally { if (!silent) setBusy(null); }
  }, []);

  const save = async (): Promise<boolean> => {
    if (path) return savePptxTo(path);
    const target = await pickSavePptx(deckRef.current.title);
    if (!target) return false;
    return savePptxTo(target);
  };

  const saveAs = async (): Promise<boolean> => {
    const target = await pickSavePptx(deckRef.current.title);
    if (!target) return false;
    return savePptxTo(target);
  };

  const openFrom = useCallback(async (filePath: string) => {
    setBusy({ label: "正在打开 .pptx", detail: titleFromPath(filePath) });
    try {
      const bytes = await readBytes(filePath);
      const result = await pptxToDeck(bytes, titleFromPath(filePath));
      deckRef.current = result.deck;
      setDeck(result.deck);
      setPath(filePath);
      setScreen("editor");
      setIndex(0); setSelectedId(null); setEditingId(null); setDirty(false);
      past.current = []; future.current = []; setHistoryTick((value) => value + 1);
      rememberCurrent(result.deck, filePath);
      if (result.warnings.length) notify(result.warnings.join("；"), "warn");
      else notify(result.native ? "已打开 Lanterna 原生演示" : "已导入演示");
    } catch (error) {
      notify(`打开失败：${String(error)}`, "error");
    } finally { setBusy(null); }
  }, []);

  const open = async () => {
    const target = await pickPptx();
    if (target) await openFrom(target);
  };

  const newDeck = (themeId?: string) => {
    const next = freshDeck();
    if (themeId) next.theme = themeId as ThemeId;
    next.slides = ["title", "content", "two"].map((layout) => layoutSlide(layout as LayoutKind, next.theme));
    deckRef.current = next;
    setDeck(next);
    setPath(null);
    setScreen("editor");
    setIndex(0); setSelectedId(null); setEditingId(null); setDirty(false);
    past.current = []; future.current = []; setHistoryTick((value) => value + 1);
  };

  useEffect(() => {
    if (screen !== "editor" || !path || !dirty || present || busy) return;
    let idle: number | undefined;
    const timer = window.setTimeout(() => {
      const run = () => { void savePptxTo(path, { silent: true }); };
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(run, { timeout: 1500 });
      else run();
    }, 4000);
    return () => {
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [deck, dirty, path, screen, present, busy, savePptxTo]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (present) return;
      const target = event.target as HTMLElement;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (event.shiftKey) void saveAs(); else void save();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") { event.preventDefault(); void open(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") { event.preventDefault(); newDeck(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        if (screen === "editor") setFindOpen(true);
        return;
      }
      if (event.key === "F5") {
        event.preventDefault();
        if (screen === "editor") setPresent({ start: event.shiftKey ? index : 0 });
        return;
      }
      if (typing) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedId) { event.preventDefault(); deleteSelected(); }
      }
      if (event.key === "Escape") { setSelectedId(null); setEditingId(null); setMenu(null); setFindOpen(false); }
      if (event.key === "t" || event.key === "T") { event.preventDefault(); addText(); }
      if (selectedId && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        const amount = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0;
        const dy = event.key === "ArrowUp" ? -amount : event.key === "ArrowDown" ? amount : 0;
        updateSlide((slide) => ({ ...slide, elements: slide.elements.map((element) => element.id === selectedId ? { ...element, x: element.x + dx, y: element.y + dy } : element) }), `nudge:${selectedId}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [present, screen, selectedId, index, path, dirty]);

  const slide = deck.slides[index] ?? deck.slides[0];
  const selected = slide?.elements.find((element) => element.id === selectedId) ?? null;
  const theme = themeOf(deck);
  const canUndo = past.current.length > 0;
  const canRedo = future.current.length > 0;

  const patchElement = (id: string, patch: Partial<SlideElement>, _commit = true) => {
    if (Object.keys(patch).length === 0) return;
    updateSlide((current) => ({ ...current, elements: current.elements.map((element) => element.id === id ? { ...element, ...patch } : element) }), `element:${id}:${Object.keys(patch).join(",")}`);
  };

  const patchSlide = (patch: Partial<Slide>, _commit = true) => {
    if (Object.keys(patch).length === 0 || !slide) return;
    updateSlide((current) => ({ ...current, ...patch }), `slide:${slide.id}:${Object.keys(patch).join(",")}`);
  };

  const patchDeck = (patch: Partial<Deck>, key = "deck") => {
    if (Object.keys(patch).length === 0) return;
    updateDeck((current) => ({ ...current, ...patch }), `${key}:${Object.keys(patch).join(",")}`);
  };

  const setAspect = (width: number, height = 720) => {
    if (width === deckRef.current.width && height === deckRef.current.height) return;
    pushHistory("aspect");
    updateDeck((current) => {
      const scaleX = width / current.width;
      return {
        ...current, width, height,
        slides: current.slides.map((item) => ({
          ...item,
          elements: item.elements.map((element) => ({
            ...element,
            x: Math.round(element.x * scaleX * 10) / 10,
            w: Math.round(element.w * scaleX * 10) / 10,
            ...(element.fontSize ? { fontSize: Math.round(element.fontSize * scaleX * 10) / 10 } : {}),
          })),
        })),
      };
    });
    setSelectedId(null); setEditingId(null);
  };

  const alignSelected = (where: "left" | "centerH" | "right" | "top" | "middle" | "bottom") => {
    if (!selected) return;
    pushHistory("align");
    updateSlide((current) => ({
      ...current,
      elements: current.elements.map((element) => {
        if (element.id !== selected.id) return element;
        const width = deckRef.current.width;
        const height = deckRef.current.height;
        if (where === "left") return { ...element, x: 0 };
        if (where === "centerH") return { ...element, x: Math.round((width - element.w) / 2) };
        if (where === "right") return { ...element, x: Math.round(width - element.w) };
        if (where === "top") return { ...element, y: 0 };
        if (where === "middle") return { ...element, y: Math.round((height - element.h) / 2) };
        return { ...element, y: Math.round(height - element.h) };
      }),
    }));
  };

  const layerSelectedTo = (edge: "front" | "back") => {
    if (!selected) return;
    pushHistory("layer-edge");
    updateSlide((current) => {
      const elements = [...current.elements];
      const at = elements.findIndex((element) => element.id === selected.id);
      if (at < 0) return current;
      const [item] = elements.splice(at, 1);
      if (edge === "front") elements.push(item); else elements.unshift(item);
      return { ...current, elements };
    });
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    pushHistory("delete");
    updateSlide((current) => ({ ...current, elements: current.elements.filter((element) => element.id !== selectedId) }));
    setSelectedId(null);
  };

  const duplicateSelected = () => {
    if (!selected) return;
    pushHistory("duplicate");
    const copy = { ...selected, id: uid("el"), x: selected.x + 24, y: selected.y + 24 };
    updateSlide((current) => ({ ...current, elements: [...current.elements, copy] }));
    setSelectedId(copy.id);
  };

  const layerSelected = (direction: -1 | 1) => {
    if (!selected) return;
    pushHistory("layer");
    updateSlide((current) => {
      const elements = [...current.elements];
      const at = elements.findIndex((element) => element.id === selected.id);
      const to = at + direction;
      if (to < 0 || to >= elements.length) return current;
      [elements[at], elements[to]] = [elements[to], elements[at]];
      return { ...current, elements };
    });
  };

  const addText = () => {
    pushHistory("add-text");
    const element: SlideElement = {
      id: uid("el"), type: "text", x: 240, y: 250, w: 800, h: 140, text: "双击输入文字",
      fontSize: 40, fontWeight: 600, color: "text", align: "left", valign: "top", placeholder: "双击输入文字",
    };
    updateSlide((current) => ({ ...current, elements: [...current.elements, element] }));
    setSelectedId(element.id);
    setMenu(null);
    return element;
  };

  const addShape = (shape: SlideElement["shape"]) => {
    pushHistory("add-shape");
    const element: SlideElement = {
      id: uid("el"), type: "shape", x: 420, y: 260, w: 360, h: 220, shape,
      fill: "soft", stroke: "accent", strokeWidth: shape === "line" ? 3 : 1,
    };
    updateSlide((current) => ({ ...current, elements: [...current.elements, element] }));
    setSelectedId(element.id);
    setMenu(null);
    return element;
  };

  const addTable = () => {
    pushHistory("add-table");
    const element: SlideElement = {
      id: uid("el"), type: "table", x: 220, y: 220, w: 840, h: 300, rows: [
        ["项目", "说明", "状态"], ["画布", "吸附与对齐", "完成"], ["导出", "PDF / PNG / HTML", "完成"],
      ], fill: "soft",
    };
    updateSlide((current) => ({ ...current, elements: [...current.elements, element] }));
    setSelectedId(element.id);
    setMenu(null);
    return element;
  };

  const addImagePath = async (file: string, x = 320, y = 190, w = 640, h = 360) => {
    const bytes = await readBytes(file);
    const src = bytesDataUrl(bytes, imageMime(file));
    const natural = await probeImage(src);
    const element: SlideElement = {
      id: uid("el"), type: "image", x, y, w, h, src,
      naturalW: natural.width, naturalH: natural.height,
    };
    pushHistory("add-image");
    updateSlide((current) => ({ ...current, elements: [...current.elements, element] }));
    setSelectedId(element.id);
    return element.id;
  };

  const insertImage = async (replaceId?: string) => {
    const file = await pickImage();
    if (!file) return;
    const bytes = await readBytes(file);
    const src = bytesDataUrl(bytes, imageMime(file));
    const probe = new Image();
    await new Promise<void>((resolve) => { probe.onload = () => resolve(); probe.onerror = () => resolve(); probe.src = src; });
    const maxW = 640, maxH = 440;
    const ratio = probe.naturalWidth && probe.naturalHeight ? probe.naturalWidth / probe.naturalHeight : 16 / 9;
    let w = maxW, h = maxW / ratio;
    if (h > maxH) { h = maxH; w = h * ratio; }
    if (replaceId) {
      patchElement(replaceId, { src, w: Math.round(w), h: Math.round(h), naturalW: probe.naturalWidth || undefined, naturalH: probe.naturalHeight || undefined }, true);
    } else {
      pushHistory("add-image");
      const element: SlideElement = { id: uid("el"), type: "image", x: Math.round((deckRef.current.width - w) / 2), y: Math.round((deckRef.current.height - h) / 2), w: Math.round(w), h: Math.round(h), src, naturalW: probe.naturalWidth || undefined, naturalH: probe.naturalHeight || undefined };
      updateSlide((current) => ({ ...current, elements: [...current.elements, element] }));
      setSelectedId(element.id);
    }
    setMenu(null);
  };

  const fitImage = (id: string, fit: "stretch" | "cover") => {
    patchElement(id, { fit }, true);
  };

  const cropImage = async (id: string, ratio: "16:9" | "4:3" | "1:1" | "source") => {
    const element = slide?.elements.find((item) => item.id === id);
    if (!element?.src) return;
    let naturalW = element.naturalW ?? 0;
    let naturalH = element.naturalH ?? 0;
    if (!naturalW || !naturalH) {
      const size = await probeImage(element.src);
      naturalW = size.width;
      naturalH = size.height;
    }
    const target = ratio === "source" ? naturalW / naturalH : ratio === "16:9" ? 16 / 9 : ratio === "4:3" ? 4 / 3 : 1;
    const maxW = Math.max(80, deckRef.current.width - 80);
    const maxH = Math.max(80, deckRef.current.height - 80);
    let w = element.w;
    let h = w / target;
    if (h > maxH) { h = maxH; w = h * target; }
    if (w > maxW) { w = maxW; h = w / target; }
    w = Math.round(w);
    h = Math.round(h);
    const cx = element.x + element.w / 2;
    const cy = element.y + element.h / 2;
    const x = Math.max(0, Math.min(deckRef.current.width - w, Math.round(cx - w / 2)));
    const y = Math.max(0, Math.min(deckRef.current.height - h, Math.round(cy - h / 2)));
    patchElement(id, { x, y, w, h, fit: "cover", naturalW, naturalH }, true);
  };

  const resizeTableElement = (id: string, action: "row+" | "row-" | "col+" | "col-") => {
    const element = slide?.elements.find((item) => item.id === id);
    if (!element?.rows) return;
    patchElement(id, { rows: resizeTable(element.rows, action) }, true);
  };

  const searchDeck = (query: string, options: SearchOptions = {}) => findMatches(deckRef.current, query, options);

  const replaceAllInDeck = (query: string, replacement: string, options: SearchOptions = {}) => {
    const hits = findMatches(deckRef.current, query, options);
    if (!hits.length) return 0;
    pushHistory("replace-all");
    const result = replaceAll(deckRef.current, query, replacement, options);
    updateDeck(() => result.deck);
    notify(`已替换 ${result.count} 处`);
    return result.count;
  };

  const replaceOneInDeck = (match: TextMatch, replacement: string) => {
    pushHistory("replace-one");
    updateDeck((current) => replaceMatch(current, match, replacement));
    notify("已替换当前一处");
  };

  const goToMatch = (atSlide: number, elementId: string | null) => {
    setIndex(Math.max(0, Math.min(atSlide, deckRef.current.slides.length - 1)));
    setSelectedId(elementId);
    setEditingId(null);
  };

  const addSlide = () => {
    pushHistory("add-slide");
    const next = layoutSlide("content", deck.theme, deck.width);
    const at = index + 1;
    updateDeck((current) => ({ ...current, slides: [...current.slides.slice(0, at), next, ...current.slides.slice(at)] }));
    setIndex(at); setSelectedId(null);
  };

  const duplicateSlide = (at: number) => {
    pushHistory("duplicate-slide");
    const copy = cloneSlide(deck.slides[at]);
    copy.id = uid("slide");
    copy.elements = copy.elements.map((element) => ({ ...element, id: uid("el") }));
    updateDeck((current) => ({ ...current, slides: [...current.slides.slice(0, at + 1), copy, ...current.slides.slice(at + 1)] }));
    setIndex(at + 1); setSelectedId(null);
  };

  const deleteSlide = (at: number) => {
    if (deck.slides.length <= 1) { notify("至少保留一页", "warn"); return; }
    pushHistory("delete-slide");
    updateDeck((current) => ({ ...current, slides: current.slides.filter((_, slideIndex) => slideIndex !== at) }));
    setIndex(Math.max(0, Math.min(index, deck.slides.length - 2)));
    setSelectedId(null);
  };

  const reorderSlides = (from: number, to: number) => {
    pushHistory("reorder");
    updateDeck((current) => {
      const slides = [...current.slides];
      const [moved] = slides.splice(from, 1);
      slides.splice(to, 0, moved);
      return { ...current, slides };
    });
    setIndex(to);
  };

  const applyLayout = (layout: LayoutKind) => {
    pushHistory("layout");
    const fresh = layoutSlide(layout, deck.theme, deck.width);
    updateSlide((current) => ({ ...current, layout, elements: fresh.elements }));
    setSelectedId(null);
    setMenu(null);
  };

  const applyTheme = (themeId: ThemeId) => {
    pushHistory("theme");
    updateDeck((current) => ({ ...current, theme: themeId, slides: current.slides.map((item) => ({ ...item, background: undefined })) }));
    setMenu(null);
  };

  const exportPptx = async () => {
    const target = await pickExport(deck.title, "pptx", "演示文稿");
    if (!target) return;
    setBusy({ label: "正在导出 .pptx" });
    try { const bytes = await deckToPptx(deckRef.current); await writeBytes(target, bytes); notify("PPTX 已导出"); }
    catch (error) { notify(`导出失败：${String(error)}`, "error"); }
    finally { setBusy(null); }
  };

  const exportPresentationPdf = async (includeNotes: boolean) => {
    const target = await pickExport(deck.title, "pdf", "PDF");
    if (!target) return;
    setBusy({ label: includeNotes ? "正在排版 PDF（含备注）" : "正在排版 PDF", detail: "逐页渲染为矢量友好的页面图" });
    try {
      const html = buildPdfHtml(deckRef.current, includeNotes);
      await exportPdf(html, target);
      notify(includeNotes ? "PDF（含备注）已导出" : "PDF 已导出");
    } catch (error) { notify(`PDF 导出失败：${String(error)}`, "error"); }
    finally { setBusy(null); }
  };

  const exportHandout = async (perSheet: 2 | 4 | 6) => {
    const target = await pickExport(`${deck.title}-讲义-${perSheet}页`, "pdf", "PDF");
    if (!target) return;
    setBusy({ label: "正在排版讲义", detail: `${perSheet} 页一张，A4 横向` });
    try {
      await exportPdf(buildHandoutHtml(deckRef.current, perSheet), target);
      notify(`讲义 PDF 已导出（${perSheet} 页/张）`);
    } catch (error) { notify(`讲义导出失败：${String(error)}`, "error"); }
    finally { setBusy(null); }
  };

  const exportPngs = async () => {
    const folder = await pickFolder();
    if (!folder) return;
    setBusy({ label: "正在导出 PNG", detail: "每页一张 1.5 倍图" });
    try {
      const value = deckRef.current;
      for (let at = 0; at < value.slides.length; at += 1) {
        setBusy({ label: "正在导出 PNG", detail: `第 ${at + 1} / ${value.slides.length} 页` });
        const dataUrl = (await import("./lib/render")).slideDataUrl(value, at, 1.5);
        await writeBytes(joinPath(folder, `slide-${String(at + 1).padStart(2, "0")}.png`), dataUrlBytes(dataUrl));
      }
      notify(`已导出 ${value.slides.length} 张 PNG`);
    } catch (error) { notify(`PNG 导出失败：${String(error)}`, "error"); }
    finally { setBusy(null); }
  };

  const exportHtml = async () => {
    const target = await pickExport(deck.title, "html", "HTML 放映包");
    if (!target) return;
    setBusy({ label: "正在生成 HTML 放映包" });
    try { const html = buildPlaybackHtml(deckRef.current); await writeText(target, html); notify("HTML 放映包已导出"); }
    catch (error) { notify(`HTML 导出失败：${String(error)}`, "error"); }
    finally { setBusy(null); }
  };

  const openPresenterView = async () => {
    try {
      const current = presenterWindowRef.current;
      if (current) {
        const visible = await current.isVisible().catch(() => false);
        if (visible) {
          await current.show().catch(() => undefined);
          await current.setFocus().catch(() => undefined);
          return;
        }
        presenterWindowRef.current = null;
        setPresenterLabel(null);
      }
      presenterSeq.current += 1;
      const label = `presenter-${presenterSeq.current}`;
      const window = new WebviewWindow(label, {
        url: "presenter.html",
        title: "Lanterna · 讲者视图",
        width: 940,
        height: 720,
        minWidth: 760,
        minHeight: 560,
        center: true,
      });
      presenterWindowRef.current = window;
      setPresenterLabel(label);
      window.once("tauri://error", (event) => {
        presenterWindowRef.current = null;
        setPresenterLabel(null);
        notify(`讲者视图打开失败：${String(event.payload)}`, "warn");
      });
      window.once("tauri://destroyed", () => {
        if (presenterWindowRef.current === window) {
          presenterWindowRef.current = null;
          setPresenterLabel(null);
        }
      });
    } catch (error) {
      notify(`讲者视图打开失败：${String(error)}`, "warn");
    }
  };

  const startPresent = (start: number) => {
    setPresent({ start });
    openPresenterView();
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const endPresent = () => {
    setPresent(null);
    const window = presenterWindowRef.current;
    const label = window?.label;
    presenterWindowRef.current = null;
    setPresenterLabel(null);
    if (label) void closePresenter(label).catch(() => undefined);
    document.exitFullscreen?.().catch(() => undefined);
  };

  useEffect(() => {
    (window as unknown as { __lanterna: unknown }).__lanterna = {
      version: "1.3.0",
      getState: () => ({
        screen, path, dirty, index, selectedId, presenting: !!present, findOpen,
        deck: JSON.parse(JSON.stringify(deckRef.current)),
        canUndo: past.current.length, canRedo: future.current.length,
        slideCount: deckRef.current.slides.length,
      }),
      getDeck: () => JSON.parse(JSON.stringify(deckRef.current)),
      newDeck: (theme?: string) => newDeck(theme),
      open: (file: string) => openFrom(file),
      save: (file?: string) => file ? savePptxTo(file) : save(),
      saveAs: () => saveAs(),
      undo, redo,
      go: (at: number) => { setIndex(Math.max(0, Math.min(at, deckRef.current.slides.length - 1))); setSelectedId(null); setEditingId(null); },
      select: (id: string | null) => setSelectedId(id),
      addText, addShape: (shape: SlideElement["shape"]) => addShape(shape), addTable,
      addImageFile: (file: string, x?: number, y?: number, w?: number, h?: number) => addImagePath(file, x, y, w, h),
      addSlide, duplicateSlide, deleteSlide,
      setText: (id: string, text: string) => patchElement(id, { text }),
      patch: (id: string, patch: Partial<SlideElement>) => patchElement(id, patch),
      setAnimation: (id: string, kind: "fade" | "fly" | "zoom" | "none", delay = 0, duration = 350) =>
        patchElement(id, { animation: kind === "none" ? undefined : { kind, delay, duration, order: 0 } }),
      setTitle: (title: string) => updateDeck((current) => ({ ...current, title }), "title"),
      setAspect: (width: number, height = 720) => setAspect(width, height),
      setRotation: (id: string, degrees: number) => patchElement(id, { rotation: Math.max(-180, Math.min(180, degrees)) }),
      setBox: (id: string, box: { x?: number; y?: number; w?: number; h?: number }) => patchElement(id, box),
      setTextStyle: (id: string, style: { italic?: boolean; underline?: boolean; strike?: boolean }) => patchElement(id, style),
      setImageFit: (id: string, fit: "stretch" | "cover") => fitImage(id, fit),
      cropImage: (id: string, ratio: "16:9" | "4:3" | "1:1" | "source") => cropImage(id, ratio),
      resizeTable: (id: string, action: "row+" | "row-" | "col+" | "col-") => resizeTableElement(id, action),
      search: (query: string, options?: SearchOptions) => searchDeck(query, options),
      replaceAll: (query: string, replacement: string, options?: SearchOptions) => replaceAllInDeck(query, replacement, options),
      replaceMatch: (match: TextMatch, replacement: string) => replaceOneInDeck(match, replacement),
      openFind: (open = true) => setFindOpen(open),
      goTo: (at: number, elementId: string | null = null) => goToMatch(at, elementId),
      setChrome: (patch: { showSlideNumber?: boolean; footer?: string }) => patchDeck(patch, "chrome"),
      align: (where: "left" | "centerH" | "right" | "top" | "middle" | "bottom") => alignSelected(where),
      layerEdge: (edge: "front" | "back") => layerSelectedTo(edge),
      setBackground: (color?: string) => patchSlide({ background: color }),
      setNotes: (text: string) => patchSlide({ notes: text }),
      setTransition: (transition: TransitionKind) => patchSlide({ transition }),
      setTheme: (themeId: ThemeId) => applyTheme(themeId),
      applyLayout,
      present: (at = 0) => startPresent(at),
      exitPresent: endPresent,
      closePresenter: () => {
        const label = presenterWindowRef.current?.label;
        presenterWindowRef.current = null;
        setPresenterLabel(null);
        return label ? closePresenter(label) : Promise.resolve();
      },
      exportPptx: (file: string) => deckToPptx(deckRef.current).then((bytes) => writeBytes(file, bytes)),
      exportPdf: (file: string, notes = false) => exportPdf(buildPdfHtml(deckRef.current, notes), file),
      exportHandout: (file: string, perSheet: 2 | 4 | 6 = 4) => exportPdf(buildHandoutHtml(deckRef.current, perSheet), file),
      exportHtml: (file: string) => writeText(file, buildPlaybackHtml(deckRef.current)),
      exportPng: async (folder: string) => {
        const value = deckRef.current;
        for (let at = 0; at < value.slides.length; at += 1) {
          const dataUrl = (await import("./lib/render")).slideDataUrl(value, at, 1.5);
          await writeBytes(joinPath(folder, `slide-${String(at + 1).padStart(2, "0")}.png`), dataUrlBytes(dataUrl));
        }
        return value.slides.length;
      },
      removeRecent: (file: string) => {
        const next = loadRecent().filter((item) => item.path !== file);
        localStorage.setItem("lanterna:recents", JSON.stringify(next));
        setRecents(next);
      },
    };
  }, [screen, path, dirty, index, selectedId, present, deck, historyTick, findOpen]);

  if (present && deck.slides[present.start]) {
    return <Present deck={deck} start={present.start} presenterLabel={presenterLabel} onClose={endPresent} onShowPresenter={openPresenterView} />;
  }

  if (screen === "welcome") {
    return (
      <>
        <Welcome
          recents={recents}
          onNew={(theme) => newDeck(theme)}
          onOpen={() => void open()}
          onOpenRecent={(file) => void openFrom(file)}
          onRemoveRecent={(file) => {
            const next = recents.filter((item) => item.path !== file);
            localStorage.setItem("lanterna:recents", JSON.stringify(next));
            setRecents(next);
          }}
        />
        {busy && <BusyOverlay busy={busy} />}
        {toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}
      </>
    );
  }

  return (
    <div className="editor" onClick={() => menu && setMenu(null)}>
      <header className="topbar">
        <div className="topbar-left">
          <button className="icon-button back" title="返回欢迎页" onClick={(event) => { event.stopPropagation(); setScreen("welcome"); }}><Icon name="back" size={17} /></button>
          <div className="brand small">
            <span className="brand-mark"><i /><i /></span>
            <span className="brand-name">Lanterna</span>
          </div>
          <div className="doc-title">
            <input
              value={deck.title}
              onChange={(event) => updateDeck((current) => ({ ...current, title: event.target.value }), "title")}
              aria-label="演示标题"
            />
            <span className={`save-state${dirty ? " dirty" : ""}`}>{dirty ? "未保存" : path ? "已自动保存" : "尚未保存"}</span>
          </div>
        </div>
        <div className="topbar-center">
          <button className="tb-icon" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={(event) => { event.stopPropagation(); undo(); }}><Icon name="undo" /></button>
          <button className="tb-icon" title="重做 Ctrl+Y" disabled={!canRedo} onClick={(event) => { event.stopPropagation(); redo(); }}><Icon name="redo" /></button>
          <span className="tb-divider" />
          <button className="tb-action" title="插入文本框 T" onClick={(event) => { event.stopPropagation(); addText(); }}><Icon name="text" />文字</button>
          <div className="menu-wrap">
            <button className="tb-action" title="插入形状" onClick={(event) => { event.stopPropagation(); setMenu(menu === "shape" ? null : "shape"); }}><Icon name="shape" />形状</button>
            {menu === "shape" && (
              <div className="popover shape-menu" onClick={(event) => event.stopPropagation()}>
                {shapeOptions.map((option) => <button key={option.shape} onClick={() => addShape(option.shape)}><span>{option.glyph}</span>{option.label}</button>)}
              </div>
            )}
          </div>
          <button className="tb-action" title="插入图片" onClick={(event) => { event.stopPropagation(); void insertImage(); }}><Icon name="image" />图片</button>
          <button className="tb-action" title="插入表格" onClick={(event) => { event.stopPropagation(); addTable(); }}><Icon name="table" />表格</button>
          <span className="tb-divider" />
          <div className="menu-wrap">
            <button className="tb-action" title="应用版式" onClick={(event) => { event.stopPropagation(); setMenu(menu === "layout" ? null : "layout"); }}><Icon name="layout" />版式</button>
            {menu === "layout" && (
              <div className="popover list-menu" onClick={(event) => event.stopPropagation()}>
                {(["title", "content", "two", "image", "blank"] as LayoutKind[]).map((layout) => (
                  <button key={layout} onClick={() => applyLayout(layout)}>{({ title: "标题页", content: "内容页", two: "两栏", image: "图片页", blank: "空白页" } as Record<string, string>)[layout]}<span className="menu-note">应用于当前页</span></button>
                ))}
              </div>
            )}
          </div>
          <div className="menu-wrap">
            <button className="tb-action" title="切换主题" onClick={(event) => { event.stopPropagation(); setMenu(menu === "theme" ? null : "theme"); }}><Icon name="theme" />主题</button>
            {menu === "theme" && (
              <div className="popover theme-menu" onClick={(event) => event.stopPropagation()}>
                <p className="popover-title">换肤只改配色</p>
                {THEMES.map((item) => (
                  <button key={item.id} className={deck.theme === item.id ? "active" : ""} onClick={() => applyTheme(item.id)}>
                    <span className="theme-dots"><i style={{ background: item.bg }} /><i style={{ background: item.text }} /><i style={{ background: item.accent }} /></span>
                    {item.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="menu-wrap">
            <button className="tb-action" title="页面切换" onClick={(event) => { event.stopPropagation(); setMenu(menu === "transition" ? null : "transition"); }}><Icon name="transition" />切换</button>
            {menu === "transition" && (
              <div className="popover list-menu narrow" onClick={(event) => event.stopPropagation()}>
                {transitionOptions.map((option) => <button key={option.id} className={slide?.transition === option.id ? "active" : ""} onClick={() => patchSlide({ transition: option.id })}>{option.label}</button>)}
              </div>
            )}
          </div>
        </div>
        <div className="topbar-right">
          <button className="tb-icon" title="查找 Ctrl+F" onClick={(event) => { event.stopPropagation(); setFindOpen(true); }}><Icon name="search" /></button>
          <button className="tb-icon" title="备注" onClick={(event) => { event.stopPropagation(); setNotesOpen((value) => !value); }}><Icon name="notes" /></button>
          <div className="menu-wrap">
            <button className="tb-action" title="导出" onClick={(event) => { event.stopPropagation(); setMenu(menu === "export" ? null : "export"); }}><Icon name="export" />导出</button>
            {menu === "export" && (
              <div className="popover export-menu" onClick={(event) => event.stopPropagation()}>
                <button onClick={() => { setMenu(null); void exportPptx(); }}><b>.pptx</b><span>标准演示文稿</span></button>
                <button onClick={() => { setMenu(null); void exportPresentationPdf(false); }}><b>.pdf</b><span>幻灯片 PDF</span></button>
                <button onClick={() => { setMenu(null); void exportPresentationPdf(true); }}><b>.pdf</b><span>含备注 PDF</span></button>
                <button onClick={() => { setMenu(null); void exportHandout(2); }}><b>.pdf</b><span>讲义 · 2 页/张</span></button>
                <button onClick={() => { setMenu(null); void exportHandout(4); }}><b>.pdf</b><span>讲义 · 4 页/张</span></button>
                <button onClick={() => { setMenu(null); void exportHandout(6); }}><b>.pdf</b><span>讲义 · 6 页/张</span></button>
                <button onClick={() => { setMenu(null); void exportPngs(); }}><b>.png</b><span>逐页 PNG</span></button>
                <button onClick={() => { setMenu(null); void exportHtml(); }}><b>.html</b><span>自包含放映包</span></button>
              </div>
            )}
          </div>
          <button className="tb-icon save" title="保存 Ctrl+S" onClick={(event) => { event.stopPropagation(); void save(); }}><Icon name="save" /></button>
          <button className="present-button" onClick={(event) => { event.stopPropagation(); startPresent(index); }}><Icon name="play" size={14} />放映<span>F5</span></button>
          <button className="presenter-button" title="讲者视图（同屏）" onClick={(event) => { event.stopPropagation(); startPresent(index); }}><Icon name="speaker" size={15} /></button>
        </div>
      </header>

      <div className="editor-body">
        <Thumbnails
          deck={deck} index={index} onSelect={(at) => { setIndex(at); setSelectedId(null); setEditingId(null); }}
          onAdd={addSlide} onReorder={reorderSlides} onDuplicate={duplicateSlide} onDelete={deleteSlide}
        />
        <main className="stage-column">
          <div className="stage-topline">
            <span className="stage-label">第 {index + 1} 页 · {slide?.layout === "title" ? "标题页" : slide?.layout === "content" ? "内容页" : slide?.layout === "two" ? "两栏" : slide?.layout === "image" ? "图片页" : "空白页"}</span>
            <span className="stage-theme">{theme.name} · {deck.width}×{deck.height}</span>
          </div>
          <CanvasStage
            deck={deck} slide={slide} pageNumber={index + 1} totalPages={deck.slides.length} selectedId={selectedId} editingId={editingId}
            onSelect={(id) => { setSelectedId(id); if (id) setEditingId(null); }}
            onEdit={setEditingId}
            onBeforeChange={() => pushHistory("canvas")}
            onElements={(elements) => updateSlide((current) => ({ ...current, elements }))}
            onZoom={setZoom}
          />
          {notesOpen && (
            <div className="notes-drawer">
              <div className="notes-head"><Icon name="notes" /><span>讲者备注</span><button onClick={() => setNotesOpen(false)}>收起</button></div>
              <textarea value={slide?.notes ?? ""} placeholder="写在这一页的讲稿、提醒或时间点，放映时在讲者视图可见" onChange={(event) => patchSlide({ notes: event.target.value })} />
            </div>
          )}
        </main>
        <Inspector
          deck={deck} slide={slide} selected={selected}
          onPatchElement={patchElement} onPatchSlide={patchSlide}
          onPatchDeck={patchDeck} onAspect={setAspect} onAlign={alignSelected} onLayerEdge={layerSelectedTo}
          onDelete={deleteSelected} onDuplicate={duplicateSelected} onLayer={layerSelected}
          onTheme={applyTheme} onLayout={applyLayout} onReplaceImage={() => selected && void insertImage(selected.id)}
          onCropImage={cropImage} onFitImage={fitImage} onResizeTable={resizeTableElement}
        />
      </div>
      {findOpen && (
        <FindPanel
          deck={deck}
          onClose={() => setFindOpen(false)}
          onGo={goToMatch}
          onReplaceAll={replaceAllInDeck}
          onReplaceMatch={replaceOneInDeck}
        />
      )}

      <footer className="statusbar">
        <span>{deck.slides.length} 页 · 第 {index + 1} 页</span>
        <span className="status-mid">{selected ? `${selected.type === "text" ? "文字" : selected.type === "shape" ? "形状" : selected.type === "image" ? "图片" : "表格"} · ${Math.round(selected.w)}×${Math.round(selected.h)}` : "未选中对象"}</span>
        <span>{Math.round(zoom * 100)}% · .pptx 原生</span>
      </footer>
      {busy && <BusyOverlay busy={busy} />}
      {toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}
    </div>
  );
}

function BusyOverlay({ busy }: { busy: NonNullable<Busy> }) {
  return (
    <div className="busy-overlay">
      <div className="busy-card">
        <span className="busy-spinner" />
        <b>{busy.label}</b>
        {busy.detail && <span>{busy.detail}</span>}
      </div>
    </div>
  );
}

