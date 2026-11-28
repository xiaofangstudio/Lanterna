import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const out = process.argv[2];
const width = Number(process.env.WIDTH || 1360);
const height = Number(process.env.HEIGHT || 860);
const action = process.env.ACTION || "";
const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9471";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("localhost:1430") && !item.url().includes("presenter")) || pages.find((item) => item.url().includes("tauri")) || pages[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
await page.setViewport({ width, height, deviceScaleFactor: 1 });
if (process.env.RELOAD === "1") {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
}
if (action) {
  await page.evaluate((code) => { window.__lastAction = eval(code); }, action);
  await sleep(Number(process.env.WAIT || 700));
}
fs.mkdirSync(path.dirname(out), { recursive: true });
await page.screenshot({ path: out });
if (errors.length) console.log("CONSOLE_ERRORS", JSON.stringify(errors));
const state = await page.evaluate(() => window.__lanterna?.getState?.());
console.log("STATE", JSON.stringify({ screen: state?.screen, index: state?.index, slides: state?.slideCount, selected: state?.selectedId }));
await browser.disconnect();
