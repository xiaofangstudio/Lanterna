export type ThemeId = "ember" | "midnight" | "forest" | "slate" | "sunrise" | "mono";

export type Theme = {
  id: ThemeId;
  name: string;
  bg: string;
  panel: string;
  text: string;
  muted: string;
  accent: string;
  soft: string;
  font: string;
  titleFont: string;
  decor: string;
};

export type ShapeKind = "rect" | "roundRect" | "ellipse" | "triangle" | "arrow" | "line" | "star" | "pentagon" | "hexagon" | "chevron" | "cylinder" | "diamond";
export type AnimKind = "fade" | "fly" | "zoom";
export type TransitionKind = "fade" | "push" | "wipe" | "none";
export type TransitionDirection = "up" | "down" | "left" | "right";
export type LayoutKind = "title" | "content" | "two" | "image" | "blank";
export type ImageFit = "stretch" | "cover";
export type ChartKind = "column" | "bar" | "line" | "area" | "pie" | "doughnut" | "radar";
export type ChartSeries = { name: string; values: number[] };
export type ChartSpec = { kind: ChartKind; categories: string[]; series: ChartSeries[]; showLegend: boolean; showValues: boolean };

export type ImageCrop = { x: number; y: number; w: number; h: number };

export type Animation = { kind: AnimKind; delay: number; duration: number; order: number };

export type TableMerge = { row: number; col: number; rows: number; cols: number };

export type TextRun = {
  text: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSize?: number;
  fontFace?: string;
  /** 西文/数字单独用的字体（原稿 a:latin），不填就跟 fontFace 走 */
  fontFaceLatin?: string;
  highlight?: string;
};

export type TextParagraph = {
  runs: TextRun[];
  align?: "left" | "center" | "right";
  lineHeight?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  bullet?: string;
};

export type SlideElement = {
  id: string;
  type: "text" | "shape" | "image" | "table" | "chart";
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  paragraphs?: TextParagraph[];
  fontSize?: number;
  fontWeight?: number;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  bullet?: boolean;
  lineHeight?: number;
  color?: string;
  fontFace?: string;
  /** 西文/数字的默认字体（原稿 a:latin） */
  fontFaceLatin?: string;
  textStroke?: string;
  textStrokeWidth?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  /** 原稿 bodyPr 的四边内边距（px），缺省按 OOXML 默认值 */
  insets?: { l: number; t: number; r: number; b: number };
  fill?: string;
  fillGradient?: { angle: number; stops: { pos: number; color: string }[] };
  stroke?: string;
  strokeWidth?: number;
  shape?: ShapeKind;
  src?: string;
  video?: string;
  /** 原稿 p:timing 里视频是自动播放（进入本页即播），不是点击才播 */
  autoplay?: boolean;
  audio?: string;
  naturalW?: number;
  naturalH?: number;
  crop?: ImageCrop;
  rounding?: number;
  shadow?: "none" | "soft" | "strong";
  opacity?: number;
  flipH?: boolean;
  flipV?: boolean;
  borderWidth?: number;
  fit?: ImageFit;
  rows?: string[][];
  /** 原稿每行高度（相对值，按总和缩放到表格高度）；缺省均分 */
  rowHeights?: number[];
  /** 单元格底色，和 rows 同形；null 表示透明 */
  cellFills?: (string | null)[][];
  cellColors?: (string | null)[][];
  /** 表格线：原稿里几乎都是统一黑色 0.5pt，统一存一份即可 */
  tableBorder?: { color: string; width: number };
  colWidths?: number[];
  merges?: TableMerge[];
  chart?: ChartSpec;
  placeholder?: string;
  rotation?: number;
  groupId?: string;
  animation?: Animation;
};

export type Slide = {
  id: string;
  layout: LayoutKind;
  transition: TransitionKind;
  transitionDir?: TransitionDirection;
  background?: string;
  backgroundGradient?: { angle: number; stops: { pos: number; color: string }[] };
  backgroundImage?: string;
  notes: string;
  durationSec?: number;
  hidden?: boolean;
  section?: string;
  elements: SlideElement[];
};

export type Deck = {
  version: number;
  title: string;
  theme: ThemeId;
  width: number;
  height: number;
  showSlideNumber?: boolean;
  numberStart?: number;
  footer?: string;
  useTimings?: boolean;
  loop?: boolean;
  slides: Slide[];
};

export const THEMES: Theme[] = [
  {
    id: "ember", name: "赤陶", bg: "#fff8f2", panel: "#ffffff", text: "#2a1e14", muted: "#8a7565",
    accent: "#e8590c", soft: "#ffe4d4", font: "PingFang SC", titleFont: "PingFang SC", decor: "#f6c1a2"
  },
  {
    id: "midnight", name: "午夜", bg: "#111827", panel: "#1b2537", text: "#f3f6ff", muted: "#a5b0c7",
    accent: "#ffa94d", soft: "#3a2a18", font: "PingFang SC", titleFont: "PingFang SC", decor: "#334155"
  },
  {
    id: "forest", name: "松林", bg: "#f4f9f4", panel: "#ffffff", text: "#193126", muted: "#70877a",
    accent: "#2f8f5b", soft: "#dff0e6", font: "Source Han Serif SC", titleFont: "Source Han Serif SC", decor: "#a8cfb8"
  },
  {
    id: "slate", name: "岩蓝", bg: "#f3f6fb", panel: "#ffffff", text: "#1f2937", muted: "#77839a",
    accent: "#3b6ea8", soft: "#dfeaf7", font: "PingFang SC", titleFont: "PingFang SC", decor: "#b7cbe0"
  },
  {
    id: "sunrise", name: "日出", bg: "#fffaf0", panel: "#ffffff", text: "#3b2a14", muted: "#927b57",
    accent: "#f08a24", soft: "#ffe9c7", font: "PingFang SC", titleFont: "PingFang SC", decor: "#f4c98a"
  },
  {
    id: "mono", name: "黑白", bg: "#f7f7f5", panel: "#ffffff", text: "#1c1c1a", muted: "#7a7a74",
    accent: "#1c1c1a", soft: "#e7e7e2", font: "PingFang SC", titleFont: "PingFang SC", decor: "#cdcdc6"
  },
];

export const themeOf = (deck: Deck): Theme => THEMES.find((theme) => theme.id === deck.theme) ?? THEMES[0];

export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const freshDeck = (title = "未命名演示"): Deck => ({
  version: 1,
  title,
  theme: "ember",
  width: 1280,
  height: 720,
  showSlideNumber: false,
  footer: "",
  slides: [
    layoutSlide("title", "ember"),
    layoutSlide("content", "ember"),
    layoutSlide("two", "ember"),
  ],
});

export function layoutSlide(kind: LayoutKind, themeId: ThemeId = "ember", width = 1280): Slide {
  const theme = THEMES.find((item) => item.id === themeId) ?? THEMES[0];
  const base: Slide = {
    id: uid("slide"), layout: kind, transition: "fade", notes: "",
    elements: [],
  };
  const title = (text: string, y = 210, size = 76): SlideElement => ({
    id: uid("text"), type: "text", x: 110, y, w: 1060, h: 110, text, fontSize: size,
    fontWeight: 700, color: "text", align: "left", valign: "top", placeholder: text,
  });
  const rule: SlideElement = {
    id: uid("shape"), type: "shape", x: 110, y: 350, w: 96, h: 7, shape: "rect", fill: "accent",
  };
  if (kind === "title") {
    base.elements = [
      title("演示标题", 210, 78),
      { ...rule },
      { id: uid("text"), type: "text", x: 110, y: 382, w: 820, h: 70, text: "副标题或一句说明", fontSize: 30, color: "muted" },
    ];
  } else if (kind === "content") {
    base.elements = [
      title("本页标题", 80, 50),
      { ...rule, y: 152, w: 72, h: 5 },
      {
        id: uid("text"), type: "text", x: 110, y: 198, w: 1060, h: 430,
        text: "要点一：把一句话讲清楚\n要点二：一页只讲一件事\n要点三：留白比堆满更有力",
        fontSize: 30, color: "text", lineHeight: 1.65,
      },
    ];
  } else if (kind === "two") {
    base.elements = [
      title("两栏对照", 64, 52),
      { ...rule, y: 140, w: 72, h: 5 },
      { id: uid("shape"), type: "shape", x: 110, y: 190, w: 480, h: 400, shape: "roundRect", fill: "soft" },
      { id: uid("shape"), type: "shape", x: 690, y: 190, w: 480, h: 400, shape: "roundRect", fill: "soft" },
      { id: uid("text"), type: "text", x: 146, y: 222, w: 408, h: 70, text: "左栏标题", fontSize: 32, fontWeight: 700, color: "accent" },
      { id: uid("text"), type: "text", x: 146, y: 302, w: 408, h: 250, text: "左栏内容", fontSize: 24, color: "text" },
      { id: uid("text"), type: "text", x: 726, y: 222, w: 408, h: 70, text: "右栏标题", fontSize: 32, fontWeight: 700, color: "accent" },
      { id: uid("text"), type: "text", x: 726, y: 302, w: 408, h: 250, text: "右栏内容", fontSize: 24, color: "text" },
    ];
  } else if (kind === "image") {
    base.elements = [
      title("图片页标题", 64, 48),
      { ...rule, y: 140, w: 72, h: 5 },
      { id: uid("shape"), type: "shape", x: 110, y: 188, w: 1060, h: 440, shape: "roundRect", fill: "soft", stroke: "decor" },
      { id: uid("text"), type: "text", x: 110, y: 360, w: 1060, h: 80, text: "双击图片占位，或从工具栏插入图片", fontSize: 24, color: "muted", align: "center" },
    ];
  } else {
    base.elements = [];
  }
  if (width !== 1280) {
    const scaleX = width / 1280;
    base.elements = base.elements.map((element) => ({
      ...element,
      x: Math.round(element.x * scaleX),
      w: Math.round(element.w * scaleX),
      ...(element.fontSize ? { fontSize: Math.round(element.fontSize * scaleX * 10) / 10 } : {}),
    }));
  }
  return base;
}

export const cloneDeck = (deck: Deck): Deck => JSON.parse(JSON.stringify(deck)) as Deck;
export const cloneSlide = (slide: Slide): Slide => JSON.parse(JSON.stringify(slide)) as Slide;
