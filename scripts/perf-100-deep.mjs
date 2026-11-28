import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const CDP = process.env.LANTERNA_CDP || "http://127.0.0.1:9477";
const ROOT = path.resolve("review-1.0");
const PPTX = path.join(ROOT, "perf-100.pptx");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
let failed = 0;
const log = [];
function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    log.push(`PASS ${name}${detail ? ` · ${detail}` : ""}`);
    console.log(log.at(-1));
  } else {
    failed += 1;
    log.push(`FAIL ${name}${detail ? ` · ${detail}` : ""}`);
    console.error(log.at(-1));
  }
}

function frames() {
  window.__perfFrames = [];
  window.__perfLong = 0;
  try {
    new PerformanceObserver((list) => { window.__perfLong += list.getEntries().length; })
      .observe({ type: "longtask" });
  } catch {}
  let last = performance.now();
  const loop = (now) => {
    window.__perfFrames.push(now - last);
    last = now;
    if (window.__perfFrames.length < 260) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function stats() {
  const values = window.__perfFrames.slice(1);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    frames: values.length,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    longTasks: window.__perfLong,
  };
}

try { fs.unlinkSync(PPTX); } catch {}
const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null });
const page = (await browser.pages()).find((p) => p.url().startsWith("http://tauri.localhost/"));
if (!page) throw new Error("找不到 Lanterna 主页面");
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 15000 });

await page.evaluate(() => {
  window.__lanterna.newDeck("ember");
  while (window.__lanterna.getState().slideCount < 100) window.__lanterna.addSlide();
  window.__lanterna.go(49);
});
await sleep(1600);

const state = await page.evaluate(() => window.__lanterna.getState());
const target = state.deck.slides[49].elements.find((element) => element.type === "text");
if (!target) throw new Error("第 50 页没有文字对象");
const rect = await page.$eval(".slide-canvas", (canvas) => {
  const box = canvas.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width };
});
const scale = rect.width / 1280;
const startX = rect.left + (target.x + target.w / 2) * scale;
const startY = rect.top + (target.y + target.h / 2) * scale;

await page.evaluate(frames);
await page.mouse.move(startX, startY);
await page.mouse.down();
for (let i = 1; i <= 200; i += 1) {
  await page.mouse.move(startX + i * 1.2, startY + Math.sin(i / 18) * 14);
  await sleep(5);
}
await page.mouse.up();
await page.waitForFunction(() => (window.__perfFrames?.length ?? 0) >= 240, { timeout: 8000 });
const drag = await page.evaluate(stats);
check("100 页拖动 p95 帧间隔 ≤ 12ms", drag.p95 <= 12, `${drag.p95.toFixed(1)}ms`);
check("100 页拖动最大帧间隔 ≤ 35ms", drag.max <= 35, `${drag.max.toFixed(1)}ms`);

await page.evaluate(() => { document.querySelector(".thumb-list").scrollTop = 0; });
const box = await page.$eval(".thumb-list", (element) => {
  const b = element.getBoundingClientRect();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
});
await page.evaluate(frames);
await page.mouse.move(box.x, box.y);
for (let i = 0; i < 20; i += 1) {
  await page.mouse.wheel({ deltaY: 450 });
  await sleep(20);
}
await page.waitForFunction(() => (window.__perfFrames?.length ?? 0) >= 240, { timeout: 8000 });
const scroll = await page.evaluate(stats);
check("100 页缩略图滚动 p95 帧间隔 ≤ 16ms", scroll.p95 <= 16, `${scroll.p95.toFixed(1)}ms`);

const theme = await page.evaluate(async () => {
  const startedAt = performance.now();
  window.__lanterna.setTheme("midnight");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50))));
  return performance.now() - startedAt;
});
check("100 页主题切换 ≤ 300ms", theme <= 300, `${theme.toFixed(0)}ms`);

const savedMs = await page.evaluate(async (file) => {
  const startedAt = performance.now();
  await window.__lanterna.save(file);
  return performance.now() - startedAt;
}, PPTX);
const bytes = fs.existsSync(PPTX) ? fs.statSync(PPTX).size : 0;
check("100 页保存 ≤ 1500ms", savedMs <= 1500, `${savedMs.toFixed(0)}ms`);
check("100 页 .pptx 写出成功", bytes > 100000, `${bytes} B`);

fs.writeFileSync(path.join(ROOT, "perf-100.txt"), `Lanterna 100 页深度烟测 · PASS ${passed} / FAIL ${failed}\n${JSON.stringify({ drag, scroll, theme, savedMs, bytes })}\n${log.join("\n")}\n`, "utf8");
await browser.disconnect();
console.log(`PERF100_RESULT=${passed} PASS / ${failed} FAIL`);
if (failed) process.exit(1);
