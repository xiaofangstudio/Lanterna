import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
fs.mkdirSync(review, { recursive: true });
const sample = path.join(review, "crop-sample.png").replaceAll("\\", "/");
const exportPath = path.join(review, "lanterna-manual-crop.pptx").replaceAll("\\", "/");
fs.rmSync(exportPath, { force: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const quadrants = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">' +
    '<rect width="800" height="600" fill="#f6efe6"/>' +
    '<rect width="400" height="300" fill="#2f6f9f"/><text x="200" y="175" text-anchor="middle" font-family="Georgia,serif" font-size="86" fill="#ffffff">A</text>' +
    '<rect x="400" width="400" height="300" fill="#c9803a"/><text x="600" y="175" text-anchor="middle" font-family="Georgia,serif" font-size="86" fill="#ffffff">B</text>' +
    '<rect y="300" width="400" height="300" fill="#4a8f6a"/><text x="200" y="480" text-anchor="middle" font-family="Georgia,serif" font-size="86" fill="#ffffff">C</text>' +
    '<rect x="400" y="300" width="400" height="300" fill="#8d4b7a"/><text x="600" y="480" text-anchor="middle" font-family="Georgia,serif" font-size="86" fill="#ffffff">D</text>' +
    '<text x="400" y="575" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#ffffff">LANTERNA MANUAL CROP</text>' +
    '</svg>',
);
await sharp(quadrants).png().toFile(sample);

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9480", defaultViewport: null });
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
  await api.addImageFile(file, 320, 170, 640, 360);
  const deck = api.getDeck();
  const image = deck.slides[0].elements.find((item) => item.type === "image");
  if (!image) throw new Error("图片未加入");
  api.select(image.id);
  return { id: image.id, box: { x: image.x, y: image.y, w: image.w, h: image.h }, naturalW: image.naturalW, naturalH: image.naturalH };
}, sample);
await sleep(700);
const manual = await page.evaluate(() => [...document.querySelectorAll("button")].some((item) => item.textContent?.includes("手动裁剪框")));
if (!manual) throw new Error(`图片未选中：${JSON.stringify(added)}`);

await clickText("手动裁剪框");
await sleep(600);
if (!(await page.$(".crop-modal"))) throw new Error("裁剪弹层未出现");
await page.screenshot({ path: path.join(review, "lanterna-crop-dialog.png") });

const dragHandle = async (index, dx, dy) => {
  const handle = (await page.$$(".crop-handle"))[index];
  if (!handle) throw new Error(`找不到手柄 ${index}`);
  const box = await handle.boundingBox();
  if (!box) throw new Error("手柄不可见");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 12 });
  await page.mouse.up();
  await sleep(250);
};

await dragHandle(0, 56, 44);
await dragHandle(4, -56, -44);
await page.screenshot({ path: path.join(review, "lanterna-crop-frame.png") });

await clickText("应用裁剪");
await sleep(900);
const applied = await page.evaluate(() => {
  const deck = window.__lanterna.getDeck();
  const image = deck.slides[0].elements.find((item) => item.type === "image");
  return { crop: image?.crop ?? null, fit: image?.fit ?? null };
});
if (!applied.crop) throw new Error("裁剪结果未写入模型");
await page.evaluate(() => document.querySelector(".canvas-shell")?.scrollIntoView({ block: "center" }));
await page.screenshot({ path: path.join(review, "lanterna-crop-result.png") });

const exported = await page.evaluate(async (target) => {
  await window.__lanterna.exportPptx(target);
  return target;
}, exportPath);
await sleep(800);
console.log(JSON.stringify({ added, applied, exported, exportExists: fs.existsSync(exportPath), errors }, null, 2));
await browser.disconnect();
