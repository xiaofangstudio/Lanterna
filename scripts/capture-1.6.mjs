import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const outDir = path.resolve("review-1.6");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => !item.url().includes("presenter") && item.url().includes("1430")) || (await browser.pages())[0];
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
// 冷刷新，避免 HMR 陈旧 fiber
await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 60000 });

await page.evaluate(() => window.__lanterna.newDeck("ember"));
await sleep(300);
await page.evaluate(() => window.__lanterna.go(0));
await sleep(200);
await page.evaluate(() => window.__lanterna.setNotes("开场先讲 Lanterna 1.6 的三块更新：标准备注部件、演讲者 HUD 排练计时、多选右键对齐分布。"));
await page.evaluate(() => window.__lanterna.toggleNotes());
await sleep(200);

const ids = await page.evaluate(() => {
  const a = window.__lanterna.addShape("rect");
  const b = window.__lanterna.addShape("rect");
  const c = window.__lanterna.addShape("rect");
  return { a: a.id, b: b.id, c: c.id };
});
const box = {
  a: { x: 150, y: 160, w: 150, h: 90 },
  b: { x: 480, y: 270, w: 120, h: 130 },
  c: { x: 770, y: 180, w: 160, h: 100 },
};
for (const [key, id] of Object.entries(ids)) {
  await page.evaluate(({ id, box }) => window.__lanterna.setBox(id, box), { id, box: box[key] });
}
await sleep(150);

// 1600×1000：两对象选中，右键菜单打开，分布两项禁用；底部备注抽屉可见
await page.evaluate(([a, b]) => window.__lanterna.selectMany([a, b]), [ids.a, ids.b]);
await sleep(150);
await page.evaluate(() => {
  const shell = document.querySelector(".canvas-shell");
  const rect = shell.getBoundingClientRect();
  shell.dispatchEvent(new MouseEvent("contextmenu", { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true }));
});
await sleep(200);
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(outDir, "lanterna-1.6-1600.png") });

// 900×760：关闭菜单、清除选择，Inspector 滚动到备注输入框
await page.keyboard.press("Escape");
await sleep(120);
await page.evaluate(() => window.__lanterna.clearSelection());
await sleep(120);
await page.evaluate(() => {
  const input = document.querySelector(".notes-input");
  if (input) input.scrollIntoView({ block: "center" });
});
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(outDir, "lanterna-1.6-900.png") });

// 演讲者 HUD：当前页 / 下一页 / 总计时 / 本页计时 / 备注全文 / 控制条
await page.evaluate(() => window.__lanterna.present(0));
let presenter = null;
for (let i = 0; i < 20; i += 1) {
  await sleep(400);
  presenter = (await browser.pages()).find((p) => p.url().includes("presenter"));
  if (presenter) break;
}
if (presenter) {
  await presenter.waitForFunction(() => Boolean(window.__pv), { timeout: 8000 });
  await sleep(800);
  await presenter.screenshot({ path: path.join(outDir, "lanterna-1.6-hud.png") });
}

const state = await page.evaluate(() => window.__lanterna.getState());
console.log("STATE", JSON.stringify({ selected: state.selectedIds.length, presenter: Boolean(presenter) }));
await browser.disconnect();
