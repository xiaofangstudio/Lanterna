import puppeteer from "puppeteer-core";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";

const CDP = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const RELEASE = process.env.LANTERNA_RELEASE === "1";
const ROOT = path.resolve("review-1.0");
const P = (name) => path.join(ROOT, name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
let passed = 0;
let failed = 0;
function ok(name, detail = "") {
  passed++;
  log.push(`PASS ${name}${detail ? ` · ${detail}` : ""}`);
  console.log(`PASS ${name}${detail ? ` · ${detail}` : ""}`);
}
function fail(name, error) {
  failed++;
  log.push(`FAIL ${name} · ${error}`);
  console.error(`FAIL ${name} · ${error}`);
}
function assert(name, condition, detail = "") {
  if (condition) ok(name, detail);
  else throw new Error(`${name} ${detail}`);
}
async function statSize(file) {
  try { return (await fsp.stat(file)).size; } catch { return 0; }
}
async function waitFile(file, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const size = await statSize(file);
    if (size > 0) return size;
    await sleep(250);
  }
  return 0;
}
async function mainPage(browser) {
  const pages = await browser.pages();
  return pages.find((p) => {
    if (p.url().includes("presenter")) return false;
    if (RELEASE) return p.url().startsWith("tauri://") || p.url().includes("tauri.localhost");
    return p.url().includes("localhost:1430");
  });
}
process.on("unhandledRejection", async (error) => {
  fail("EXCEPTION", error?.stack || String(error));
  await fsp.writeFile(P("e2e-1.0.txt"), `Lanterna 1.0 E2E · PASS ${passed} / FAIL ${failed}\n${log.join("\n")}\n`, "utf8").catch(() => {});
  process.exit(1);
});
async function bridge(page, expression, ...args) {
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
  return page.evaluate(expression, ...args);
}

const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null });
let page = await mainPage(browser);
if (!page) throw new Error("找不到 Lanterna 主页面");

const consoleErrors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (error) => consoleErrors.push(String(error)));

await page.setViewport({ width: 1360, height: 860, deviceScaleFactor: 1 });
await bridge(page, () => window.__lanterna.exitPresent());
await sleep(300);
if (RELEASE) {
  const back = await page.$(".icon-button.back");
  if (back) await back.click();
  await sleep(400);
} else {
  await page.goto("http://localhost:1430/", { waitUntil: "networkidle0" });
}
await bridge(page, () => true);
await sleep(500);

const version = await bridge(page, () => window.__lanterna.version);
assert("版本为 1.3.0", version === "1.3.0", version);
const templates = await page.$$eval(".template-card", (nodes) => nodes.length);
assert("欢迎页六套模板", templates === 6, `${templates} 套`);
await page.screenshot({ path: P("001-welcome.png") });
ok("欢迎页截图", "1360×860");

await bridge(page, () => window.__lanterna.newDeck("ember"));
await sleep(400);
let state = await bridge(page, () => window.__lanterna.getState());
assert("新建演示三页", state.slideCount === 3, `${state.slideCount} 页`);
assert("主题 ember 生效", state.deck.theme === "ember", state.deck.theme);
await page.screenshot({ path: P("002-deck.png") });
ok("编辑器初始截图", "标题页 + 缩略图 + 属性栏");

await bridge(page, () => window.__lanterna.go(1));
await sleep(250);
state = await bridge(page, () => window.__lanterna.getState());
const body = state.deck.slides[1].elements.find((e) => e.type === "text" && e.fontSize === 30);
await bridge(page, (id) => window.__lanterna.select(id), body.id);
await sleep(200);
await page.screenshot({ path: P("003-selected-text.png") });
const panel = await page.$eval(".inspector", (node) => ({
  width: node.getBoundingClientRect().width,
  scrollWidth: node.scrollWidth,
  clientWidth: node.clientWidth,
}));
assert("属性栏无横向溢出", panel.scrollWidth <= panel.clientWidth + 1, JSON.stringify(panel));

await bridge(page, () => window.__lanterna.select(null));
await bridge(page, () => window.__lanterna.setTheme("midnight"));
await sleep(500);
state = await bridge(page, () => window.__lanterna.getState());
assert("切换午夜主题", state.deck.theme === "midnight", state.deck.theme);
await page.screenshot({ path: P("004-theme-midnight.png") });
await bridge(page, () => window.__lanterna.setTheme("sunrise"));
await sleep(500);
state = await bridge(page, () => window.__lanterna.getState());
assert("切换日出主题", state.deck.theme === "sunrise", state.deck.theme);
await page.screenshot({ path: P("005-theme-sunrise.png") });
await bridge(page, () => window.__lanterna.setTheme("ember"));
await sleep(300);

const added = await bridge(page, () => {
  const before = window.__lanterna.getState().deck.slides[1].elements.length;
  const text = window.__lanterna.addText();
  const shape = window.__lanterna.addShape("roundRect");
  const table = window.__lanterna.addTable();
  window.__lanterna.setText(text.id, "1.0 验收：画布、主题、放映、导出");
  window.__lanterna.setAnimation(text.id, "fade", 150);
  window.__lanterna.setAnimation(shape.id, "zoom", 250);
  return { text, shape, table, before };
});
assert("插入文字/形状/表格", Boolean(added.text?.id && added.shape?.id && added.table?.id), JSON.stringify(Object.keys(added)));
state = await bridge(page, () => window.__lanterna.getState());
assert("元素计数增加 3", state.deck.slides[1].elements.length === added.before + 3, `${added.before} → ${state.deck.slides[1].elements.length}`);

await bridge(page, () => {
  window.__lanterna.setNotes("这一页讲三件事：画布、主题、放映与导出。");
  window.__lanterna.setTransition("push");
});
await sleep(300);

const e2e = P("M15-e2e.pptx");
await fsp.rm(e2e, { force: true });
await bridge(page, (file) => window.__lanterna.save(file), e2e);
const savedSize = await waitFile(e2e);
assert("保存原生 pptx", savedSize > 15000, `${savedSize} B`);
state = await bridge(page, () => window.__lanterna.getState());
assert("保存后脏标记清除", state.dirty === false, String(state.dirty));

await bridge(page, (file) => window.__lanterna.open(file), e2e);
await sleep(1800);
state = await bridge(page, () => window.__lanterna.getState());
assert("重开保留页数", state.slideCount === 3, `${state.slideCount} 页`);
assert("重开保留主题", state.deck.theme === "ember", state.deck.theme);
assert("重开保留备注", state.deck.slides[1].notes.includes("画布"), state.deck.slides[1].notes);
assert("重开保留切换", state.deck.slides[1].transition === "push", state.deck.slides[1].transition);
assert("重开保留动画", state.deck.slides[1].elements.some((e) => e.animation?.kind === "fade"), "fade");
assert("重开保留新增文字", state.deck.slides[1].elements.some((e) => (e.text || "").includes("1.0 验收")), "1.0 验收");

const zip = await JSZip.loadAsync(await fsp.readFile(e2e));
const nativeXml = await zip.file("ppt/lanterna.xml")?.async("string");
assert("pptx 含原生部件", Boolean(nativeXml), "ppt/lanterna.xml");
for (const part of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/_rels/presentation.xml.rels"]) {
  assert(`pptx 含 ${part}`, Boolean(zip.file(part)));
}
const nativeText = Buffer.from(nativeXml.match(/<lanterna[^>]*>([^<]+)<\/lanterna>/)?.[1] || "", "base64").toString("utf8");
const nativeDeck = JSON.parse(nativeText);
assert("原生部件可解析", nativeDeck.slides.length === 3, `${nativeDeck.slides.length} 页`);

// 画布拖动与右下角缩放
await bridge(page, () => window.__lanterna.go(1));
await sleep(200);
state = await bridge(page, () => window.__lanterna.getState());
const target = state.deck.slides[1].elements.find((e) => (e.text || "").includes("1.0 验收"));
await bridge(page, (id) => window.__lanterna.select(id), target.id);
await sleep(150);
const geom = await bridge(page, () => {
  const s = window.__lanterna.getState();
  const el = s.deck.slides[s.index].elements.find((e) => e.id === s.selectedId);
  const r = document.querySelector(".slide-canvas").getBoundingClientRect();
  return { x: el.x, y: el.y, w: el.w, h: el.h, rx: r.x, ry: r.y, rw: r.width };
});
const scale = geom.rw / 1280;
const sx = geom.rx + (geom.x + geom.w / 2) * scale;
const sy = geom.ry + (geom.y + geom.h / 2) * scale;
await page.mouse.move(sx, sy);
await page.mouse.down();
await page.mouse.move(sx + 32, sy + 18, { steps: 8 });
await page.mouse.up();
await sleep(250);
const moved = await bridge(page, () => {
  const s = window.__lanterna.getState();
  return s.deck.slides[s.index].elements.find((e) => e.id === s.selectedId);
});
assert("拖动改变位置", moved.x !== geom.x || moved.y !== geom.y, `${geom.x},${geom.y} → ${moved.x},${moved.y}`);
const handle = await page.$eval(".resize-handle[data-dir='se']", (node) => {
  const r = node.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
});
await page.mouse.move(handle.x, handle.y);
await page.mouse.down();
await page.mouse.move(handle.x + 24, handle.y + 16, { steps: 8 });
await page.mouse.up();
await sleep(250);
const resized = await bridge(page, () => {
  const s = window.__lanterna.getState();
  return s.deck.slides[s.index].elements.find((e) => e.id === s.selectedId);
});
assert("缩放改变尺寸", resized.w !== moved.w || resized.h !== moved.h, `${moved.w}×${moved.h} → ${resized.w}×${resized.h}`);

await bridge(page, () => window.__lanterna.addSlide());
await sleep(250);
state = await bridge(page, () => window.__lanterna.getState());
assert("新建幻灯片", state.slideCount === 4, `${state.slideCount} 页`);

const outPptx = P("M15-export.pptx");
const outPdf = P("M15.pdf");
const outHtml = P("M15.html");
const outPng = P("M15-png-e2e");
await fsp.rm(outPptx, { force: true });
await fsp.rm(outPdf, { force: true });
await fsp.rm(outHtml, { force: true });
await fsp.rm(outPng, { force: true, recursive: true });
const exports = await bridge(page, async ({ pptx, pdf, html, png }) => {
  const a = await window.__lanterna.exportPptx(pptx);
  const b = await window.__lanterna.exportPdf(pdf, false);
  const c = await window.__lanterna.exportHtml(html);
  const d = await window.__lanterna.exportPng(png);
  return { a, b, c, d };
}, { pptx: outPptx, pdf: outPdf, html: outHtml, png: outPng });
assert("导出 pptx", (await statSize(outPptx)) > 15000, `${await statSize(outPptx)} B`);
assert("导出 PDF", (await statSize(outPdf)) > 40000, `${await statSize(outPdf)} B`);
assert("导出 HTML", (await statSize(outHtml)) > 80000, `${await statSize(outHtml)} B`);
const pngs = await fsp.readdir(outPng);
assert("导出 PNG 张数", pngs.length === 4, `${pngs.length} 张`);

const pdfBytes = await fsp.readFile(outPdf);
const pdfText = pdfBytes.toString("latin1");
const pdfPages = (pdfText.match(/\/Type\s*\/Page[^s]/g) || []).length;
assert("PDF 页数", pdfPages === 4, `${pdfPages} 页`);
const htmlText = await fsp.readFile(outHtml, "utf8");
assert("HTML 含四页", (htmlText.match(/<section class="slide/g) || []).length === 4, "4 页");
assert("HTML 自包含图片", htmlText.includes("data:image/jpeg;base64") || htmlText.includes("data:image/png;base64"), "data URL");

// 动画步进：先验证“第 3 个元素才带淡入”时后面的表格不被连坐隐藏
await bridge(page, (file) => window.__lanterna.open(file), e2e);
await sleep(1200);
await bridge(page, () => window.__lanterna.go(1));
await sleep(300);
await bridge(page, () => window.__lanterna.present(1));
await sleep(900);
const step0 = await page.$eval(".present-stage", (node) => ({ step: node.dataset.step, steps: node.dataset.steps }));
assert("放映初始动画步", step0.step === "0" && step0.steps === "2", JSON.stringify(step0));
await page.keyboard.press("ArrowRight");
await sleep(900);
const step1 = await page.$eval(".present-stage", (node) => node.dataset.step);
assert("动画推进到第 1 步", step1 === "1", step1);
await page.keyboard.press("ArrowRight");
await sleep(900);
const step2 = await page.$eval(".present-stage", (node) => node.dataset.step);
assert("动画推进到第 2 步", step2 === "2", step2);
await bridge(page, () => window.__lanterna.exitPresent());
await sleep(600);

// 干净的 1.0 展演稿：深色标题页用于正式截图
await bridge(page, () => {
  window.__lanterna.newDeck("midnight");
  window.__lanterna.setTitle("Lanterna 1.0");
});
await sleep(400);
state = await bridge(page, () => window.__lanterna.getState());
const heroTitle = state.deck.slides[0].elements.find((e) => e.type === "text" && e.fontSize >= 70);
const heroSub = state.deck.slides[0].elements.find((e) => e.type === "text" && e.fontSize === 30);
await bridge(page, ({ title, sub }) => {
  window.__lanterna.setText(title, "Lanterna 1.0");
  window.__lanterna.setText(sub, "把每一页，投到更大的屏幕上");
  window.__lanterna.setNotes("开场：先讲 Lanterna 的目标，再进入现场演示。");
}, { title: heroTitle.id, sub: heroSub.id });
await sleep(500);
await page.screenshot({ path: P("006-final-editor.png") });

await page.setViewport({ width: 900, height: 700, deviceScaleFactor: 1 });
await sleep(500);
const overflow = await page.evaluate(() => ({
  body: document.documentElement.scrollWidth,
  viewport: window.innerWidth,
  inspector: (() => { const n = document.querySelector(".inspector"); return n ? { sw: n.scrollWidth, cw: n.clientWidth } : null; })(),
}));
assert("900 宽无横向溢出", overflow.body <= overflow.viewport + 1, `${overflow.body}/${overflow.viewport}`);
assert("900 宽属性栏不溢出", !overflow.inspector || overflow.inspector.sw <= overflow.inspector.cw + 1, JSON.stringify(overflow.inspector));
await page.screenshot({ path: P("007-editor-900.png") });
await page.setViewport({ width: 1360, height: 860, deviceScaleFactor: 1 });
await sleep(400);

// 放映 + 独立讲者视图
await bridge(page, () => window.__lanterna.go(0));
await bridge(page, () => window.__lanterna.present(0));
await sleep(1400);
const presenter = (await browser.pages()).find((p) => p.url().includes("presenter"));
assert("独立讲者窗口打开", Boolean(presenter), String((await browser.pages()).length));
assert("讲者窗口收到备注", Boolean(await presenter.$eval(".pv-notes-text", (n) => n.textContent.includes("开场") ).catch(() => false)), "备注可见");
const pvTotal = await presenter.$eval(".pv-page", (n) => n.textContent).catch(() => "");
assert("讲者显示页码", pvTotal.includes("1 / 3"), pvTotal);
await page.screenshot({ path: P("008-present.png") });
await presenter.screenshot({ path: P("009-presenter.png") });
await bridge(page, () => window.__lanterna.exitPresent());
await sleep(800);
assert("退出放映关闭讲者窗口", (await browser.pages()).filter((p) => p.url().includes("presenter")).length === 0, "已关闭");

// 标准 pptx 导入
const standard = P("M15-standard.pptx");
await bridge(page, (file) => window.__lanterna.open(file), standard);
await sleep(1500);
state = await bridge(page, () => window.__lanterna.getState());
assert("导入第三方 pptx 页数", state.slideCount === 2, `${state.slideCount} 页`);
assert("导入第三方 pptx 文本", state.deck.slides[0].elements.some((e) => (e.text || "").includes("第三方演示标题")), "标题");
await page.screenshot({ path: P("010-import-standard.png") });

assert("控制台无错误", consoleErrors.length === 0, consoleErrors.join(" | "));

const summary = `Lanterna 1.0 E2E · PASS ${passed} / FAIL ${failed}\n${log.join("\n")}\nconsole errors: ${consoleErrors.length}\n`;
await fsp.writeFile(P("e2e-1.0.txt"), summary, "utf8");
console.log(summary);
await browser.disconnect();
if (failed > 0) process.exit(1);

