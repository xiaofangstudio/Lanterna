import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import puppeteer from "puppeteer-core";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const out = path.resolve("review-features");
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const log = (line) => { console.log(line); results.push(line); };
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};
const filePath = (name) => path.join(out, name).replaceAll("/", "\\");

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const page = (await browser.pages()).find((item) => item.url().includes("1430")) || (await browser.pages())[0];
  page.on("dialog", (dialog) => void dialog.accept());
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
  log("STEP ready");

  await page.evaluate(() => window.__lanterna.newDeck("paper"));
  await page.evaluate(() => window.__lanterna.setAspect(960, 720));
  await sleep(250);
  const aspect = await page.evaluate(() => {
    const state = window.__lanterna.getState();
    const canvas = document.querySelector(".slide-canvas");
    const title = state.deck.slides[0].elements[0];
    return {
      width: state.deck.width, height: state.deck.height,
      canvasW: canvas?.getAttribute("width"), canvasH: canvas?.getAttribute("height"),
      x: title.x, w: title.w, fontSize: title.fontSize,
      label: document.querySelector(".stage-theme")?.textContent,
    };
  });
  check("4:3 画布尺寸为 960×720", aspect.width === 960 && aspect.height === 720, `${aspect.width}×${aspect.height}`);
  check("画布节点同步为 960×720", aspect.canvasW === "960" && aspect.canvasH === "720", `${aspect.canvasW}×${aspect.canvasH}`);
  check("切 4:3 时内容按宽度等比缩放", aspect.x === 82.5 && aspect.w === 795 && aspect.fontSize === 58.5, `x=${aspect.x} w=${aspect.w} font=${aspect.fontSize}`);
  check("顶部显示当前尺寸", (aspect.label ?? "").includes("960×720"), aspect.label);

  const ids = await page.evaluate(() => {
    window.__lanterna.addText();
    const first = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.setText(first, "旋转测试");
    window.__lanterna.setRotation(first, 30);
    window.__lanterna.select(first);
    return { first };
  });
  await sleep(200);
  const rotation = await page.evaluate(() => {
    const state = window.__lanterna.getState();
    const element = state.deck.slides[0].elements.find((item) => item.id === state.selectedId);
    const box = document.querySelector(".selection-box");
    return { value: element?.rotation, transform: box?.style.transform, handles: document.querySelectorAll(".resize-handle").length };
  });
  check("对象旋转 30° 写入状态", rotation.value === 30, String(rotation.value));
  check("选中框跟随旋转且不再显示缩放柄", rotation.transform === "rotate(30deg)" && rotation.handles === 0, `${rotation.transform} handles=${rotation.handles}`);

  await page.evaluate(() => window.__lanterna.align("right"));
  const aligned = await page.evaluate(() => {
    const state = window.__lanterna.getState();
    const element = state.deck.slides[0].elements.find((item) => item.id === state.selectedId);
    return { x: element.x, w: element.w, width: state.deck.width };
  });
  check("右对齐按当前画布宽度落位", aligned.x === aligned.width - aligned.w, `x=${aligned.x} width=${aligned.width} w=${aligned.w}`);

  const layers = await page.evaluate(() => {
    window.__lanterna.addText();
    const second = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.select(second);
    return { second };
  });
  await sleep(180);
  const layerBack = await page.evaluate(() => {
    window.__lanterna.layerEdge("back");
    return window.__lanterna.getState().deck.slides[0].elements[0].id;
  });
  await sleep(120);
  const layerFront = await page.evaluate(() => {
    window.__lanterna.layerEdge("front");
    return window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
  });
  check("置于底层把对象排到第一位", layerBack === layers.second, layerBack);
  check("置于顶层把对象排到最后", layerFront === layers.second, layerFront);

  await page.evaluate(() => window.__lanterna.setChrome({ showSlideNumber: true, footer: "小方工作室 · Lanterna 1.2" }));
  await sleep(250);
  const chrome = await page.evaluate(() => {
    const state = window.__lanterna.getState();
    return { number: state.deck.showSlideNumber, footer: state.deck.footer };
  });
  check("页码开关写入演示", chrome.number === true);
  check("页脚写入演示", chrome.footer === "小方工作室 · Lanterna 1.2", chrome.footer);

  const pptxPath = filePath("lanterna-1.2.pptx");
  await page.evaluate((target) => window.__lanterna.exportPptx(target), pptxPath);
  await sleep(1000);
  check("导出 4:3 .pptx", fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 10000, `${fs.statSync(pptxPath).size} B`);
  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  const presentation = await zip.file("ppt/presentation.xml")?.async("string");
  const slide1 = await zip.file("ppt/slides/slide1.xml")?.async("string");
  const sldSz = (presentation ?? "").match(/<p:sldSz[^>]+>/)?.[0] ?? "";
  const sizeMatch = sldSz.match(/cx="(\d+)"\s+cy="(\d+)"/);
  const cx = Number(sizeMatch?.[1] ?? 0);
  const cy = Number(sizeMatch?.[2] ?? 0);
  check("pptx 页面尺寸为 4:3", cx > 12_000_000 && Math.abs(cx / cy - 4 / 3) < 0.002, `${cx}×${cy} ${sldSz}`);
  check("pptx 写入页脚", (slide1 ?? "").includes("小方工作室 · Lanterna 1.2"));
  check("pptx 写入页码", (slide1 ?? "").includes("1 / 3"));
  check("pptx 写入旋转", /rot="1800000"/.test(slide1 ?? ""), (slide1 ?? "").match(/rot="[^"]+"/)?.[0] ?? "");

  const handoutPath = filePath("lanterna-handout-2.pdf");
  await page.evaluate((target) => window.__lanterna.exportHandout(target, 2), handoutPath);
  await sleep(3000);
  const handoutBytes = fs.existsSync(handoutPath) ? fs.readFileSync(handoutPath) : Buffer.from("");
  const pages = (handoutBytes.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
  check("讲义 PDF 已导出", handoutBytes.length > 10000, `${handoutBytes.length} B`);
  check("2 页/张讲义共 2 页", pages === 2, `pages=${pages}`);
  const mediaBox = handoutBytes.toString("ascii").match(/\/MediaBox\s*\[\s*0\s+0\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*\]/);
  const mediaW = Number(mediaBox?.[1] ?? 0);
  const mediaH = Number(mediaBox?.[2] ?? 0);
  check("讲义纸型为 A4 横向", Math.abs(mediaW - 841.92) < 2 && Math.abs(mediaH - 594.96) < 2, `${mediaW}×${mediaH} pt`);

  const nativePath = filePath("lanterna-1.2-native.pptx");
  await page.evaluate((target) => window.__lanterna.save(target), nativePath);
  await sleep(800);
  await page.evaluate((target) => window.__lanterna.open(target), nativePath);
  await sleep(800);
  const reopened = await page.evaluate(() => {
    const state = window.__lanterna.getState();
    const element = state.deck.slides[0].elements.find((item) => item.rotation === 30);
    return { width: state.deck.width, height: state.deck.height, number: state.deck.showSlideNumber, footer: state.deck.footer, rotation: element?.rotation };
  });
  check("重开保留 4:3", reopened.width === 960 && reopened.height === 720, `${reopened.width}×${reopened.height}`);
  check("重开保留页码与页脚", reopened.number === true && reopened.footer === "小方工作室 · Lanterna 1.2");
  check("重开保留对象旋转", reopened.rotation === 30, String(reopened.rotation));

  await page.evaluate(() => {
    window.__lanterna.newDeck("paper");
    window.__lanterna.setTitle("Lanterna 1.2 功能验收");
    window.__lanterna.setAspect(960, 720);
    window.__lanterna.applyLayout("blank");
    window.__lanterna.addText();
    const id = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.setBox(id, { x: 240, y: 300, w: 480, h: 140 });
    window.__lanterna.setText(id, "4:3 · 旋转 30°");
    window.__lanterna.setRotation(id, 30);
    window.__lanterna.setChrome({ showSlideNumber: true, footer: "小方工作室 · Lanterna 1.2" });
    window.__lanterna.select(id);
  });
  await sleep(3400);
  await page.screenshot({ path: path.join(out, "lanterna-1.2-features.png") });

  check("控制台无错误", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  fs.writeFileSync(path.join(out, "lanterna-1.2-features.txt"), `Lanterna 1.2 功能烟测\n${results.join("\n")}\n`, "utf8");
}
