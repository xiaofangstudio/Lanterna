import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const CDP = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const PAGES = Math.max(3, Number(process.env.LANTERNA_PERF_PAGES) || 15);
const ROOT = path.resolve("review-1.0");
const P = (name) => path.join(ROOT, name);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
let failed = 0;
const log = [];
function check(name, condition, detail = "") {
  if (condition) { passed += 1; log.push(`PASS ${name}${detail ? ` · ${detail}` : ""}`); console.log(log.at(-1)); }
  else { failed += 1; log.push(`FAIL ${name}${detail ? ` · ${detail}` : ""}`); console.error(log.at(-1)); }
}

const file = P("perf-autosave.pptx");
const file100 = P("perf-100.pptx");
try { fs.unlinkSync(file); } catch {}
try { fs.unlinkSync(file100); } catch {}
const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null });
const page = (await browser.pages()).find((p) => p.url().startsWith("http://tauri.localhost/") || p.url().includes("localhost:1430"));
if (!page) throw new Error("找不到 Lanterna 主页面");
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 15000 });

await page.evaluate((pages) => {
  window.__lanterna.newDeck("ember");
  for (let i = 3; i < pages; i += 1) window.__lanterna.addSlide();
  window.__lanterna.go(0);
}, PAGES);
await sleep(1500);

const state = await page.evaluate(() => window.__lanterna.getState());
const target = state.deck.slides[0].elements.find((element) => element.type === "text");
if (!target) throw new Error("标题页没有文字对象");
const rect = await page.$eval(".slide-canvas", (canvas) => {
  const box = canvas.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width };
});
const scale = rect.width / 1280;
const startX = rect.left + (target.x + target.w / 2) * scale;
const startY = rect.top + (target.y + target.h / 2) * scale;

await page.evaluate(() => {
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
});

await page.mouse.move(startX, startY);
await page.mouse.down();
for (let i = 1; i <= 200; i += 1) {
  await page.mouse.move(startX + i * 1.2, startY + Math.sin(i / 18) * 14);
  await sleep(5);
}
await page.mouse.up();
await page.waitForFunction(() => (window.__perfFrames?.length ?? 0) >= 240, { timeout: 8000 });
const perf = await page.evaluate(() => {
  const frames = window.__perfFrames.slice(1);
  const sorted = [...frames].sort((a, b) => a - b);
  return {
    frames: frames.length,
    avg: frames.reduce((sum, value) => sum + value, 0) / Math.max(1, frames.length),
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    longTasks: window.__perfLong,
    thumbs: document.querySelectorAll(".thumb-canvas").length,
    thumbWidth: document.querySelector(".thumb-canvas")?.width ?? 0,
  };
});
check("拖动分布在各页时 p95 帧间隔 ≤ 12ms", perf.p95 <= 12, `${perf.p95.toFixed(1)}ms`);
check("拖动最大帧间隔 ≤ 35ms", perf.max <= 35, `${perf.max.toFixed(1)}ms`);
check("长任务 ≤ 2 个", perf.longTasks <= 2, String(perf.longTasks));
check("缩略图以 480×270 渲染", perf.thumbWidth === 480, `${perf.thumbWidth}px`);
check("缩略图数量与页数一致", perf.thumbs === PAGES, String(perf.thumbs));

const saved = await page.evaluate((target) => window.__lanterna.save(target), file);
const savedSize = fs.existsSync(file) ? fs.statSync(file).size : 0;
check("手动保存成功", Boolean(saved) && savedSize > 20000, `${savedSize} B`);
await page.evaluate(() => {
  const current = window.__lanterna.getState();
  const text = current.deck.slides[0].elements.find((element) => element.type === "text");
  window.__lanterna.setText(text.id, "自动保存性能测试");
});
const autosave = await page.evaluate(() => new Promise((resolve) => {
  let busy = false;
  const timer = setInterval(() => {
    if (document.querySelector(".busy-overlay")) busy = true;
  }, 50);
  setTimeout(() => { clearInterval(timer); resolve({ busy, toast: document.querySelector(".toast")?.textContent ?? "" }); }, 9000);
}));
const after = await page.evaluate(() => window.__lanterna.getState());
check("自动保存不弹阻塞遮罩", autosave.busy === false);
check("自动保存完成后 dirty=false", after.dirty === false, after.path || "无路径");
check("自动保存不弹提示", autosave.toast === "");

await page.evaluate(() => {
  window.__lanterna.newDeck("ember");
  while (window.__lanterna.getState().slideCount < 100) window.__lanterna.addSlide();
});
await sleep(600);
await page.evaluate((target) => window.__lanterna.save(target), file100);
const hundred = await page.evaluate(async (target) => {
  window.__lanterna.newDeck("ember");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const startedAt = performance.now();
  await window.__lanterna.open(target);
  await new Promise((resolve) => {
    const tick = () => {
      if (document.querySelectorAll(".thumb-canvas").length >= 100) {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });
  return {
    ms: performance.now() - startedAt,
    thumbs: document.querySelectorAll(".thumb-canvas").length,
    thumbWidth: document.querySelector(".thumb-canvas")?.width ?? 0,
  };
}, file100);
check("100 页打开并渲染缩略图 ≤ 1s", hundred.ms <= 1000, `${hundred.ms.toFixed(0)}ms`);
check("100 页缩略图数量一致", hundred.thumbs === 100, String(hundred.thumbs));
try { fs.unlinkSync(file100); } catch {}

fs.writeFileSync(P("perf-1.0.txt"), `Lanterna 1.0 性能烟测 · PASS ${passed} / FAIL ${failed}\n${JSON.stringify(perf)}\n${log.join("\n")}\n`, "utf8");
await browser.disconnect();
console.log(`PERF_RESULT=${passed} PASS / ${failed} FAIL`);
if (failed) process.exit(1);
