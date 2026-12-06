import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
fs.mkdirSync(review, { recursive: true });
const sample = path.join(review, "crop-sample.png").replaceAll("\\", "/");
const exportPath = path.join(review, "lanterna-rounded.pptx").replaceAll("\\", "/");
fs.rmSync(exportPath, { force: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  api.patch(image.id, { fit: "cover", rounding: 30 });
  return { id: image.id };
}, sample);
await sleep(900);

const field = await page.evaluate(() => {
  const labels = [...document.querySelectorAll("label.field.mini")];
  const hit = labels.find((item) => item.textContent?.includes("圆角"));
  const input = hit?.querySelector("input");
  return input ? { value: input.value } : null;
});
if (!field || field.value !== "30") throw new Error(`圆角输入未回填：${JSON.stringify(field)}`);

await page.screenshot({ path: path.join(review, "lanterna-rounding.png") });

const exported = await page.evaluate(async (target) => {
  await window.__lanterna.exportPptx(target);
  return target;
}, exportPath);
await sleep(800);
console.log(JSON.stringify({ added, field, exported, exportExists: fs.existsSync(exportPath), errors }, null, 2));
await browser.disconnect();
