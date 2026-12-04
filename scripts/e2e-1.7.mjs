import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const out = path.resolve("review-1.7");
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) { pass++; results.push(`PASS ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail++; results.push(`FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
  console.log(results[results.length - 1]);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

const COM_EFFECT = {
  fade: 3849,
  none: 0,
  push: { up: 3855, down: 3852, left: 3853, right: 3854 },
  wipe: { up: 2818, down: 2820, left: 2817, right: 2819 },
};

const EXPECT = [
  { kind: "fade", dir: null, xml: '<p:fade/>', com: COM_EFFECT.fade },
  { kind: "push", dir: "up", xml: '<p:push dir="u"/>', com: COM_EFFECT.push.up },
  { kind: "wipe", dir: "left", xml: '<p:wipe dir="l"/>', com: COM_EFFECT.wipe.left },
];

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  let page = (await browser.pages()).find((item) => !item.url().includes("presenter") && (item.url().includes("1430") || item.url().startsWith("tauri"))) || (await browser.pages())[0];
  for (const stale of await browser.pages()) {
    if (stale.url().includes("presenter")) await stale.close().catch(() => undefined);
  }
  const errors = [];
  page.on("dialog", (dialog) => void dialog.accept());
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__lanterna), { timeout: 60000 });
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await sleep(300);
  check("版本 1.7.0", (await page.evaluate(() => window.__lanterna.version)) === "1.7.0", await page.evaluate(() => window.__lanterna.version));

  const state = () => page.evaluate(() => window.__lanterna.getState());

  await page.evaluate(() => window.__lanterna.newDeck("ember"));
  await sleep(300);

  const setT = async (i, kind, dir) => {
    await page.evaluate((at) => window.__lanterna.go(at), i);
    await sleep(120);
    await page.evaluate((k) => window.__lanterna.setTransition(k), kind);
    await sleep(100);
    if (dir) await page.evaluate((d) => window.__lanterna.setTransitionDir(d), dir);
  };
  for (let i = 0; i < EXPECT.length; i += 1) await setT(i, EXPECT[i].kind, EXPECT[i].dir);

  let st = await state();
  const current = st.deck.slides.map((s) => ({ kind: s.transition, dir: s.transitionDir ?? null }));
  check("三页切换设置已写入", JSON.stringify(current) === JSON.stringify(EXPECT.map((e) => ({ kind: e.kind, dir: e.dir }))), JSON.stringify(current));

  // ---- 导出 pptx 并核验标准 p:transition 节点与属性 ----
  const pptxPath = path.join(out, "transition-1.7.pptx");
  fs.rmSync(pptxPath, { force: true });
  await page.evaluate((file) => window.__lanterna.exportPptx(file), pptxPath);
  await sleep(1000);
  check("导出 pptx 存在", fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 10000, `${fs.existsSync(pptxPath) ? fs.statSync(pptxPath).size : 0} B`);

  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  for (let i = 0; i < EXPECT.length; i += 1) {
    const xml = await zip.file(`ppt/slides/slide${i + 1}.xml`)?.async("string") ?? "";
    const m = xml.match(/<p:transition[\s\S]*?<\/p:transition>/);
    check(`slide${i + 1} p:transition 节点与属性`, Boolean(m) && m[0].includes(EXPECT[i].xml), m ? m[0] : "(none)");
  }

  // ---- 导入回读一致 ----
  await page.evaluate((file) => window.__lanterna.open(file), pptxPath);
  await sleep(500);
  st = await state();
  const imported = st.deck.slides.map((s) => ({ kind: s.transition, dir: s.transitionDir ?? null }));
  check("导入回读切换 kind/direction 一致", JSON.stringify(imported) === JSON.stringify(EXPECT.map((e) => ({ kind: e.kind, dir: e.dir }))), JSON.stringify(imported));

  // ---- PowerPoint COM 逐页 EntryEffect 断言 ----
  const ps1 = path.join(out, "com-transition.ps1");
  fs.writeFileSync(ps1, `
param([string]$Pptx)
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
$rows = @()
for ($i = 1; $i -le $pres.Slides.Count; $i++) {
  $rows += [pscustomobject]@{ Index=$i; EntryEffect=$pres.Slides.Item($i).SlideShowTransition.EntryEffect }
}
$pres.Close(); $ppt.Quit()
$rows | ConvertTo-Json -Compress
`, "utf8");
  const psExe = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
  const com = spawnSync(psExe, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, pptxPath], { encoding: "utf8", timeout: 60000 });
  const comText = (com.stdout || "").trim();
  check("COM 重开成功", com.status === 0 && comText.length > 0, `status=${com.status} ${(com.stderr || "").slice(0, 160)}`);
  let comRows = [];
  try { comRows = JSON.parse(comText); if (!Array.isArray(comRows)) comRows = [comRows]; } catch { comRows = []; }
  check("COM 读出三页", comRows.length === 3, `n=${comRows.length}`);
  comRows.forEach((row, i) => {
    check(`COM 第 ${i + 1} 页 EntryEffect 一致`, Number(row.EntryEffect) === EXPECT[i].com, `got=${row.EntryEffect} want=${EXPECT[i].com}`);
  });

  // ---- 全部应用：把当前页切换与方向刷到所有页 ----
  await page.evaluate(() => window.__lanterna.go(1));
  await sleep(150);
  await page.evaluate(() => window.__lanterna.applyTransitionAll("push", "up"));
  await sleep(200);
  st = await state();
  const allPush = st.deck.slides.every((s) => s.transition === "push" && s.transitionDir === "up");
  check("应用到全部：三页均为 推进·向上", allPush, JSON.stringify(st.deck.slides.map((s) => [s.transition, s.transitionDir])));

  // 恢复逐页设置供放映动画断言
  for (let i = 0; i < EXPECT.length; i += 1) await setT(i, EXPECT[i].kind, EXPECT[i].dir);

  // ---- 放映时过渡真实发生（切页后短时间内观测样式/transform/clip 变化） ----
  await page.evaluate(() => window.__lanterna.present(0));
  let presenter = null;
  for (let i = 0; i < 20; i += 1) {
    await sleep(400);
    presenter = (await browser.pages()).find((p) => p.url().includes("presenter"));
    if (presenter) break;
  }
  check("讲者窗口打开", Boolean(presenter), String((await browser.pages()).length));
  await presenter.waitForFunction(() => Boolean(window.__pv), { timeout: 8000 });

  const canvasStyle = () => page.evaluate(() => {
    const canvas = document.querySelector(".present-canvas");
    if (!canvas) return null;
    const cs = getComputedStyle(canvas);
    const matrix = cs.transform.match(/matrix\(([^)]+)\)/);
    let ty = 0;
    if (matrix) { const parts = matrix[1].split(",").map(Number); ty = parts[5] || 0; }
    return { transform: cs.transform, ty, clipPath: cs.clipPath, opacity: cs.opacity, dir: canvas.dataset.dir };
  });

  // 切到第二页：推进·向上，短时间内 canvas 仍有纵向位移
  await presenter.click('.pv-controls button:nth-child(3)');
  await sleep(120);
  let style = await canvasStyle();
  check("推进过渡：切页后存在位移 transform", Boolean(style) && style.transform !== "none" && Math.abs(style.ty) > 1, JSON.stringify(style));

  // 切到第三页：擦除·向左，短时间内 clip-path 仍为裁切展开
  await presenter.click('.pv-controls button:nth-child(3)');
  await sleep(120);
  style = await canvasStyle();
  check("擦除过渡：切页后存在 clip-path 裁切", Boolean(style) && /inset\(/.test(style.clipPath) && style.clipPath !== "inset(0px 0px 0px 0px)", JSON.stringify(style));

  // 结束放映
  await presenter.click('.pv-controls button:nth-child(4)');
  await sleep(800);
  check("结束后讲者窗口关闭", (await browser.pages()).filter((p) => p.url().includes("presenter")).length === 0, "已关闭");

  check("控制台无错误", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  fail++;
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  const summary = `Lanterna 1.7 切换效果 E2E · PASS ${pass} / FAIL ${fail}\n${results.join("\n")}\n`;
  fs.writeFileSync(path.join(out, "e2e-1.7.txt"), summary, "utf8");
  console.log(summary);
}
