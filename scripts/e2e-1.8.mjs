import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const out = path.resolve("review-1.8");
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  console.log(results[results.length - 1]);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const page = (await browser.pages()).find((item) => !item.url().includes("presenter")) || (await browser.pages())[0];
  for (const stale of await browser.pages()) {
    if (stale.url().includes("presenter")) await stale.close().catch(() => undefined);
  }
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 60000 });
  await sleep(300);

  const state = () => page.evaluate(() => window.__lanterna.getState());
  const version = await page.evaluate(() => window.__lanterna.version);
  check("版本 1.8.0", version === "1.8.0", version);

  await page.evaluate(() => window.__lanterna.newDeck("ember"));
  await sleep(300);
  let st = await state();
  while (st.deck.slides.length < 3) {
    await page.evaluate(() => window.__lanterna.addSlide());
    await sleep(150);
    st = await state();
  }
  await page.evaluate(() => window.__lanterna.setTimings([2, 2, 2]));
  await page.evaluate(() => window.__lanterna.setUseTimings(true));
  await page.evaluate(() => window.__lanterna.setLoop(true));
  await sleep(300);
  st = await state();
  check("每页计时回填 2s", st.deck.slides.slice(0, 3).every((item) => item.durationSec === 2), JSON.stringify(st.deck.slides.map((item) => item.durationSec)));
  check("使用计时开关回填", st.deck.useTimings === true);
  check("循环放映开关回填", st.deck.loop === true);

  // 放映页签 UI：三组入口
  const tabClicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll(".ribbon-tabs button")].find((item) => item.textContent?.trim() === "放映");
    if (!button) return false;
    button.click();
    return true;
  });
  check("切到放映页签", tabClicked);
  await sleep(300);
  const ribbonText = await page.evaluate(() => document.querySelector(".ribbon")?.textContent ?? "");
  check("放映页签含排练计时/使用计时/循环放映", ["排练计时", "使用计时", "循环放映"].every((label) => ribbonText.includes(label)), "");
  await page.screenshot({ path: path.join(out, "1.8-show-tab.png") });

  // 导出 pptx：advTm 真实写入
  const pptxPath = path.join(out, "timing-1.8.pptx");
  fs.rmSync(pptxPath, { force: true });
  await page.evaluate((file) => window.__lanterna.exportPptx(file), pptxPath);
  await sleep(1200);
  check("导出 pptx 存在", fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 10000, `${fs.existsSync(pptxPath) ? fs.statSync(pptxPath).size : 0} B`);
  let zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  for (let i = 1; i <= 3; i += 1) {
    const xml = await zip.file(`ppt/slides/slide${i}.xml`)?.async("string") ?? "";
    check(`slide${i} 写入 advTm=2000`, xml.includes('advTm="2000"'), xml.match(/<p:transition[^>]*>/)?.[0] ?? "(none)");
  }

  // 改时长为 3/4/5s，重导出并导入回读
  await page.evaluate(() => window.__lanterna.setTimings([3, 4, 5]));
  await sleep(200);
  const pptx2 = path.join(out, "timing-1.8-v2.pptx");
  await page.evaluate((file) => window.__lanterna.exportPptx(file), pptx2);
  await sleep(1200);
  zip = await JSZip.loadAsync(fs.readFileSync(pptx2));
  for (const [i, seconds] of [3, 4, 5].entries()) {
    const xml = await zip.file(`ppt/slides/slide${i + 1}.xml`)?.async("string") ?? "";
    check(`slide${i + 1} advTm=${seconds * 1000}`, xml.includes(`advTm="${seconds * 1000}"`), xml.match(/advTm="(\d+)"/)?.[1] ?? "none");
  }
  const imported = await page.evaluate((file) => window.__lanterna.open(file), pptx2);
  await sleep(1500);
  st = await state();
  check("导入回读每页时长 3/4/5", JSON.stringify(st.deck.slides.slice(0, 3).map((item) => item.durationSec)) === JSON.stringify([3, 4, 5]), JSON.stringify(st.deck.slides.map((item) => item.durationSec)));

  // 自动放映：2s 后自动翻页
  await page.evaluate(() => window.__lanterna.setTimings([2, 2, 2]));
  await page.evaluate(() => window.__lanterna.setUseTimings(true));
  await sleep(200);
  await page.evaluate(() => window.__lanterna.present(0));
  await page.waitForFunction(() => Boolean(window.__presenter), { timeout: 15000 });
  const advanced = await page.waitForFunction(() => (window.__presenter?.index ?? 0) >= 1, { timeout: 12000 }).then(() => true).catch(() => false);
  const live = await page.evaluate(() => ({ index: window.__presenter?.index ?? -1, total: window.__presenter?.total ?? -1 }));
  check("使用计时后自动翻到第二页", advanced, JSON.stringify(live));
  const hud = await page.evaluate(() => document.querySelector(".present-hud")?.textContent ?? "");
  check("放映 HUD 显示本页计时", hud.includes("本页 2s"), hud);
  await page.evaluate(() => window.__lanterna.exitPresent());
  await sleep(700);

  // 排练计时：完整走一遍，结束后写回每页时长
  await page.evaluate(() => window.__lanterna.setTimings([]));
  await page.evaluate(() => window.__lanterna.setUseTimings(false));
  await page.evaluate(() => window.__lanterna.present(0, true));
  await page.waitForFunction(() => Boolean(window.__presenter), { timeout: 15000 });
  const recHud = await page.evaluate(() => document.querySelector(".present-hud")?.textContent ?? "");
  check("排练时 HUD 显示排练中", recHud.includes("排练中"), recHud);
  await page.screenshot({ path: path.join(out, "1.8-rehearse.png") });
  await sleep(2600);
  await page.keyboard.press("Escape");
  await sleep(1200);
  st = await state();
  check("排练结束自动开启使用计时", st.deck.useTimings === true);
  check("排练结束每页都写入时长", st.deck.slides.every((item) => (item.durationSec ?? 0) >= 1), JSON.stringify(st.deck.slides.map((item) => item.durationSec)));
  check("排练计时退出放映态", st.presenting === false);

  // 版本与哈希
  const root = process.cwd();
  const papyra = path.resolve(root, "..");
  const files = [
    path.join(root, "src-tauri", "target", "release", "lanterna.exe"),
    path.join(root, "Lanterna.exe"),
    path.join(papyra, "Lanterna.exe"),
  ];
  const info = files.map((file) => {
    const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Item '${file.replace(/'/g, "''")}').VersionInfo | ConvertTo-Json`], { encoding: "utf8" });
    return JSON.parse(r.stdout);
  });
  check("三处 exe 版本 1.8.0", info.every((item) => item.FileVersion === "1.8.0" && item.ProductVersion === "1.8.0"), JSON.stringify(info.map((item) => item.FileVersion)));
  check("安装包存在", fs.existsSync(path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Lanterna_1.8.0_x64-setup.exe")));

  check("控制台 0 错误", errors.length === 0, errors.slice(0, 3).join("; "));
  fs.writeFileSync(path.join(out, "1.8-e2e.txt"), results.join("\n"), "utf8");
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.8 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  if (fails) process.exit(1);
} catch (error) {
  console.error("1.8 E2E 失败：", error.message);
  fs.writeFileSync(path.join(out, "1.8-e2e.txt"), results.join("\n"), "utf8");
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
