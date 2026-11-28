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
  page.on("dialog", (dialog) => void dialog.accept());
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 30000 });
  log("STEP ready");
  await page.evaluate(() => window.__lanterna.newDeck("paper"));
  await sleep(300);
  const ids = await page.evaluate(() => {
    window.__lanterna.addText();
    const a = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.addText();
    const b = window.__lanterna.getState().deck.slides[0].elements.at(-1).id;
    window.__lanterna.setAnimation(a, "fade");
    window.__lanterna.setAnimation(b, "fly", 0, 500);
    return { a, b };
  });
  log(`STEP animations ${ids.a} ${ids.b}`);
  await page.evaluate(() => window.__lanterna.present(0));
  await page.waitForSelector(".present-stage", { timeout: 20000 });
  log("STEP present");
  await page.keyboard.press("l");
  await sleep(200);
  await page.mouse.move(900, 380);
  await sleep(200);
  const laser = await page.evaluate(() => {
    const dot = document.querySelector(".laser-dot");
    const stage = document.querySelector(".present-stage");
    return {
      dot: Boolean(dot),
      laserClass: stage?.classList.contains("laser-on") ?? false,
      active: document.querySelector(".present-hud button.active")?.textContent?.includes("激光笔") ?? false,
    };
  });
  check("L 打开激光笔", laser.laserClass && laser.active, JSON.stringify(laser));
  check("激光红点落在指针位置", laser.dot);
  await page.screenshot({ path: path.join(out, "lanterna-laser.png") });
  await page.keyboard.press("Escape");
  await sleep(150);
  check("Escape 先关激光笔", !(await page.evaluate(() => document.querySelector(".present-stage")?.classList.contains("laser-on"))));
  await page.evaluate(() => window.__lanterna.exitPresent());
  await sleep(300);
  check("退出放映回到编辑器", await page.evaluate(() => !document.querySelector(".present-stage")));
  check("控制台无错误", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  fs.writeFileSync(path.join(out, "lanterna-features.txt"), `Lanterna 功能烟测\n${results.join("\n")}\n`, "utf8");
}
