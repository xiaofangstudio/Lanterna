import puppeteer from "puppeteer-core";

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9473", defaultViewport: null });
const main = (await browser.pages()).find((p) => !p.url().includes("presenter"));
for (const p of await browser.pages()) if (p.url().includes("presenter")) await p.close().catch(() => undefined);

await main.evaluate(() => window.__lanterna.go(0));
await main.evaluate(() => window.__lanterna.setNotes("开场先讲 Lanterna 1.6：标准备注部件、讲者 HUD 排练计时、多选右键对齐分布；总计口径与逐页一致。"));
await new Promise((r) => setTimeout(r, 300));
await main.evaluate(() => window.__lanterna.present(0));

let pv = null;
for (let i = 0; i < 20; i += 1) {
  await new Promise((r) => setTimeout(r, 400));
  pv = (await browser.pages()).find((p) => p.url().includes("presenter"));
  if (pv) break;
}
await pv.waitForFunction(() => Boolean(window.__pv), { timeout: 8000 });
await new Promise((r) => setTimeout(r, 3000));

const state = await pv.evaluate(() => window.__pv);
const sum = (state.slideTimesMs || []).reduce((a, c) => a + c, 0);
console.log("TOTAL_MS", state.elapsedMs, "SUM_MS", sum, "CUR", state.slideTimesMs[0], "PER", JSON.stringify(state.slideTimesMs), "NOTES", state.deck.slides[0].notes);
await pv.screenshot({ path: "review-1.6/lanterna-1.6-hud.png" });
await browser.disconnect();
