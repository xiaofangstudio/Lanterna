import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const out = path.join(review, "lanterna-current-page.png");
fs.rmSync(out, { force: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = process.env.LANTERNA_CDP || "9480";
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((p) => p.url().includes("tauri.localhost")) || pages[0];
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
await sleep(1300);
await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("新建演示"));
  btn?.click();
});
await sleep(1200);
const result = await page.evaluate(async (file) => {
  const api = window.__lanterna;
  await api.exportPngPage(file, 0);
  const openBtn = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "导出");
  openBtn?.click();
  return { version: api.version, exported: file };
}, out.replaceAll("\\", "/"));
await sleep(700);
const menu = await page.evaluate(() => [...document.querySelectorAll(".export-menu button")].map((b) => b.textContent?.trim()));
await page.screenshot({ path: path.join(review, "lanterna-export-menu.png") });
console.log(JSON.stringify({ result, menu, exists: fs.existsSync(out), size: fs.existsSync(out) ? fs.statSync(out).size : 0, errors }, null, 2));
await browser.disconnect();
