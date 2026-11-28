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
const icon = path.resolve("assets/icon.png").replaceAll("/", "\\");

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
  await page.evaluate(() => window.__lanterna.setAspect(1280, 720));
  await sleep(250);

  const textId = await page.evaluate(() => {
    window.__lanterna.addText();
    const id = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.setBox(id, { x: 90, y: 380, w: 1100, h: 90 });
    window.__lanterna.setText(id, "画布 画布 · 强调文字");
    window.__lanterna.setTextStyle(id, { italic: true, underline: true, strike: true });
    window.__lanterna.select(id);
    return id;
  });
  await sleep(180);
  const styled = await page.evaluate(() => {
    const state = window.__lanterna.getState();
    const element = state.deck.slides[0].elements.find((item) => item.id === state.selectedId);
    return { italic: element?.italic, underline: element?.underline, strike: element?.strike, font: document.querySelector(".canvas-text-edit")?.style.fontStyle };
  });
  check("文字斜体写入状态", styled.italic === true, String(styled.italic));
  check("文字下划线写入状态", styled.underline === true, String(styled.underline));
  check("文字删除线写入状态", styled.strike === true, String(styled.strike));

  const tableId = await page.evaluate(() => {
    window.__lanterna.addTable();
    const id = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.setBox(id, { x: 70, y: 500, w: 600, h: 190 });
    return id;
  });
  await sleep(160);
  await page.evaluate((id) => {
    window.__lanterna.resizeTable(id, "row+");
    window.__lanterna.resizeTable(id, "row+");
    window.__lanterna.resizeTable(id, "col+");
    window.__lanterna.resizeTable(id, "row-");
    window.__lanterna.resizeTable(id, "col-");
    window.__lanterna.patch(id, { rows: [["项目", "说明", "值"], ["查找", "跨页与备注", "4 处"], ["图片", "中心裁剪", "16:9"], ["表格", "行列增删", "完成"]] });
  }, tableId);
  await sleep(160);
  const table = await page.evaluate((id) => {
    const element = window.__lanterna.getState().deck.slides[0].elements.find((item) => item.id === id);
    return { rows: element?.rows?.length, cols: Math.max(...(element?.rows ?? []).map((row) => row.length)) };
  }, tableId);
  check("表格行列可增删", table.rows === 4 && table.cols === 3, `${table.rows} 行 × ${table.cols} 列`);

  const imageId = await page.evaluate(async (file) => window.__lanterna.addImageFile(file, 750, 460, 440, 440), icon);
  await sleep(500);
  const natural = await page.evaluate((id) => {
    const element = window.__lanterna.getState().deck.slides[0].elements.find((item) => item.id === id);
    return { w: element?.naturalW, h: element?.naturalH, fit: element?.fit };
  }, imageId);
  check("图片记录源尺寸", natural.w > 0 && natural.h > 0, `${natural.w}×${natural.h}`);
  await page.evaluate((id) => window.__lanterna.cropImage(id, "16:9"), imageId);
  await sleep(350);
  const cropped = await page.evaluate((id) => {
    const element = window.__lanterna.getState().deck.slides[0].elements.find((item) => item.id === id);
    return { fit: element?.fit, w: element?.w, h: element?.h, ratio: element?.w / element?.h };
  }, imageId);
  check("图片裁为 16:9", cropped.fit === "cover" && Math.abs(cropped.ratio - 16 / 9) < 0.02, `${cropped.w}×${cropped.h} ${cropped.ratio?.toFixed(3)}`);
  check("裁剪后仍在页内", cropped.w <= 1280 && cropped.h <= 720);

  await page.evaluate(() => {
    window.__lanterna.setNotes("画布备注：这一段在讲者视图里出现");
    const table = window.__lanterna.getState().deck.slides[0].elements.find((item) => item.type === "table");
    window.__lanterna.patch(table.id, { rows: [["项目", "说明", "值"], ["画布单元", "跨页与备注", "4 处"], ["图片", "中心裁剪", "16:9"], ["表格", "行列增删", "完成"]] });
  });
  await sleep(160);
  const found = await page.evaluate(() => {
    const all = window.__lanterna.search("画布", { includeNotes: true });
    const body = window.__lanterna.search("画布", { includeNotes: false });
    return { all: all.length, body: body.length, first: all[0] };
  });
  check("查找命中正文、表格与备注", found.all === 4, `${found.all} 处`);
  check("可关闭备注范围", found.body === 3, `${found.body} 处`);
  const replaced = await page.evaluate(() => window.__lanterna.replaceAll("画布", "画板", { includeNotes: true }));
  await sleep(200);
  const after = await page.evaluate(() => {
    const deck = window.__lanterna.getState().deck;
    return {
      text: deck.slides[0].elements.find((item) => item.type === "text" && (item.text ?? "").includes("画板"))?.text,
      notes: deck.slides[0].notes,
      cell: deck.slides[0].elements.find((item) => item.type === "table")?.rows?.[1]?.[0],
      left: window.__lanterna.search("画布", { includeNotes: true }).length,
    };
  });
  check("全部替换计数", replaced === 4, String(replaced));
  check("正文替换生效", after.text?.includes("画板 画板") === true, after.text);
  check("备注替换生效", after.notes?.includes("画板备注") === true, after.notes);
  check("表格单元格替换生效", after.cell === "画板单元", after.cell);
  check("替换后无残留关键词", after.left === 0, String(after.left));

  const pptxPath = filePath("lanterna-1.3.pptx");
  await page.evaluate((target) => window.__lanterna.exportPptx(target), pptxPath);
  await sleep(1200);
  check("导出 1.3 .pptx", fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 15000, `${fs.statSync(pptxPath).size} B`);
  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  const slide1 = await zip.file("ppt/slides/slide1.xml")?.async("string");
  check("pptx 写入斜体", /\bi="1"/.test(slide1 ?? ""), (slide1 ?? "").match(/\bi="1"/)?.[0] ?? "");
  check("pptx 写入下划线", /u="sng"/.test(slide1 ?? ""), (slide1 ?? "").match(/u="[^"]+"/)?.[0] ?? "");
  check("pptx 写入删除线", /strike="sngStrike"/.test(slide1 ?? ""), (slide1 ?? "").match(/strike="[^"]+"/)?.[0] ?? "");
  const srcRect = (slide1 ?? "").match(/<a:srcRect[^>]*>/)?.[0] ?? "";
  check("pptx 写入图片裁剪", /l="\d+"|t="\d+"/.test(srcRect) && !/l="0"[^>]*r="0"[^>]*t="0"[^>]*b="0"/.test(srcRect), srcRect);
  check("pptx 表格四行", (slide1 ?? "").match(/<a:tr /g)?.length === 4, String((slide1 ?? "").match(/<a:tr /g)?.length));

  const nativePath = filePath("lanterna-1.3-native.pptx");
  await page.evaluate((target) => window.__lanterna.save(target), nativePath);
  await sleep(800);
  await page.evaluate((target) => window.__lanterna.open(target), nativePath);
  await sleep(800);
  const reopened = await page.evaluate(() => {
    const deck = window.__lanterna.getState().deck;
    const text = deck.slides[0].elements.find((item) => item.type === "text" && (item.text ?? "").includes("画板"));
    const image = deck.slides[0].elements.find((item) => item.type === "image");
    return {
      italic: text?.italic, underline: text?.underline, strike: text?.strike,
      fit: image?.fit, naturalW: image?.naturalW,
      rows: deck.slides[0].elements.find((item) => item.type === "table")?.rows?.length,
    };
  });
  check("重开保留文字样式", reopened.italic === true && reopened.underline === true && reopened.strike === true);
  check("重开保留图片裁剪", reopened.fit === "cover" && reopened.naturalW > 0, `${reopened.fit} ${reopened.naturalW}`);
  check("重开保留表格结构", reopened.rows === 4, String(reopened.rows));

  await page.evaluate(() => {
    window.__lanterna.newDeck("paper");
    window.__lanterna.setTitle("Lanterna 1.3 功能验收");
    window.__lanterna.applyLayout("blank");
    window.__lanterna.setChrome({ showSlideNumber: true, footer: "小方工作室 · Lanterna 1.3" });
    window.__lanterna.addText();
    const title = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.setBox(title, { x: 90, y: 370, w: 1100, h: 70 });
    window.__lanterna.setText(title, "1.3 · 查找替换 / 文字强调 / 图片裁剪 / 表格结构");
    window.__lanterna.setTextStyle(title, { underline: true });
    window.__lanterna.patch(title, { fontSize: 32, fontWeight: 700 });
    const table = (() => { window.__lanterna.addTable(); return window.__lanterna.getState().deck.slides[0].elements.at(-1).id; })();
    window.__lanterna.setBox(table, { x: 80, y: 470, w: 620, h: 200 });
    window.__lanterna.patch(table, { rows: [["能力", "落点", "状态"], ["查找替换", "跨页 / 表格 / 备注", "4 处"], ["图片裁剪", "中心裁 16:9", "完成"], ["表格结构", "行列增删", "完成"]] });
  });
  await sleep(300);
  await page.evaluate(async (file) => window.__lanterna.addImageFile(file, 740, 458, 420, 420), icon);
  await sleep(500);
  await page.evaluate(() => {
    const image = window.__lanterna.getState().deck.slides[0].elements.find((item) => item.type === "image");
    window.__lanterna.cropImage(image.id, "16:9");
    window.__lanterna.setTextStyle(window.__lanterna.getState().deck.slides[0].elements.find((item) => item.type === "text").id, { italic: true, underline: true });
    window.__lanterna.select(image.id);
    window.__lanterna.openFind(true);
  });
  await sleep(600);
  await page.click(".find-query");
  await page.type(".find-query", "完成", { delay: 40 });
  await sleep(500);
  const panel = await page.evaluate(() => ({ count: document.querySelector(".find-count")?.textContent, rows: document.querySelectorAll(".find-list button").length, open: window.__lanterna.getState().findOpen }));
  check("查找面板可打开并统计", panel.open === true && (panel.count ?? "").includes("处"), `${panel.count}`);
  await sleep(3200);
  await page.screenshot({ path: path.join(out, "lanterna-1.3-features.png") });

  check("控制台无错误", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  fs.writeFileSync(path.join(out, "lanterna-1.3-features.txt"), `Lanterna 1.3 功能烟测\n${results.join("\n")}\n`, "utf8");
}
