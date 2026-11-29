import fs from "node:fs";
import path from "node:path";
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

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const page = (await browser.pages()).find((item) => item.url().includes("1430")) || (await browser.pages())[0];
  const errors = [];
  page.on("dialog", (dialog) => void dialog.accept());
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await sleep(300);
  if (!(await page.evaluate(() => Boolean(document.querySelector(".ribbon-tabs"))))) {
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find((item) => item.textContent.includes("新建演示"));
      button?.click();
    });
    await page.waitForSelector(".ribbon-tabs", { timeout: 15000 });
  }
  log("STEP ready");
  check("版本 1.6.0", (await page.evaluate(() => window.__lanterna.version)) === "1.6.0", await page.evaluate(() => window.__lanterna.version));

  const tab = async (name) => {
    const found = await page.evaluate((target) => {
      const button = [...document.querySelectorAll(".ribbon-tabs button")].find((item) => item.textContent.trim() === target);
      button?.click();
      return Boolean(button);
    }, name);
    if (!found) throw new Error(`找不到页签 ${name}`);
    await sleep(260);
  };
  const clickLabel = async (label) => {
    const found = await page.evaluate((target) => {
      const button = document.querySelector(`[aria-label="${target}"]`);
      if (!button || button.disabled) return false;
      button.click();
      return true;
    }, label);
    if (!found) throw new Error(`找不到可用按钮 ${label}`);
    await sleep(140);
  };
  const clickText = async (selector, text) => {
    const found = await page.evaluate(({ selector: sel, text: target }) => {
      const button = [...document.querySelectorAll(sel)].find((item) => item.textContent.trim() === target);
      if (!button || button.disabled) return false;
      button.click();
      return true;
    }, { selector, text });
    if (!found) throw new Error(`找不到按钮 ${selector} ${text}`);
    await sleep(140);
  };
  const state = () => page.evaluate(() => window.__lanterna.getState());

  await tab("开始");
  const layout = await page.evaluate(() => ({
    tabs: [...document.querySelectorAll(".ribbon-tabs button")].map((item) => item.textContent.trim()),
    groups: [...document.querySelectorAll(".ribbon-group-label")].map((item) => item.textContent.trim()),
    headerHeight: Math.round(document.querySelector(".editor-header")?.getBoundingClientRect().height ?? 0),
  }));
  check("功能区八个页签", layout.tabs.join("/") === "开始/插入/设计/切换/动画/放映/审阅/视图", layout.tabs.join("/"));
  check("开始页六组命令", layout.groups.join("/") === "对象/幻灯片/字体/对齐/排列/编辑", layout.groups.join("/"));
  check("功能区高度可控", layout.headerHeight >= 118 && layout.headerHeight <= 132, `${layout.headerHeight}px`);

  await page.evaluate(() => {
    const title = window.__lanterna.getState().deck.slides[0].elements.find((element) => element.type === "text");
    if (title) window.__lanterna.select(title.id);
  });
  await sleep(120);
  const beforeStyle = await state();
  const beforeElement = beforeStyle.deck.slides[0].elements.find((element) => element.id === beforeStyle.selectedId);
  await clickLabel("斜体");
  await clickLabel("下划线");
  await clickLabel("增大字号");
  const afterStyle = await state();
  const styled = afterStyle.deck.slides[0].elements.find((element) => element.id === afterStyle.selectedId);
  check("字体斜体开关", styled?.italic === true, String(styled?.italic));
  check("字体下划线开关", styled?.underline === true, String(styled?.underline));
  check("字号快捷步进", styled?.fontSize === (beforeElement?.fontSize ?? 28) + 2, `${beforeElement?.fontSize} → ${styled?.fontSize}`);
  await clickLabel("复制对象");
  const duplicated = await state();
  check("复制对象", duplicated.deck.slides[0].elements.length === beforeStyle.deck.slides[0].elements.length + 1, String(duplicated.deck.slides[0].elements.length));
  await clickLabel("删除对象");
  const deleted = await state();
  check("删除对象", deleted.deck.slides[0].elements.length === beforeStyle.deck.slides[0].elements.length, String(deleted.deck.slides[0].elements.length));

  const beforeSlides = deleted.deck.slides.length;
  await clickLabel("新建");
  const added = await state();
  check("新建幻灯片", added.deck.slides.length === beforeSlides + 1, `${beforeSlides} → ${added.deck.slides.length}`);

  await page.evaluate(() => window.__lanterna.go(0));
  await tab("插入");
  const insertGroups = await page.evaluate(() => [...document.querySelectorAll(".ribbon-group-label")].map((item) => item.textContent.trim()));
  check("插入页五组命令", insertGroups.join("/") === "文本/形状/插图/版式/幻灯片", insertGroups.join("/"));
  const beforeObjects = (await state()).deck.slides[0].elements.length;
  await clickLabel("文本框");
  await clickText(".rb-shape", "▭");
  await clickLabel("表格");
  const inserted = await state();
  check("插入文字/形状/表格", inserted.deck.slides[0].elements.length === beforeObjects + 3, `${beforeObjects} → ${inserted.deck.slides[0].elements.length}`);

  await tab("设计");
  const designGroups = await page.evaluate(() => [...document.querySelectorAll(".ribbon-group-label")].map((item) => item.textContent.trim()));
  check("设计页四组命令", designGroups.join("/") === "主题/画布/页面元素/背景", designGroups.join("/"));
  await page.evaluate(() => document.querySelector('button[title="午夜"]')?.click());
  await page.evaluate(() => [...document.querySelectorAll(".rb-choice")].find((item) => item.textContent.trim() === "4:3")?.click());
  const designState = await state();
  check("主题快捷切换", designState.deck.theme === "midnight", designState.deck.theme);
  check("画布 4:3 快捷切换", designState.deck.width === 960 && designState.deck.height === 720, `${designState.deck.width}×${designState.deck.height}`);
  await page.evaluate(() => [...document.querySelectorAll(".rb-choice")].find((item) => item.textContent.trim() === "16:9")?.click());
  await page.evaluate(() => [...document.querySelectorAll(".rb-choice")].find((item) => item.textContent.trim().startsWith("页码"))?.click());
  const chromeState = await state();
  check("画布 16:9 快捷切换", chromeState.deck.width === 1280, String(chromeState.deck.width));
  check("页码开关", chromeState.deck.showSlideNumber === true, String(chromeState.deck.showSlideNumber));
  await page.focus(".rb-input");
  await page.type(".rb-input", "小方工作室 · 1.4");
  await sleep(180);
  const footerState = await state();
  check("页脚快捷输入", footerState.deck.footer?.includes("1.4") === true, footerState.deck.footer ?? "");

  await tab("切换");
  await clickText(".rb-transition", "擦除");
  const oneTransition = await state();
  check("切换效果应用当前页", oneTransition.deck.slides[0].transition === "wipe", oneTransition.deck.slides[0].transition);
  await clickLabel("应用到全部");
  const allTransition = await state();
  check("切换效果应用到全部", allTransition.deck.slides.every((item) => item.transition === "wipe"), allTransition.deck.slides.map((item) => item.transition).join(","));

  await page.evaluate(() => {
    const table = window.__lanterna.getState().deck.slides[0].elements.find((element) => element.type === "table");
    if (table) window.__lanterna.select(table.id);
  });
  await tab("动画");
  await clickText(".rb-transition", "淡入");
  const animated = await state();
  const animatedElement = animated.deck.slides[0].elements.find((element) => element.id === animated.selectedId);
  check("动画效果写入", animatedElement?.animation?.kind === "fade", animatedElement?.animation?.kind ?? "none");
  await clickText(".rb-choice", "0.8s");
  const timed = await state();
  const timedElement = timed.deck.slides[0].elements.find((element) => element.id === timed.selectedId);
  check("动画时长快捷设置", timedElement?.animation?.duration === 800, String(timedElement?.animation?.duration));
  await clickText(".rb-choice", "排到最后");
  const ordered = await state();
  const orderedElement = ordered.deck.slides[0].elements.find((element) => element.id === ordered.selectedId);
  check("动画顺序排到最后", orderedElement?.animation?.order === Math.max(...ordered.deck.slides[0].elements.map((element) => element.animation?.order ?? 0)), String(orderedElement?.animation?.order));

  await tab("审阅");
  const reviewGroups = await page.evaluate(() => [...document.querySelectorAll(".ribbon-group-label")].map((item) => item.textContent.trim()));
  check("审阅页三组命令", reviewGroups.join("/") === "校对/备注/文档统计", reviewGroups.join("/"));

  await tab("视图");
  await clickLabel("隐藏缩略图");
  const hidden = await page.evaluate(() => document.querySelector(".thumb-rail")?.getBoundingClientRect().width === 0);
  check("缩略图窗格可隐藏", hidden);
  await clickLabel("显示缩略图");
  const shown = await page.evaluate(() => (document.querySelector(".thumb-rail")?.getBoundingClientRect().width ?? 0) > 100);
  check("缩略图窗格可恢复", shown);

  await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
  await sleep(500);
  const narrow = await page.evaluate(() => ({
    body: document.body.scrollWidth / window.innerWidth,
    header: Math.round(document.querySelector(".editor-header")?.getBoundingClientRect().height ?? 0),
  }));
  check("900 宽无横向溢出", Math.abs(narrow.body - 1) < 0.01, String(narrow.body));
  check("900 宽功能区不压扁", narrow.header >= 118, `${narrow.header}px`);

  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.evaluate(() => {
    window.__lanterna.newDeck("paper");
    window.__lanterna.setTitle("Lanterna 1.4 功能区验收");
    window.__lanterna.setChrome({ showSlideNumber: true, footer: "小方工作室 · Lanterna 1.4" });
    const title = window.__lanterna.getState().deck.slides[0].elements.find((element) => element.type === "text");
    if (title) {
      window.__lanterna.setText(title.id, "像 Office 一样干活");
      window.__lanterna.select(title.id);
    }
  });
  await sleep(600);
  await tab("开始");
  await page.screenshot({ path: path.join(out, "lanterna-1.4-features.png") });
  await tab("插入");
  await page.screenshot({ path: path.join(out, "lanterna-1.4-insert.png") });
  await tab("设计");
  await page.screenshot({ path: path.join(out, "lanterna-1.4-design.png") });
  check("控制台无错误", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  fs.writeFileSync(path.join(out, "lanterna-1.4-features.txt"), `Lanterna 1.4 功能区烟测\n${results.join("\n")}\n`, "utf8");
}
