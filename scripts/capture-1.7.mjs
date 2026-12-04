import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const outDir = path.resolve("review-1.7");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => !item.url().includes("presenter") && item.url().includes("1430")) || (await browser.pages())[0];
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 60000 });

await page.evaluate(() => window.__lanterna.newDeck("ember"));
await sleep(300);

const setT = async (i, kind, dir) => {
  await page.evaluate((at) => window.__lanterna.go(at), i);
  await sleep(120);
  await page.evaluate((k) => window.__lanterna.setTransition(k), kind);
  await sleep(100);
  if (dir) await page.evaluate((d) => window.__lanterna.setTransitionDir(d), dir);
};
await setT(0, "fade");
await setT(1, "push", "up");
await setT(2, "wipe", "left");

const openTransitionTab = () => page.evaluate(() => {
  const tabs = [...document.querySelectorAll(".ribbon-tabs button")];
  const tab = tabs.find((b) => b.textContent.trim() === "切换");
  if (tab) tab.click();
});

// 1600×1000：切换功能区（三类可选 + 方向 + 应用到全部）
await openTransitionTab();
await sleep(200);
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(outDir, "lanterna-1.7-1600.png") });

// 900×760：Inspector 切换面板（推进 + 方向）
await page.evaluate(() => window.__lanterna.go(1));
await sleep(150);
await page.evaluate(() => {
  const field = [...document.querySelectorAll(".inspector-section label")].find((l) => l.textContent.includes("方向"));
  if (field) field.scrollIntoView({ block: "center" });
});
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(outDir, "lanterna-1.7-900.png") });

// 放映过渡帧：推进向上 / 擦除向左
await page.evaluate(() => window.__lanterna.present(0));
let presenter = null;
for (let i = 0; i < 20; i += 1) {
  await sleep(400);
  presenter = (await browser.pages()).find((p) => p.url().includes("presenter"));
  if (presenter) break;
}
if (presenter) {
  await presenter.waitForFunction(() => Boolean(window.__pv), { timeout: 8000 });
  await sleep(600);

  // 推进·向上
  await presenter.click('.pv-controls button:nth-child(3)');
  await sleep(110);
  await page.screenshot({ path: path.join(outDir, "lanterna-1.7-push.png") });

  // 擦除·向左
  await presenter.click('.pv-controls button:nth-child(3)');
  await sleep(110);
  await page.screenshot({ path: path.join(outDir, "lanterna-1.7-wipe.png") });

  await presenter.click('.pv-controls button:nth-child(4)');
  await sleep(600);
}

const state = await page.evaluate(() => window.__lanterna.getState());
console.log("STATE", JSON.stringify({ slides: state.deck.slides.map((s) => [s.transition, s.transitionDir]) }));
await browser.disconnect();
