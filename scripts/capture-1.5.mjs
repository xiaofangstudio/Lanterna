import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const outDir = path.resolve("review-1.5");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1430")) || (await browser.pages())[0];
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });

await page.evaluate(() => { window.__lanterna.newDeck("ember"); });
await sleep(300);
await page.evaluate(() => window.__lanterna.go(0));
await sleep(200);
const ids = await page.evaluate(() => {
  const a = window.__lanterna.addShape("rect");
  const b = window.__lanterna.addShape("rect");
  const c = window.__lanterna.addShape("rect");
  return { a: a.id, b: b.id, c: c.id };
});
const box = {
  a: { x: 140, y: 150, w: 150, h: 90 },
  b: { x: 470, y: 260, w: 120, h: 130 },
  c: { x: 760, y: 170, w: 160, h: 100 },
};
for (const [key, id] of Object.entries(ids)) {
  await page.evaluate(({ id, box }) => window.__lanterna.setBox(id, box), { id, box: box[key] });
}
await sleep(150);

// 1600×1000：三对象多选，对齐可用、Inspector 多选摘要
await page.evaluate((ids) => window.__lanterna.selectMany(Object.values(ids)), ids);
await page.evaluate(() => window.__lanterna.setAlignBaseline("selection"));
await sleep(200);
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(outDir, "lanterna-1.5-1600.png") });

// 900×760：两对象，分布按钮禁用态
await page.evaluate(([a, b]) => window.__lanterna.selectMany([a, b]), [ids.a, ids.b]);
await sleep(200);
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(outDir, "lanterna-1.5-900.png") });

const state = await page.evaluate(() => window.__lanterna.getState());
console.log("STATE", JSON.stringify({ selected: state.selectedIds.length, bbox: state.selectionBbox, baseline: state.alignBaseline }));
await browser.disconnect();
