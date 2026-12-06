import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
fs.mkdirSync(review, { recursive: true });
const sample = path.join(review, "border-sample.png").replaceAll("\\", "/");
const exportPath = path.join(review, "lanterna-border.pptx").replaceAll("\\", "/");
fs.rmSync(exportPath, { force: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450">' +
    '<rect width="800" height="450" fill="#e9f3ea"/>' +
    '<rect x="120" y="80" width="560" height="290" rx="18" fill="#8fbf9f"/>' +
    '<text x="400" y="265" text-anchor="middle" font-family="Georgia,serif" font-size="58" fill="#1f4d32">LANTERNA BORDER</text>' +
    '</svg>',
);
await sharp(svg).png().toFile(sample);

const port = process.env.LANTERNA_CDP || "9480";
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });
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
await sleep(1200);

const added = await page.evaluate(async (file) => {
  const api = window.__lanterna;
  if (!api) throw new Error("__lanterna 桥未就绪");
  await api.addImageFile(file, 320, 180, 640, 360);
  const deck = api.getDeck();
  const image = deck.slides[0].elements.find((item) => item.type === "image");
  if (!image) throw new Error("图片未加入");
  api.select(image.id);
  api.patch(image.id, { fit: "cover", rounding: 12, borderWidth: 3 });
  return { id: image.id };
}, sample);
await sleep(900);

const ui = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll(".crop-grid button")];
  const border = buttons.find((item) => item.textContent?.trim() === "粗边框");
  return { buttons: buttons.map((item) => item.textContent?.trim()), borderActive: border?.className.includes("active-soft") ?? false };
});
if (!ui.borderActive) throw new Error(`粗边框未回填：${JSON.stringify(ui)}`);

await page.screenshot({ path: path.join(review, "lanterna-border.png") });

const exported = await page.evaluate(async (target) => {
  await window.__lanterna.exportPptx(target);
  return target;
}, exportPath);
await sleep(800);
console.log(JSON.stringify({ added, ui, exported, exportExists: fs.existsSync(exportPath), errors }, null, 2));
await browser.disconnect();
