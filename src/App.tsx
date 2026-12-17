import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { availableMonitors } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { CanvasStage } from "./components/CanvasStage";
import { CropDialog } from "./components/CropDialog";
import { FindPanel } from "./components/FindPanel";
import { Inspector } from "./components/Inspector";
import { Present } from "./components/Present";
import { Thumbnails } from "./components/Thumbnails";
import { Welcome } from "./components/Welcome";
import type { AnimKind, ChartKind, Deck, ImageCrop, LayoutKind, Slide, SlideElement, ThemeId, TransitionDirection, TransitionKind } from "./lib/model";
import { THEMES, cloneDeck, cloneSlide, freshDeck, layoutSlide, themeOf, uid } from "./lib/model";
import { buildHandoutHtml, buildPdfHtml, buildPlaybackHtml } from "./lib/exportHtml";
import { deckToPptx, pptxToDeck } from "./lib/pptx";
import { findMatches, replaceAll, replaceMatch, resizeTable } from "./lib/search";
import type { SearchOptions, TextMatch } from "./lib/search";
import { alignElements, boundingBox, distributeElements } from "./lib/align";
import type { AlignBaseline, AlignWhere, DistributeAxis } from "./lib/align";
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
  { shape: "star", label: "五角星", glyph: "★" }, { shape: "pentagon", label: "五边形", glyph: "⬟" },
  { shape: "hexagon", label: "六边形", glyph: "⬢" }, { shape: "chevron", label: "箭头块", glyph: "❯" },
  { shape: "cylinder", label: "圆柱", glyph: "▮" }, { shape: "diamond", label: "菱形", glyph: "◆" },
];

const transitionOptions: { id: TransitionKind; label: string }[] = [
  { id: "fade", label: "淡出" }, { id: "push", label: "推进" }, { id: "wipe", label: "擦除" },
  { id: "none", label: "无" },
];

const transitionDirOptions: { id: TransitionDirection; label: string }[] = [
  { id: "up", label: "向上" }, { id: "down", label: "向下" },
  { id: "left", label: "向左" }, { id: "right", label: "向右" },
];

const ribbonTabs = [
  { id: "home", label: "开始" },
  { id: "insert", label: "插入" },
  { id: "design", label: "设计" },
  { id: "transition", label: "切换" },
  { id: "animation", label: "动画" },
  { id: "show", label: "放映" },
  { id: "review", label: "审阅" },
  { id: "view", label: "视图" },
] as const;
type RibbonTab = (typeof ribbonTabs)[number]["id"];

const animationOptions: { id: AnimKind | "none"; label: string }[] = [
  { id: "none", label: "无" }, { id: "fade", label: "淡入" }, { id: "fly", label: "飞入" }, { id: "zoom", label: "缩放" },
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
    chart: <><path d="M2 13h12M3 13V9M7 13V5M11 13V8M14 13V3" /><path d="m2.5 6 3.5-2 4 1.5 4-3" /></>,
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
    slide: <><rect x="2" y="2.5" width="12" height="9" rx="1" /><path d="M5 14h6M8 11.5v2.5" /></>,
    duplicate: <><rect x="2" y="4" width="8" height="8" rx="1" /><path d="M6 4V2h8v8h-2" /></>,
    trash: <><path d="M3 4h10M6 4V2.5h4V4M4 4l.6 9h6.8l.6-9M6.5 6.5v4M9.5 6.5v4" /></>,
    alignLeft: <><path d="M2 3v10M4 5h9M4 8h6M4 11h8" /></>,
    alignCenterH: <><path d="M8 2v12M4 5h8M5 8h6M3.5 11h9" /></>,
    alignRight: <><path d="M14 3v10M3 5h9M6 8h6M4 11h8" /></>,
    alignTop: <><path d="M3 2h10M5 4v9M8 4v6M11 4v8" /></>,
    alignMiddle: <><path d="M2 8h12M5 4v8M8 5v6M11 3.5v9" /></>,
    alignBottom: <><path d="M3 14h10M5 3v9M8 6v6M11 4v8" /></>,
    distributeH: <><path d="M2 8h12" /><rect x="2.5" y="4.5" width="3" height="7" rx="1" /><rect x="6.5" y="4.5" width="3" height="7" rx="1" /><rect x="10.5" y="4.5" width="3" height="7" rx="1" /></>,
    distributeV: <><path d="M8 2v12" /><rect x="4.5" y="2.5" width="7" height="3" rx="1" /><rect x="4.5" y="6.5" width="7" height="3" rx="1" /><rect x="4.5" y="10.5" width="7" height="3" rx="1" /></>,
    toFront: <><rect x="2" y="5" width="8" height="8" rx="1" /><path d="M6 5V2h8v8h-3" /></>,
    toBack: <><rect x="6" y="3" width="8" height="8" rx="1" /><path d="M10 3v8H2V4h3" /></>,
    up: <><path d="M8 13V3M4 7l4-4 4 4" /></>,
    down: <><path d="M8 3v10M4 9l4 4 4-4" /></>,
    group: <><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /><path d="M7 4.5h2M4.5 7v2" /></>,
    ungroup: <><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /><path d="m7 5 2-2M11 3h2v2" /></>,
    rotate: <><path d="M3 8a5 5 0 1 1 2 4" /><path d="M3 4v4h4" /></>,
    animation: <><path d="M3 8h5M10 3l3 5-3 5" /><circle cx="3" cy="8" r="1.5" /></>,
    screen: <><rect x="2" y="3" width="12" height="8" rx="1" /><path d="M5 14h6M8 11v3" /><path d="M5 7h6" /></>,
    zoomIn: <><circle cx="7" cy="7" r="4" /><path d="m10 10 4 4M7 5v4M5 7h4" /></>,
    zoomOut: <><circle cx="7" cy="7" r="4" /><path d="m10 10 4 4M5 7h4" /></>,
    fit: <><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></>,
    columns: <><rect x="2" y="3" width="12" height="10" rx="1" /><path d="M5 3v10" /></>,
    clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></>,
    loop: <><path d="M3 8a4 4 0 0 1 4-4h5M10 2l2 2-2 2" /><path d="M13 8a4 4 0 0 1-4 4H4M6 14l-2-2 2-2" /></>,
    brush: <><path d="M3 13c0-3 2-4 4-6l4-4 2 2-4 4c-2 2-3 4-6 4Z" /><path d="M4 12.5c1.2-.3 2-.8 2.8-1.6" /></>,
  };
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} className="icon" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? <circle cx="8" cy="8" r="4" />}
    </svg>
  );
}

function RibbonGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="ribbon-group">
      <div className="ribbon-group-body">{children}</div>
      <span className="ribbon-group-label">{label}</span>
    </section>
  );
}

function RibbonAction({ icon, label, onClick, disabled = false, active = false, variant = "small", hint }: {
  icon: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  variant?: "large" | "small" | "icon";
  hint?: string;
}) {
  return (
    <button
      className={`rb-${variant}${active ? " active" : ""}`}
      aria-label={label}
      title={hint ?? label}
      disabled={disabled}
      onClick={(event) => { event.stopPropagation(); onClick(); }}
    >
      <Icon name={icon} size={variant === "large" ? 19 : 15} />
      <span>{label}</span>
    </button>
  );
}

function RibbonStack({ children }: { children: ReactNode }) {
  return <div className="rb-stack">{children}</div>;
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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [cropTarget, setCropTarget] = useState<{
    id: string;
    src: string;
    naturalW: number;
    naturalH: number;
    frameW: number;
    frameH: number;
    initial?: ImageCrop;
  } | null>(null);
  const [formatBrush, setFormatBrush] = useState<Partial<SlideElement> | null>(null);
  const [alignBaseline, setAlignBaseline] = useState<AlignBaseline>("selection");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recents, setRecents] = useState<Recent[]>(() => loadRecent());
  const [notesOpen, setNotesOpen] = useState(false);
  const [sectionDraft, setSectionDraft] = useState("");
  useEffect(() => {
    setSectionDraft(deck.slides[index]?.section ?? "");
  }, [index, deck.slides[index]?.section]);
  const commitSection = () => {
    const next = sectionDraft.trim();
    patchSlide({ section: next || undefined });
  };
  const [findOpen, setFindOpen] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [present, setPresent] = useState<{ start: number; rehearse?: boolean } | null>(null);
  const [presenterLabel, setPresenterLabel] = useState<string | null>(null);
  const presenterWindowRef = useRef<WebviewWindow | null>(null);
  const presenterSeq = useRef(0);
  const [zoom, setZoom] = useState(0.6);
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>("home");
  const [showThumbs, setShowThumbs] = useState(true);
  const [thumbSize, setThumbSize] = useState<"small" | "normal" | "large">(() => {
    try {
      const saved = localStorage.getItem("lanterna.thumb-size.v1");
      if (saved === "small" || saved === "normal" || saved === "large") return saved;
    } catch { /* 本地存储不可用时用默认值 */ }
    return "normal";
  });
  const [historyTick, setHistoryTick] = useState(0);
  const [slideSel, setSlideSel] = useState<number[]>([]);
  const slideAnchor = useRef(0);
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

  const pushHistory = (key = "change") => {    const now = performance.now();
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
    setSelectedIds([]); setEditingId(null);
    setHistoryTick((value) => value + 1);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current = [...past.current, cloneDeck(deckRef.current)];
    setDeckNow(next);
    setIndex((value) => Math.min(value, next.slides.length - 1));
    setDirty(true);
    setSelectedIds([]); setEditingId(null);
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
      setIndex(0); setSelectedIds([]); setEditingId(null); setDirty(false);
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
    setIndex(0); setSelectedIds([]); setEditingId(null); setDirty(false);
    past.current = []; future.current = []; setHistoryTick((value) => value + 1);
  };

  useEffect(() => {
    try { localStorage.setItem("lanterna.thumb-size.v1", thumbSize); } catch { /* 忽略隐私模式写入失败 */ }
  }, [thumbSize]);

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
        if (selectedIds.length) { event.preventDefault(); deleteSelected(); }
      }
      if (event.key === "Escape") { setSelectedIds([]); setEditingId(null); setMenu(null); setFindOpen(false); }
      if (event.key === "t" || event.key === "T") { event.preventDefault(); addText(); }
      if (selectedIds.length && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        const amount = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0;
        const dy = event.key === "ArrowUp" ? -amount : event.key === "ArrowDown" ? amount : 0;
        const ids = new Set(selectedIds);
        updateSlide((slide) => ({ ...slide, elements: slide.elements.map((element) => ids.has(element.id) ? { ...element, x: element.x + dx, y: element.y + dy } : element) }), `nudge:${ids.size}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [present, screen, selectedIds, index, path, dirty]);

  const slide = deck.slides[index] ?? deck.slides[0];
  const notesOf = (value: string | undefined) => (value ?? "").replace(/\s+/g, "").length;
  const notesCount = notesOf(slide?.notes);
  const deckNotesCount = deck.slides.reduce((sum, item) => sum + notesOf(item.notes), 0);
  const speakTime = (chars: number) => {
    if (!chars) return "0 秒";
    const seconds = Math.max(1, Math.round(chars / 4));
    const minutes = Math.floor(seconds / 60);
    return minutes > 0 ? `${minutes} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
  };
  const copyNotes = async (scope: "page" | "all") => {
    const text = scope === "page"
      ? (slide?.notes ?? "").trim()
      : deck.slides
        .map((item, at) => {
          const body = (item.notes ?? "").trim();
          return body ? `第 ${at + 1} 页\n${body}` : "";
        })
        .filter(Boolean)
        .join("\n\n");
    if (!text) {
      notify("这一页还没有写讲稿", "warn");
      return;
    }
    try {
      await invoke("copy_text", { text });
      notify(scope === "page" ? "本页讲稿已复制" : "全部讲稿已复制");
    } catch {
      notify("剪贴板写入失败，可先导出 PDF 含备注", "error");
    }
  };
  const liveIds = selectedIds.filter((id) => slide?.elements.some((element) => element.id === id));
  const selectedId = liveIds[liveIds.length - 1] ?? null;
  const selectedElements = slide?.elements.filter((element) => liveIds.includes(element.id)) ?? [];
  const selected = selectedElements[selectedElements.length - 1] ?? null;
  const selectionBbox = boundingBox(selectedElements);
  const theme = themeOf(deck);
  const canUndo = past.current.length > 0;
  const canRedo = future.current.length > 0;
  const hasText = Boolean(selected && (selected.type === "text" || selected.type === "shape"));
  const selectedAnimation = selected?.animation;
  const textCount = deck.slides.reduce((total, item) => total + item.elements.reduce((sum, element) => sum + (element.type === "text" || element.type === "shape" ? (element.text ?? "").length : 0), 0), 0);

  const setSelection = (ids: string[]) => setSelectedIds(ids);
  const toggleSelect = (id: string) => {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };
  const groupSelected = () => {
    if (selectedIds.length < 2) return;
    const groupId = uid("grp");
    updateSlide((current) => ({
      ...current,
      elements: current.elements.map((element) => selectedIds.includes(element.id) ? { ...element, groupId } : element),
    }), "group");
    notify(`已组合 ${selectedIds.length} 个对象`);
  };
  const ungroupSelected = () => {
    const groupIds = new Set(slide?.elements.filter((element) => selectedIds.includes(element.id) && element.groupId).map((element) => element.groupId));
    if (!groupIds.size) return;
    updateSlide((current) => ({
      ...current,
      elements: current.elements.map((element) => element.groupId && groupIds.has(element.groupId) ? { ...element, groupId: undefined } : element),
    }), "ungroup");
    notify(`已取消 ${groupIds.size} 个组合`);
  };
  const groupCount = new Set(slide?.elements.filter((element) => selectedIds.includes(element.id) && element.groupId).map((element) => element.groupId)).size;

  const patchElement = (id: string, patch: Partial<SlideElement>, _commit = true) => {
    if (Object.keys(patch).length === 0) return;
    updateSlide((current) => ({ ...current, elements: current.elements.map((element) => element.id === id ? { ...element, ...patch } : element) }), `element:${id}:${Object.keys(patch).join(",")}`);
  };

  const STYLE_KEYS: (keyof SlideElement)[] = ["fontSize", "fontWeight", "italic", "underline", "strike", "bullet", "lineHeight", "color", "align", "valign", "fill", "stroke", "strokeWidth"];

  const grabFormat = () => {
    if (!selected) return;
    const style: Partial<SlideElement> = {};
    for (const key of STYLE_KEYS) {
      if (key in selected && selected[key] !== undefined) {
        (style as Record<string, unknown>)[key] = selected[key];
      }
    }
    setFormatBrush(style);
    setToast({ text: "格式刷已取格式，点击目标对象应用", tone: "ok" });
  };

  const applyFormatBrush = (target: SlideElement | undefined) => {
    if (!formatBrush || !target) return;
    pushHistory("format-brush");
    patchElement(target.id, formatBrush);
    setFormatBrush(null);
  };

  const patchSlide = (patch: Partial<Slide>, _commit = true) => {    if (Object.keys(patch).length === 0 || !slide) return;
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
    setSelectedIds([]); setEditingId(null);
  };

  const alignSelected = (where: AlignWhere) => {
    if (!selectedElements.length) return;
    pushHistory("align");
    const patches = alignElements(selectedElements, where, alignBaseline, deckRef.current.width, deckRef.current.height);
    updateSlide((current) => ({
      ...current,
      elements: current.elements.map((element) => {
        const patch = patches.get(element.id);
        return patch ? { ...element, ...patch } : element;
      }),
    }));
  };

  const distributeSelected = (axis: DistributeAxis) => {
    if (selectedElements.length < 3) return;
    pushHistory("distribute");
    const patches = distributeElements(selectedElements, axis);
    updateSlide((current) => ({
      ...current,
      elements: current.elements.map((element) => {
        const patch = patches.get(element.id);
        return patch ? { ...element, ...patch } : element;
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
    if (!selectedIds.length) return;
    pushHistory("delete");
    const ids = new Set(selectedIds);
    updateSlide((current) => ({ ...current, elements: current.elements.filter((element) => !ids.has(element.id)) }));
    setSelectedIds([]);
  };

  const duplicateSelected = () => {
    if (!selectedElements.length) return;
    pushHistory("duplicate");
    const copies = selectedElements.map((element) => ({ ...element, id: uid("el"), x: element.x + 24, y: element.y + 24 }));
    updateSlide((current) => ({ ...current, elements: [...current.elements, ...copies] }));
    setSelectedIds(copies.map((copy) => copy.id));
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
    setSelectedIds([element.id]);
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
    setSelectedIds([element.id]);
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
    setSelectedIds([element.id]);
    setMenu(null);
    return element;
  };

  const addChart = (kind: ChartKind = "column") => {
    pushHistory("add-chart");
    const element: SlideElement = {
      id: uid("el"), type: "chart", x: 300, y: 190, w: 680, h: 400,
      text: kind === "pie" || kind === "doughnut" ? "渠道占比" : "季度业绩",
      chart: {
        kind,
        categories: kind === "pie" || kind === "doughnut" ? ["直销", "渠道", "线上", "其他"] : ["Q1", "Q2", "Q3", "Q4"],
        series: kind === "pie" || kind === "doughnut"
          ? [{ name: "占比", values: [38, 27, 21, 14] }]
          : [{ name: "2025", values: [32, 45, 38, 52] }, { name: "2026", values: [41, 49, 56, 63] }],
        showLegend: true, showValues: kind === "pie" || kind === "doughnut",
      },
    };
    updateSlide((current) => ({ ...current, elements: [...current.elements, element] }));
    setSelectedIds([element.id]);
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
    setSelectedIds([element.id]);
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
      setSelectedIds([element.id]);
    }
    setMenu(null);
  };

  const fitImage = (id: string, fit: "stretch" | "cover") => {
    patchElement(id, { fit, crop: undefined }, true);
  };

  const openManualCrop = async (id: string) => {
    const element = slide?.elements.find((item) => item.id === id);
    if (!element?.src) return;
    let naturalW = element.naturalW ?? 0;
    let naturalH = element.naturalH ?? 0;
    if (!naturalW || !naturalH) {
      const size = await probeImage(element.src);
      naturalW = size.width;
      naturalH = size.height;
      patchElement(id, { naturalW, naturalH }, false);
    }
    setCropTarget({
      id,
      src: element.src,
      naturalW,
      naturalH,
      frameW: element.w,
      frameH: element.h,
      initial: element.crop,
    });
  };

  const applyManualCrop = (crop: ImageCrop) => {
    if (!cropTarget) return;
    patchElement(cropTarget.id, { crop, fit: "cover" }, true);
    setCropTarget(null);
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
    patchElement(id, { x, y, w, h, fit: "cover", naturalW, naturalH, crop: undefined }, true);
  };

  const resizeTableElement = (id: string, action: "row+" | "row-" | "col+" | "col-") => {
    const element = slide?.elements.find((item) => item.id === id);
    if (!element?.rows) return;
    const rows = resizeTable(element.rows, action);
    const cols = Math.max(1, ...rows.map((row) => row.length));
    let colWidths = element.colWidths;
    if (colWidths && colWidths.length) {
      colWidths = [...colWidths];
      if (action === "col+") colWidths.push(1);
      if (action === "col-" && colWidths.length > 1) colWidths.pop();
      if (colWidths.length !== cols) colWidths = Array.from({ length: cols }, () => 1);
    }
    let merges = element.merges;
    if (merges?.length) {
      merges = merges
        .map((merge) => ({
          row: merge.row,
          col: merge.col,
          rows: Math.min(merge.rows, Math.max(1, rows.length - merge.row)),
          cols: Math.min(merge.cols, Math.max(1, cols - merge.col)),
        }))
        .filter((merge) => merge.rows * merge.cols > 1 && merge.row < rows.length && merge.col < cols);
    }
    patchElement(id, colWidths ? { rows, colWidths, ...(merges ? { merges } : {}) } : { rows, ...(merges ? { merges } : {}) }, true);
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
    setSelectedIds(elementId ? [elementId] : []);
    setEditingId(null);
  };

  const addSlide = () => {
    pushHistory("add-slide");
    const next = layoutSlide("content", deck.theme, deck.width);
    const at = index + 1;
    updateDeck((current) => ({ ...current, slides: [...current.slides.slice(0, at), next, ...current.slides.slice(at)] }));
    setIndex(at); setSelectedIds([]);
  };

  const duplicateSlide = (at: number) => {
    pushHistory("duplicate-slide");
    const copy = cloneSlide(deck.slides[at]);
    copy.id = uid("slide");
    copy.elements = copy.elements.map((element) => ({ ...element, id: uid("el") }));
    updateDeck((current) => ({ ...current, slides: [...current.slides.slice(0, at + 1), copy, ...current.slides.slice(at + 1)] }));
    setIndex(at + 1); setSelectedIds([]);
  };

  const deleteSlide = (at: number) => {
    if (deck.slides.length <= 1) { notify("至少保留一页", "warn"); return; }
    pushHistory("delete-slide");
    updateDeck((current) => ({ ...current, slides: current.slides.filter((_, slideIndex) => slideIndex !== at) }));
    setIndex(Math.max(0, Math.min(index, deck.slides.length - 2)));
    setSelectedIds([]);
  };

  const pickSlide = (at: number, shift: boolean, additive: boolean) => {
    if (shift) {
      const lo = Math.min(slideAnchor.current, at);
      const hi = Math.max(slideAnchor.current, at);
      const range: number[] = [];
      for (let i = lo; i <= hi; i += 1) range.push(i);
      setSlideSel(range);
    } else if (additive) {
      slideAnchor.current = at;
      setSlideSel((prev) => (prev.includes(at) ? prev.filter((item) => item !== at) : [...prev, at]));
      return;
    } else {
      setSlideSel([]);
    }
    slideAnchor.current = at;
    setIndex(at);
    setSelectedIds([]);
    setEditingId(null);
  };

  const duplicateSelectedSlides = () => {
    const picks = [...slideSel].sort((a, b) => a - b).filter((at) => deck.slides[at]);
    if (!picks.length) return;
    pushHistory("duplicate-slides");
    const copies = picks.map((at) => {
      const copy = cloneSlide(deck.slides[at]);
      copy.id = uid("slide");
      copy.elements = copy.elements.map((element) => ({ ...element, id: uid("el") }));
      return copy;
    });
    const after = picks[picks.length - 1];
    updateDeck((current) => ({
      ...current,
      slides: [...current.slides.slice(0, after + 1), ...copies, ...current.slides.slice(after + 1)],
    }));
    setIndex(after + 1);
    setSelectedIds([]);
    setSlideSel([]);
    notify(`已复制 ${copies.length} 页，接在选区之后`);
  };

  const deleteSelectedSlides = () => {
    const picked = new Set(slideSel);
    if (!picked.size) return;
    if (deck.slides.length - picked.size < 1) { notify("至少保留一页", "warn"); return; }
    pushHistory("delete-slides");
    updateDeck((current) => ({
      ...current,
      slides: current.slides.filter((_, slideIndex) => !picked.has(slideIndex)),
    }));
    setIndex((value) => Math.max(0, Math.min(value, deck.slides.length - picked.size - 1)));
    setSlideSel([]);
    setSelectedIds([]);
    notify(`已删除 ${picked.size} 页（Ctrl+Z 可撤销）`);
  };

  const setSelectedHidden = (hidden: boolean) => {
    const picked = new Set(slideSel);
    if (!picked.size) return;
    pushHistory("hide-slides");
    updateDeck((current) => ({
      ...current,
      slides: current.slides.map((slide, slideIndex) => (picked.has(slideIndex) ? { ...slide, hidden } : slide)),
    }));
    notify(hidden ? `已隐藏 ${picked.size} 页（放映时跳过）` : `已恢复 ${picked.size} 页`);
  };

  const reorderSlides = (from: number, to: number) => {
    pushHistory("reorder");    updateDeck((current) => {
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
    setSelectedIds([]);
    setMenu(null);
  };

  const applyTheme = (themeId: ThemeId) => {
    pushHistory("theme");
    updateDeck((current) => ({ ...current, theme: themeId, slides: current.slides.map((item) => ({ ...item, background: undefined, backgroundGradient: undefined, backgroundImage: undefined })) }));
    setMenu(null);
  };

  const applyTransitionAll = (transition: TransitionKind, transitionDir?: TransitionDirection) => {
    pushHistory("transition-all");
    const dir = transition === "push" || transition === "wipe" ? transitionDir : undefined;
    updateDeck((current) => ({ ...current, slides: current.slides.map((item) => ({ ...item, transition, transitionDir: dir })) }));
  };

  const setSelectedAnimation = (kind: AnimKind | "none") => {
    if (!selected) return;
    const current = selected.animation;
    if (kind === "none") {
      patchElement(selected.id, { animation: undefined });
      return;
    }
    const order = current?.order ?? Math.max(0, ...slide.elements.map((element) => element.animation?.order ?? 0)) + 1;
    patchElement(selected.id, { animation: { kind, delay: current?.delay ?? 0, duration: current?.duration ?? 350, order } });
  };

  const moveSelectedAnimation = (edge: "first" | "last") => {
    if (!selected?.animation) return;
    const orders = slide.elements.filter((element) => element.animation).map((element) => element.animation!.order ?? 0);
    const order = edge === "first" ? Math.min(...orders) - 1 : Math.max(...orders) + 1;
    patchElement(selected.id, { animation: { ...selected.animation, order } });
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

  const exportCurrentPng = async () => {
    const target = await pickExport(`${deck.title || "未命名演示"}-第${index + 1}页`, "png", "PNG 图片");
    if (!target) return;
    setBusy({ label: "正在导出当前页 PNG", detail: `第 ${index + 1} 页 · 2 倍图` });
    try {
      const dataUrl = (await import("./lib/render")).slideDataUrl(deckRef.current, index, 2);
      await writeBytes(target, dataUrlBytes(dataUrl));
      notify(`已导出第 ${index + 1} 页 PNG`);
    } catch (error) { notify(`当前页 PNG 导出失败：${String(error)}`, "error"); }
    finally { setBusy(null); }
  };

  const exportHtml = async () => {    const target = await pickExport(deck.title, "html", "HTML 放映包");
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
      const monitors = await availableMonitors().catch(() => []);
      // 有第二块屏就放到第二块屏去，别压在投出去的画面上
      const second = monitors.length > 1 ? monitors[monitors.length - 1] : null;
      const window = new WebviewWindow(label, {
        url: "presenter.html",
        title: "Lanterna · 讲者视图",
        width: 940,
        height: 720,
        minWidth: 760,
        minHeight: 560,
        center: !second,
        x: second ? second.position.x + 40 : undefined,
        y: second ? second.position.y + 40 : undefined,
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

  const startPresent = async (start: number, rehearse = false, forcePresenter = false) => {
    setPresent({ start, rehearse });
    // 单屏时别自作主张弹讲者窗口，它会盖在放映画面上
    if (forcePresenter) { void openPresenterView(); return; }
    const monitors = await availableMonitors().catch(() => []);
    if (monitors.length > 1) void openPresenterView();
  };

  const endPresent = () => {
    if (present?.rehearse) {
      const summary = (window as unknown as { __presenterSummary?: { perSlideMs?: number[] } }).__presenterSummary;
      const times = summary?.perSlideMs ?? [];
      if (times.length) {
        pushHistory("rehearse");
        updateDeck((current) => ({
          ...current,
          useTimings: true,
          slides: current.slides.map((item, at) => ({ ...item, durationSec: Math.max(1, Math.round((times[at] ?? 0) / 1000)) })),
        }), "rehearse");
        notify("排练完成：已记录每页时长，放映会按计时自动前进");
      }
      delete (window as unknown as { __presenterSummary?: unknown }).__presenterSummary;
    }
    setPresent(null);
    const presenterWindow = presenterWindowRef.current;
    const label = presenterWindow?.label;
    presenterWindowRef.current = null;
    setPresenterLabel(null);
    if (label) void closePresenter(label).catch(() => undefined);
    document.exitFullscreen?.().catch(() => undefined);
  };

  useEffect(() => {
    (window as unknown as { __lanterna: unknown }).__lanterna = {
      version: "1.31.6",
      getState: () => ({
        screen, path, dirty, index, selectedId, selectedIds, selectionBbox: selectionBbox ?? null,
        alignBaseline, presenting: !!present, findOpen,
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
      go: (at: number) => { setIndex(Math.max(0, Math.min(at, deckRef.current.slides.length - 1))); setSelectedIds([]); setEditingId(null); },
      select: (id: string | null) => setSelection(id ? [id] : []),
      selectMany: (ids: string[]) => setSelection(ids.filter(Boolean)),
      group: () => groupSelected(),
      ungroup: () => ungroupSelected(),
      toggleSelect: (id: string) => toggleSelect(id),
      clearSelection: () => setSelection([]),
      addText, addShape: (shape: SlideElement["shape"]) => addShape(shape), addTable, addChart: (kind: ChartKind) => addChart(kind),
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
      align: (where: AlignWhere) => alignSelected(where),
      distribute: (axis: DistributeAxis) => distributeSelected(axis),
      setAlignBaseline: (baseline: AlignBaseline) => setAlignBaseline(baseline),
      layerEdge: (edge: "front" | "back") => layerSelectedTo(edge),
      setBackground: (color?: string) => patchSlide({ background: color, backgroundGradient: undefined, backgroundImage: undefined }),
      setNotes: (text: string) => patchSlide({ notes: text }),
      toggleNotes: () => setNotesOpen((value) => !value),
      setTransition: (transition: TransitionKind) => patchSlide({ transition, transitionDir: transition === "push" || transition === "wipe" ? slide.transitionDir : undefined }),
      setTransitionDir: (transitionDir: TransitionDirection) => patchSlide({ transitionDir }),
      applyTransitionAll: (transition: TransitionKind, transitionDir?: TransitionDirection) => applyTransitionAll(transition, transitionDir),
      setTheme: (themeId: ThemeId) => applyTheme(themeId),
      applyLayout,
      present: (at = 0, rehearse = false) => startPresent(at, rehearse),
      setTimings: (seconds: number[]) => {
        pushHistory("timings");
        updateDeck((current) => ({
          ...current,
          slides: current.slides.map((item, at) => ({ ...item, durationSec: Math.max(0, Math.round(seconds[at] ?? 0)) || undefined })),
        }), "timings");
      },
      setUseTimings: (value: boolean) => patchDeck({ useTimings: value }),
      setLoop: (value: boolean) => patchDeck({ loop: value }),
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
      exportPngPage: async (file: string, at = index) => {
        const dataUrl = (await import("./lib/render")).slideDataUrl(deckRef.current, at, 2);
        await writeBytes(file, dataUrlBytes(dataUrl));
        return file;
      },
      removeRecent: (file: string) => {
        const next = loadRecent().filter((item) => item.path !== file);
        localStorage.setItem("lanterna:recents", JSON.stringify(next));
        setRecents(next);
      },
    };
  }, [screen, path, dirty, index, selectedIds, selectedId, selectionBbox, alignBaseline, present, deck, historyTick, findOpen]);

  if (present && deck.slides[present.start]) {
    return <Present deck={deck} start={present.start} rehearse={present.rehearse} presenterLabel={presenterLabel} onClose={endPresent} onShowPresenter={openPresenterView} />;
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
      <header className="editor-header">
        <div className="titlebar">
          <div className="titlebar-left">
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
          <div className="titlebar-right">
            <button className="tb-icon" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={(event) => { event.stopPropagation(); undo(); }}><Icon name="undo" /></button>
            <button className="tb-icon" title="重做 Ctrl+Y" disabled={!canRedo} onClick={(event) => { event.stopPropagation(); redo(); }}><Icon name="redo" /></button>
            <span className="tb-divider" />
            <button className="tb-icon" title="查找 Ctrl+F" onClick={(event) => { event.stopPropagation(); setFindOpen(true); }}><Icon name="search" /></button>
            <div className="menu-wrap">
              <button className="tb-text" title="导出" onClick={(event) => { event.stopPropagation(); setMenu(menu === "export" ? null : "export"); }}><Icon name="export" size={15} />导出</button>
              {menu === "export" && (
                <div className="popover export-menu" onClick={(event) => event.stopPropagation()}>
                  <button onClick={() => { setMenu(null); void exportPptx(); }}><b>.pptx</b><span>标准演示文稿</span></button>
                  <button onClick={() => { setMenu(null); void exportPresentationPdf(false); }}><b>.pdf</b><span>幻灯片 PDF</span></button>
                  <button onClick={() => { setMenu(null); void exportPresentationPdf(true); }}><b>.pdf</b><span>含备注 PDF</span></button>
                  <button onClick={() => { setMenu(null); void exportHandout(2); }}><b>.pdf</b><span>讲义 · 2 页/张</span></button>
                  <button onClick={() => { setMenu(null); void exportHandout(4); }}><b>.pdf</b><span>讲义 · 4 页/张</span></button>
                  <button onClick={() => { setMenu(null); void exportHandout(6); }}><b>.pdf</b><span>讲义 · 6 页/张</span></button>
                  <button onClick={() => { setMenu(null); void exportCurrentPng(); }}><b>.png</b><span>当前页 PNG</span></button>
                  <button onClick={() => { setMenu(null); void exportPngs(); }}><b>.png</b><span>逐页 PNG</span></button>
                  <button onClick={() => { setMenu(null); void exportHtml(); }}><b>.html</b><span>自包含放映包</span></button>
                </div>
              )}
            </div>
            <button className="tb-icon save" title="保存 Ctrl+S" onClick={(event) => { event.stopPropagation(); void save(); }}><Icon name="save" /></button>
            <button className="present-button" onClick={(event) => { event.stopPropagation(); startPresent(index); }}><Icon name="play" size={14} />放映<span>F5</span></button>
          </div>
        </div>

        <div className="ribbon-tabs" role="tablist" aria-label="功能区">
          {ribbonTabs.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={ribbonTab === tab.id}
              className={ribbonTab === tab.id ? "active" : ""}
              onClick={(event) => { event.stopPropagation(); setMenu(null); setRibbonTab(tab.id); }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="ribbon" role="tabpanel" aria-label={ribbonTabs.find((tab) => tab.id === ribbonTab)?.label}>
          {ribbonTab === "home" && (
            <>
              <RibbonGroup label="对象">
                <RibbonAction variant="large" icon="duplicate" label="复制对象" disabled={!selectedIds.length} onClick={duplicateSelected} />
                <RibbonStack>
                  <RibbonAction icon="trash" label="删除对象" disabled={!selectedIds.length} onClick={deleteSelected} />
                </RibbonStack>
              </RibbonGroup>
              <RibbonGroup label="幻灯片">
                <RibbonAction variant="large" icon="plus" label="新建" onClick={addSlide} />
                <RibbonStack>
                  <RibbonAction icon="slide" label="复制页" onClick={() => duplicateSlide(index)} />
                  <RibbonAction icon="trash" label="删除页" disabled={deck.slides.length <= 1} onClick={() => deleteSlide(index)} />
                </RibbonStack>
              </RibbonGroup>
              <RibbonGroup label="分节">
                <div className="rb-field" title="给这一页起节名，它就成为新一节的起点">
                  <input
                    className="rb-input"
                    value={sectionDraft}
                    placeholder="节名，如「市场分析」"
                    aria-label="当前页所属节名"
                    onChange={(event) => setSectionDraft(event.target.value)}
                    onBlur={commitSection}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        commitSection();
                        event.currentTarget.blur();
                      }
                    }}
                  />
                </div>
                <RibbonStack>
                  <RibbonAction icon="slide" label="设为起点" onClick={commitSection} />
                  <RibbonAction
                    icon="trash"
                    label="清除节"
                    onClick={() => {
                      setSectionDraft("");
                      patchSlide({ section: undefined });
                    }}
                  />
                </RibbonStack>
              </RibbonGroup>
              <RibbonGroup label="字体">
                <div className="rb-font-row">
                  <button className={`rb-format${(selected?.fontWeight ?? 400) >= 700 ? " active" : ""}`} disabled={!hasText} title="加粗" aria-label="加粗" onClick={() => selected && patchElement(selected.id, { fontWeight: (selected.fontWeight ?? 400) >= 700 ? 400 : 700 })}><b>B</b></button>
                  <button className={`rb-format italic${selected?.italic ? " active" : ""}`} disabled={!hasText} title="斜体" aria-label="斜体" onClick={() => selected && patchElement(selected.id, { italic: !selected.italic })}><i>I</i></button>
                  <button className={`rb-format underline${selected?.underline ? " active" : ""}`} disabled={!hasText} title="下划线" aria-label="下划线" onClick={() => selected && patchElement(selected.id, { underline: !selected.underline })}><u>U</u></button>
                  <button className={`rb-format strike${selected?.strike ? " active" : ""}`} disabled={!hasText} title="删除线" aria-label="删除线" onClick={() => selected && patchElement(selected.id, { strike: !selected.strike })}><s>S</s></button>
                  <button className={`rb-format bullet${selected?.bullet ? " active" : ""}`} disabled={!hasText} title="项目符号" aria-label="项目符号" onClick={() => selected && patchElement(selected.id, { bullet: !selected.bullet })}>•</button>
                  <input
                    className="rb-size"
                    type="number"
                    min={8}
                    max={200}
                    aria-label="字号"
                    disabled={!hasText}
                    value={hasText ? Math.round(selected?.fontSize ?? 28) : 28}
                    onChange={(event) => selected && patchElement(selected.id, { fontSize: Math.max(8, Math.min(200, Number(event.target.value) || 28) )}, false)}
                    onBlur={() => selected && patchElement(selected.id, {}, true)}
                  />
                  <RibbonAction variant="icon" icon="up" label="增大字号" hint="增大字号" disabled={!hasText} onClick={() => selected && patchElement(selected.id, { fontSize: Math.min(200, Math.round((selected.fontSize ?? 28) + 2)) })} />
                  <RibbonAction variant="icon" icon="down" label="减小字号" hint="减小字号" disabled={!hasText} onClick={() => selected && patchElement(selected.id, { fontSize: Math.max(8, Math.round((selected.fontSize ?? 28) - 2)) })} />
                </div>
              </RibbonGroup>
              <RibbonGroup label="对齐">
                <div className="rb-baseline-row" role="group" aria-label="对齐基准">
                  <button
                    className={`rb-choice${alignBaseline === "page" ? " active" : ""}`}
                    aria-pressed={alignBaseline === "page"}
                    title="对齐基准：相对整页"
                    onClick={() => setAlignBaseline("page")}
                  >页面</button>
                  <button
                    className={`rb-choice${alignBaseline === "selection" ? " active" : ""}`}
                    aria-pressed={alignBaseline === "selection"}
                    title="对齐基准：相对选区包围盒"
                    onClick={() => setAlignBaseline("selection")}
                  >选区</button>
                </div>
                <div className="rb-grid-6">
                  <RibbonAction variant="icon" icon="alignLeft" label="左对齐" hint="左对齐" disabled={!selectedIds.length} onClick={() => alignSelected("left")} />
                  <RibbonAction variant="icon" icon="alignCenterH" label="水平居中" hint="水平居中" disabled={!selectedIds.length} onClick={() => alignSelected("centerH")} />
                  <RibbonAction variant="icon" icon="alignRight" label="右对齐" hint="右对齐" disabled={!selectedIds.length} onClick={() => alignSelected("right")} />
                  <RibbonAction variant="icon" icon="alignTop" label="顶端对齐" hint="顶端对齐" disabled={!selectedIds.length} onClick={() => alignSelected("top")} />
                  <RibbonAction variant="icon" icon="alignMiddle" label="垂直居中" hint="垂直居中" disabled={!selectedIds.length} onClick={() => alignSelected("middle")} />
                  <RibbonAction variant="icon" icon="alignBottom" label="底端对齐" hint="底端对齐" disabled={!selectedIds.length} onClick={() => alignSelected("bottom")} />
                </div>
                <div className="rb-distribute-row" role="group" aria-label="等间距分布">
                  <RibbonAction variant="icon" icon="distributeH" label="横向分布" hint="横向等间距分布（需 3 个及以上对象）" disabled={selectedElements.length < 3} onClick={() => distributeSelected("h")} />
                  <RibbonAction variant="icon" icon="distributeV" label="纵向分布" hint="纵向等间距分布（需 3 个及以上对象）" disabled={selectedElements.length < 3} onClick={() => distributeSelected("v")} />
                </div>
              </RibbonGroup>
              <RibbonGroup label="排列">
                <RibbonStack>
                  <RibbonAction icon="up" label="上移一层" disabled={!selected} onClick={() => layerSelected(1)} />
                  <RibbonAction icon="down" label="下移一层" disabled={!selected} onClick={() => layerSelected(-1)} />
                </RibbonStack>
                <RibbonStack>
                  <RibbonAction icon="toFront" label="置于顶层" disabled={!selected} onClick={() => layerSelectedTo("front")} />
                  <RibbonAction icon="toBack" label="置于底层" disabled={!selected} onClick={() => layerSelectedTo("back")} />
                </RibbonStack>
                <RibbonStack>
                  <RibbonAction icon="group" label="组合" hint="至少选两个对象" disabled={selectedIds.length < 2} onClick={groupSelected} />
                  <RibbonAction icon="ungroup" label="取消组合" disabled={groupCount === 0} onClick={ungroupSelected} />
                </RibbonStack>
              </RibbonGroup>
              <RibbonGroup label="编辑">
                <RibbonAction variant="large" icon="search" label="查找" hint="查找替换 Ctrl+F" onClick={() => setFindOpen(true)} />
                <RibbonStack>
                  <RibbonAction icon="brush" label="格式刷" hint="取当前对象格式，再点击目标应用" active={Boolean(formatBrush)} disabled={!selected} onClick={grabFormat} />
                  <RibbonAction icon="notes" label="备注" active={notesOpen} onClick={() => setNotesOpen((value) => !value)} />
                  <RibbonAction icon="transition" label="替换" hint="查找并替换" onClick={() => setFindOpen(true)} />
                </RibbonStack>
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "insert" && (
            <>
              <RibbonGroup label="文本">
                <RibbonAction variant="large" icon="text" label="文本框" hint="插入文字 T" onClick={addText} />
              </RibbonGroup>
              <RibbonGroup label="形状">
                <div className="rb-shape-row">
                  {shapeOptions.map((option) => (
                    <button key={option.shape} className="rb-shape" title={option.label} aria-label={option.label} onClick={() => addShape(option.shape)}>{option.glyph}</button>
                  ))}
                </div>
              </RibbonGroup>
              <RibbonGroup label="插图">
                <RibbonAction variant="large" icon="image" label="图片" onClick={() => void insertImage()} />
                <RibbonAction variant="large" icon="table" label="表格" onClick={addTable} />
              </RibbonGroup>
              <RibbonGroup label="图表">
                <RibbonAction variant="large" icon="chart" label="图表" hint="插入原生可编辑图表" onClick={() => addChart("column")} />
                <div className="rb-shape-row">
                  {([
                    ["column", "柱"], ["bar", "条"], ["line", "线"], ["area", "面"], ["radar", "雷"], ["pie", "饼"], ["doughnut", "环"],
                  ] as [ChartKind, string][]).map(([kind, glyph]) => (
                    <button key={kind} className="rb-shape" title={`${glyph}图`} aria-label={`${glyph}图`} onClick={() => addChart(kind)}>{glyph}</button>
                  ))}
                </div>
              </RibbonGroup>
              <RibbonGroup label="版式">
                <div className="rb-layout-row">
                  {(["title", "content", "two", "image", "blank"] as LayoutKind[]).map((layout) => (
                    <button key={layout} className={`rb-layout${slide?.layout === layout ? " active" : ""}`} onClick={() => applyLayout(layout)}>
                      {({ title: "标题", content: "内容", two: "两栏", image: "图片", blank: "空白" } as Record<string, string>)[layout]}
                    </button>
                  ))}
                </div>
              </RibbonGroup>
              <RibbonGroup label="幻灯片">
                <RibbonAction variant="large" icon="plus" label="新建页" onClick={addSlide} />
                <RibbonAction icon="duplicate" label="复制当前页" onClick={() => duplicateSlide(index)} />
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "design" && (
            <>
              <RibbonGroup label="主题">
                <div className="rb-theme-row">
                  {THEMES.map((item) => (
                    <button key={item.id} className={`rb-theme${deck.theme === item.id ? " active" : ""}`} onClick={() => applyTheme(item.id)} title={item.name}>
                      <span className="theme-dots"><i style={{ background: item.bg }} /><i style={{ background: item.text }} /><i style={{ background: item.accent }} /></span>
                      <span>{item.name}</span>
                    </button>
                  ))}
                </div>
              </RibbonGroup>
              <RibbonGroup label="画布">
                <div className="rb-stack horizontal">
                  <button className={`rb-choice${deck.width === 960 ? " active" : ""}`} onClick={() => setAspect(960, 720)}>4:3</button>
                  <button className={`rb-choice${deck.width === 1280 ? " active" : ""}`} onClick={() => setAspect(1280, 720)}>16:9</button>
                </div>
              </RibbonGroup>
              <RibbonGroup label="页面元素">
                <div className="rb-stack horizontal">
                  <button className={`rb-choice${deck.showSlideNumber ? " active" : ""}`} onClick={() => patchDeck({ showSlideNumber: !deck.showSlideNumber })}>页码 {deck.showSlideNumber ? "开" : "关"}</button>
                  <label className="rb-field" title="第一页显示的页码">
                    <span>起始</span>
                    <input
                      className="rb-input num"
                      type="number"
                      min={1}
                      value={deck.numberStart ?? 1}
                      aria-label="页码起始值"
                      onChange={(event) => patchDeck({ numberStart: Math.max(1, Number(event.target.value) || 1) })}
                    />
                  </label>
                  <input className="rb-input" value={deck.footer ?? ""} placeholder="页脚文本" aria-label="页脚文本" onChange={(event) => patchDeck({ footer: event.target.value })} />
                </div>
              </RibbonGroup>
              <RibbonGroup label="背景">
                <div className="rb-stack horizontal">
                  <input className="rb-color" type="color" value={slide?.background ?? "#fffdf9"} aria-label="页面背景色" onChange={(event) => patchSlide({ background: event.target.value, backgroundGradient: undefined, backgroundImage: undefined }, false)} onBlur={() => patchSlide({}, true)} />
                  <button className="rb-choice" onClick={() => patchSlide({ background: undefined, backgroundGradient: undefined, backgroundImage: undefined })}>跟随主题</button>
                </div>
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "transition" && (
            <>
              <RibbonGroup label="切换效果">
                {transitionOptions.map((option) => (
                  <button key={option.id} className={`rb-transition${slide?.transition === option.id ? " active" : ""}`} onClick={() => patchSlide({ transition: option.id })} title={`应用${option.label}`}>
                    <Icon name="transition" size={16} /><span>{option.label}</span>
                  </button>
                ))}
              </RibbonGroup>
              {(slide?.transition === "push" || slide?.transition === "wipe") && (
                <RibbonGroup label="方向">
                  <div className="rb-stack horizontal">
                    {transitionDirOptions.map((option) => (
                      <button key={option.id} className={`rb-choice${slide.transitionDir === option.id ? " active" : ""}`} onClick={() => patchSlide({ transitionDir: option.id })}>{option.label}</button>
                    ))}
                  </div>
                </RibbonGroup>
              )}
              <RibbonGroup label="应用范围">
                <RibbonAction variant="large" icon="transition" label="应用到全部" hint="把当前页的切换效果与方向应用到所有页" onClick={() => slide && applyTransitionAll(slide.transition, slide.transitionDir)} />
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "animation" && (
            <>
              <RibbonGroup label="动画效果">
                {animationOptions.map((option) => (
                  <button
                    key={option.id}
                    className={`rb-transition${(option.id === "none" ? !selectedAnimation : selectedAnimation?.kind === option.id) ? " active" : ""}`}
                    disabled={!selected}
                    onClick={() => setSelectedAnimation(option.id)}
                  >
                    <Icon name="animation" size={16} /><span>{option.label}</span>
                  </button>
                ))}
              </RibbonGroup>
              <RibbonGroup label="持续时间">
                <div className="rb-stack horizontal">
                  {([350, 500, 800] as const).map((duration) => (
                    <button key={duration} className={`rb-choice${selectedAnimation?.duration === duration ? " active" : ""}`} disabled={!selectedAnimation} onClick={() => selected && patchElement(selected.id, { animation: { ...selectedAnimation!, duration } })}>{duration / 1000}s</button>
                  ))}
                </div>
              </RibbonGroup>
              <RibbonGroup label="动画顺序">
                <div className="rb-stack horizontal">
                  <button className="rb-choice" disabled={!selectedAnimation} onClick={() => moveSelectedAnimation("first")}>排到最前</button>
                  <button className="rb-choice" disabled={!selectedAnimation} onClick={() => moveSelectedAnimation("last")}>排到最后</button>
                </div>
              </RibbonGroup>
              <RibbonGroup label="预览">
                <RibbonAction variant="large" icon="play" label="预览当前页" onClick={() => startPresent(index)} />
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "show" && (
            <>
              <RibbonGroup label="开始放映">
                <RibbonAction variant="large" icon="play" label="从头放映" hint="F5" onClick={() => startPresent(0)} />
                <RibbonAction variant="large" icon="screen" label="从当前页" hint="Shift+F5" onClick={() => startPresent(index)} />
                <RibbonAction variant="large" icon="speaker" label="讲者视图" onClick={() => startPresent(index, false, true)} />
              </RibbonGroup>
              <RibbonGroup label="排练与计时">
                <RibbonAction variant="large" icon="clock" label="排练计时" hint="放映一遍，自动记录每页停留时间" onClick={() => startPresent(0, true)} />
                <RibbonAction variant="large" icon="clock" label="使用计时" active={Boolean(deck.useTimings)} hint="按排练得到的时长自动翻页" onClick={() => patchDeck({ useTimings: !deck.useTimings })} />
                <RibbonAction variant="large" icon="loop" label="循环放映" active={Boolean(deck.loop)} hint="播完最后一页自动回到第一页" onClick={() => patchDeck({ loop: !deck.loop })} />
                <RibbonAction variant="large" icon="eye" label={slide?.hidden ? "取消隐藏" : "隐藏当前页"} hint="放映时跳过这一页" active={Boolean(slide?.hidden)} onClick={() => slide && patchSlide({ hidden: !slide.hidden })} />              </RibbonGroup>
              <RibbonGroup label="放映设置">
                <div className="rb-stack horizontal">
                  <button className={`rb-choice${deck.showSlideNumber ? " active" : ""}`} onClick={() => patchDeck({ showSlideNumber: !deck.showSlideNumber })}>页码 {deck.showSlideNumber ? "开" : "关"}</button>
                  <button className={`rb-choice${notesOpen ? " active" : ""}`} onClick={() => setNotesOpen((value) => !value)}>备注 {notesOpen ? "开" : "关"}</button>
                </div>
                <div className="rb-stats">
                  <span>已记录 <b>{deck.slides.filter((item) => item.durationSec).length}</b> / {deck.slides.length} 页</span>
                  <span>总时长 <b>{(() => { const total = deck.slides.reduce((sum, item) => sum + (item.durationSec ?? 0), 0); return total >= 60 ? Math.round(total / 60) : total; })()}</b> {deck.slides.reduce((sum, item) => sum + (item.durationSec ?? 0), 0) >= 60 ? "分" : "秒"}</span>
                </div>
              </RibbonGroup>
              <RibbonGroup label="输出">
                <RibbonAction icon="export" label="PPTX" onClick={() => void exportPptx()} />
                <RibbonAction icon="export" label="PDF" onClick={() => void exportPresentationPdf(false)} />
                <RibbonAction icon="export" label="讲义 4页" onClick={() => void exportHandout(4)} />
                <RibbonAction icon="export" label="PNG" onClick={() => void exportPngs()} />
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "review" && (
            <>
              <RibbonGroup label="校对">
                <RibbonAction variant="large" icon="search" label="查找 / 替换" hint="Ctrl+F" onClick={() => setFindOpen(true)} />
              </RibbonGroup>
              <RibbonGroup label="备注">
                <RibbonAction variant="large" icon="notes" label={notesOpen ? "收起备注" : "显示备注"} active={notesOpen} onClick={() => setNotesOpen((value) => !value)} />
              </RibbonGroup>
              <RibbonGroup label="文档统计">
                <div className="rb-stats">
                  <span><b>{deck.slides.length}</b> 页</span>
                  <span><b>{textCount}</b> 字</span>
                  <span><b>{slide?.elements.length ?? 0}</b> 个对象</span>
                  <span><b>{deck.slides.reduce((sum, item) => sum + (item.notes?.length ?? 0), 0)}</b> 字备注</span>
                </div>
              </RibbonGroup>
            </>
          )}

          {ribbonTab === "view" && (
            <>
              <RibbonGroup label="缩放">
                <RibbonAction variant="large" icon="zoomOut" label="缩小" onClick={() => setZoom((value) => Math.max(0.25, Math.round((value - 0.1) * 100) / 100))} />
                <RibbonAction variant="large" icon="zoomIn" label="放大" onClick={() => setZoom((value) => Math.min(1.5, Math.round((value + 0.1) * 100) / 100))} />
                <RibbonStack>
                  <button className="rb-choice" onClick={() => setZoom(1)}>100%</button>
                  <button className="rb-choice" onClick={() => window.dispatchEvent(new Event("resize"))}>适应窗口</button>
                </RibbonStack>
              </RibbonGroup>
              <RibbonGroup label="窗格">
                <RibbonAction variant="large" icon="columns" label={showThumbs ? "隐藏缩略图" : "显示缩略图"} active={showThumbs} onClick={() => setShowThumbs((value) => !value)} />
                <RibbonAction variant="large" icon="notes" label={notesOpen ? "隐藏备注" : "显示备注"} active={notesOpen} onClick={() => setNotesOpen((value) => !value)} />
              </RibbonGroup>
              <RibbonGroup label="画布">
                <div className="rb-stack horizontal">
                  <button className={`rb-choice${deck.width === 960 ? " active" : ""}`} onClick={() => setAspect(960, 720)}>4:3</button>
                  <button className={`rb-choice${deck.width === 1280 ? " active" : ""}`} onClick={() => setAspect(1280, 720)}>16:9</button>
                </div>
              </RibbonGroup>
            </>
          )}
        </div>
      </header>

      <div className={`editor-body${showThumbs ? ` thumbs-${thumbSize}` : " no-thumbs"}`}>
        <Thumbnails
          deck={deck} index={index} selected={slideSel}
          onPick={pickSlide}
          onAdd={addSlide} onReorder={reorderSlides} onDuplicate={duplicateSlide} onDelete={deleteSlide}
          onDeleteSelected={deleteSelectedSlides} onDuplicateSelected={duplicateSelectedSlides} onClearSelected={() => setSlideSel([])}
          onHideSelected={() => setSelectedHidden(true)}
          onShowSelected={() => setSelectedHidden(false)}
          size={thumbSize} onSize={setThumbSize}
        />
        <main className="stage-column">
          <div className="stage-topline">
            <span className="stage-label">第 {index + 1} 页 · {slide?.layout === "title" ? "标题页" : slide?.layout === "content" ? "内容页" : slide?.layout === "two" ? "两栏" : slide?.layout === "image" ? "图片页" : "空白页"}</span>
            <span className="stage-theme">{theme.name} · {deck.width}×{deck.height}</span>
          </div>
          <CanvasStage
            deck={deck} slide={slide} pageNumber={index + 1} totalPages={deck.slides.length}
            selectedIds={selectedIds} activeId={selectedId} editingId={editingId}
            onSelect={(ids) => {
              if (formatBrush && ids.length === 1) {
                applyFormatBrush(slide.elements.find((element) => element.id === ids[0]));
              }
              setSelection(ids); setEditingId(null);
            }}
            onToggle={toggleSelect}
            onEdit={setEditingId}
            onBeforeChange={() => pushHistory("canvas")}
            onElements={(elements) => updateSlide((current) => ({ ...current, elements }))}
            onZoom={setZoom}
            onAlign={alignSelected} onDistribute={distributeSelected}
          />
          {notesOpen && (
            <div className="notes-drawer">
              <div className="notes-head">
                <Icon name="notes" />
                <span>讲者备注 · 第 {index + 1} 页</span>
                <div className="notes-tools">
                  <button
                    onClick={() => void copyNotes("page")}
                    disabled={!(slide?.notes ?? "").trim()}
                    title="复制本页讲稿"
                  >
                    复制本页
                  </button>
                  <button
                    onClick={() => void copyNotes("all")}
                    disabled={!deck.slides.some((item) => (item.notes ?? "").trim())}
                    title="复制全部讲稿（带页码标题）"
                  >
                    复制全部
                  </button>
                  <button onClick={() => setNotesOpen(false)}>收起</button>
                </div>
              </div>
              <textarea value={slide?.notes ?? ""} placeholder="写在这一页的讲稿、提醒或时间点，放映时在讲者视图可见" onChange={(event) => patchSlide({ notes: event.target.value })} />
              <div className="notes-foot">
                <span>本页 {notesCount} 字 · 约 {speakTime(notesCount)}</span>
                <span>全篇 {deckNotesCount} 字 · 约 {speakTime(deckNotesCount)}</span>
              </div>
            </div>
          )}
        </main>
        <Inspector
          deck={deck} slide={slide} selected={selected}
          selectedIds={selectedIds} selectionBbox={selectionBbox}
          onPatchElement={patchElement} onPatchSlide={patchSlide}
          onPatchDeck={patchDeck} onAspect={setAspect} onAlign={alignSelected} onDistribute={distributeSelected}
          onAlignBaseline={alignBaseline} onSetAlignBaseline={setAlignBaseline}
          onLayerEdge={layerSelectedTo}
          onDelete={deleteSelected} onDuplicate={duplicateSelected} onLayer={layerSelected}
          onTheme={applyTheme} onLayout={applyLayout} onReplaceImage={() => selected && void insertImage(selected.id)}
          onCropImage={cropImage} onFitImage={fitImage} onManualCrop={(id) => void openManualCrop(id)}
          onClearCrop={(id) => patchElement(id, { crop: undefined }, true)} onResizeTable={resizeTableElement}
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

      {cropTarget ? (
        <CropDialog
          src={cropTarget.src}
          naturalW={cropTarget.naturalW}
          naturalH={cropTarget.naturalH}
          frameW={cropTarget.frameW}
          frameH={cropTarget.frameH}
          initial={cropTarget.initial}
          onCancel={() => setCropTarget(null)}
          onApply={applyManualCrop}
        />
      ) : null}

      <footer className="statusbar">
        <span>{deck.slides.length} 页 · 第 {index + 1} 页</span>
        <span className="status-mid">{selectedIds.length > 1
          ? `已选 ${selectedIds.length} 个对象 · ${Math.round(selectionBbox?.w ?? 0)}×${Math.round(selectionBbox?.h ?? 0)}`
          : selected ? `${selected.type === "text" ? "文字" : selected.type === "shape" ? "形状" : selected.type === "image" ? "图片" : selected.type === "chart" ? "图表" : "表格"} · ${Math.round(selected.w)}×${Math.round(selected.h)}` : "未选中对象"}</span>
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

