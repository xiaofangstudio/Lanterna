import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const sample = path.join(review, "flip-sample.png").replaceAll("\\", "/");
const exportPath = path.join(review, "lanterna-flip.pptx").replaceAll("\\", "/");
fs.rmSync(exportPath, { force: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cdp = process.env.LANTERNA_CDP || "9480";

const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450">' +
    '<rect width="800" height="450" fill="#eaf3ff"/>' +
    '<text x="40" y="140" font-family="Georgia,serif" font-size="92" fill="#2f6f9f">ABC</text>' +
    '<path d="M80 300 L680 300 L620 250 M680 300 L620 350" fill="none" stroke="#e27036" stroke-width="14"/>' +
    '<text x="40" y="420" font-family="sans-serif" font-size="30" fill="#2f6f9f">FLIP ME →</text>' +
    '</svg>',
);
await sharp(svg).png().toFile(sample);

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${cdp}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("tauri.localhost")) || pages[0];
if (!page) throw new Error("找不到 Lanterna 页面");
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(error.stack || String(error)));
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await page.bringToFront();
await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
await sleep(1400);

const clickText = async (text) => {
  const ok = await page.evaluate((wanted) => {
    const nodes = [...document.querySelectorAll("button")];
    const hit = nodes.find((node) => node.getBoundingClientRect().width > 0 && node.textContent?.trim().startsWith(wanted));
    if (!hit) return false;
    hit.click();
    return true;
  }, text);
  if (!ok) throw new Error(`找不到按钮：${text}`);
  await sleep(500);
};

await clickText("新建演示");
await sleep(1100);

const added = await page.evaluate(async (file) => {
  const api = window.__lanterna;
  await api.addImageFile(file, 320, 170, 640, 360);
  const image = api.getDeck().slides[0].elements.find((item) => item.type === "image");
  api.select(image.id);
  return { id: image.id };
}, sample);
await sleep(700);
await clickText("水平翻转");
await sleep(700);

const info = await page.evaluate(() => {
  const node = window.__lanterna.getDeck().slides[0].elements.find((item) => item.type === "image");
  const active = [...document.querySelectorAll(".ghost-mini")].filter((item) => item.className.includes("active")).map((item) => item.textContent?.trim());
  return { flipH: node?.flipH, flipV: node?.flipV, active };
});
if (!info.flipH) throw new Error(`水平翻转未生效：${JSON.stringify(info)}`);
await page.screenshot({ path: path.join(review, "lanterna-flip.png") });

const exported = await page.evaluate(async (target) => {
  await window.__lanterna.exportPptx(target);
  return target;
}, exportPath);
await sleep(800);
console.log(JSON.stringify({ added, info, exported, exportExists: fs.existsSync(exportPath), errors }, null, 2));
await browser.disconnect();
