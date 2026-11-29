import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const out = path.resolve("review-1.6");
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

const NOTES = ["壹页备注·开场要点 Lanterna16", "贰页备注·中段展开 Lanterna16", "叁页备注·收尾总结 Lanterna16"];

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const page = (await browser.pages()).find((item) => !item.url().includes("presenter") && (item.url().includes("1430") || item.url().startsWith("tauri"))) || (await browser.pages())[0];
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
  check("版本 1.6.0", (await page.evaluate(() => window.__lanterna.version)) === "1.6.0", await page.evaluate(() => window.__lanterna.version));

  const state = () => page.evaluate(() => window.__lanterna.getState());

  await page.evaluate(() => window.__lanterna.newDeck("ember"));
  await sleep(300);

  // ---- 写入三页备注 ----
  for (let i = 0; i < 3; i += 1) {
    await page.evaluate((at) => window.__lanterna.go(at), i);
    await sleep(120);
    await page.evaluate((text) => window.__lanterna.setNotes(text), NOTES[i]);
    await sleep(120);
  }
  await page.evaluate(() => window.__lanterna.go(0));
  await sleep(200);
  let st = await state();
  check("备注已持久化到 deck", st.deck.slides.every((slide, i) => slide.notes === NOTES[i]), st.deck.slides.map((s) => s.notes).join("|"));

  // ---- 导出 pptx 并核验标准 notesSlides 部件 ----
  const pptxPath = path.join(out, "notes-1.6.pptx");
  fs.rmSync(pptxPath, { force: true });
  await page.evaluate((file) => window.__lanterna.exportPptx(file), pptxPath);
  await sleep(1000);
  check("导出 pptx 存在", fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 10000, `${fs.existsSync(pptxPath) ? fs.statSync(pptxPath).size : 0} B`);

  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  const names = Object.keys(zip.files);
  const notesSlides = names.filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name)).sort();
  const notesMasters = names.filter((name) => /^ppt\/notesMasters\/notesMaster\d+\.xml$/.test(name));
  check("生成 notesMaster", notesMasters.length >= 1, notesMasters.join(","));
  check("三页 notesSlide 部件", notesSlides.length === 3, `n=${notesSlides.length}`);

  const rels1 = await zip.file("ppt/slides/_rels/slide1.xml.rels")?.async("string") ?? "";
  check("slide1 关系指向 notesSlide", rels1.includes("notesSlide"), rels1.slice(0, 160));
  const notesTexts = [];
  for (let i = 1; i <= 3; i += 1) {
    const xml = await zip.file(`ppt/notesSlides/notesSlide${i}.xml`)?.async("string") ?? "";
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]);
    notesTexts.push(texts.join(""));
  }
  notesTexts.forEach((text, i) => {
    check(`notesSlide${i + 1} 文本为备注原文`, text.includes(NOTES[i]), text.slice(0, 60));
  });

  // ---- 原生 PowerPoint COM 回读备注 ----
  const ps1 = path.join(out, "com-notes.ps1");
  fs.writeFileSync(ps1, `
param([string]$Pptx)
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
$rows = @()
for ($i = 1; $i -le $pres.Slides.Count; $i++) {
  $notes = ""
  foreach ($s in $pres.Slides.Item($i).NotesPage.Shapes) {
    if ($s.HasTextFrame -eq -1) { $notes += $s.TextFrame.TextRange.Text }
  }
  $rows += [pscustomobject]@{ Index=$i; Notes=$notes }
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
  check("COM 读出三页备注", comRows.length === 3, `n=${comRows.length}`);
  comRows.forEach((row, i) => {
    check(`COM 第 ${i + 1} 页备注一致`, String(row.Notes ?? "").replace(/\r?\n/g, "").includes(NOTES[i]), String(row.Notes ?? "").slice(0, 60));
  });

  // ---- 演讲者 HUD 真流程 + 排练计时 ----
  await page.evaluate(() => window.__lanterna.present(0));
  let presenter = null;
  for (let i = 0; i < 20; i += 1) {
    await sleep(400);
    presenter = (await browser.pages()).find((p) => p.url().includes("presenter"));
    if (presenter) break;
  }
  check("讲者 HUD 窗口打开", Boolean(presenter), String((await browser.pages()).length));
  await presenter.waitForFunction(() => Boolean(window.__pv), { timeout: 8000 });

  const pv = () => presenter.evaluate(() => window.__pv);
  let pvState = await pv();
  check("HUD 初始页码 1/3", pvState.index === 0 && pvState.total === 3, JSON.stringify({ index: pvState.index, total: pvState.total }));
  check("HUD 显示本页备注", (await presenter.$eval(".pv-notes-text", (n) => n.textContent)).includes(NOTES[0]), "备注全文可见");
  check("HUD 带逐页计时明细", Array.isArray(pvState.slideTimes) && pvState.slideTimes.length === 3, JSON.stringify(pvState.slideTimes));

  const sumMs = (list) => (list || []).reduce((a, b) => a + b, 0);

  // 计时流程：开始 → 3s → 切页 → 2s → 暂停 → 1s → 继续 → 1s → 结束
  await sleep(3000);
  pvState = await pv();
  let totalMs = pvState.elapsedMs;
  let perMs = pvState.slideTimesMs.slice();
  check("逐页明细条数与页数一致", perMs.length === 3, `n=${perMs.length} ${JSON.stringify(perMs)}`);
  check("总计 = 逐页之和（首页，±300ms）", Math.abs(totalMs - sumMs(perMs)) <= 300, `total=${totalMs} sum=${sumMs(perMs)}`);
  check("总计 ≥ 本页（首页）", totalMs >= perMs[0] - 50, `total=${totalMs} current=${perMs[0]}`);

  // 切到第二页，再走 2s
  await presenter.click('.pv-controls button:nth-child(3)');
  await sleep(500);
  pvState = await pv();
  const mainPresent = await page.evaluate(() => window.__presenter);
  check("HUD 下一页同步到主窗口", pvState.index === 1 && mainPresent.index === 1, JSON.stringify({ pv: pvState.index, main: mainPresent?.index }));
  check("HUD 切页后备注更新", (await presenter.$eval(".pv-notes-text", (n) => n.textContent)).includes(NOTES[1]), "第二页备注");
  await sleep(2000);
  pvState = await pv();
  totalMs = pvState.elapsedMs;
  perMs = pvState.slideTimesMs.slice();
  check("总计 = 逐页之和（切页后，±300ms）", Math.abs(totalMs - sumMs(perMs)) <= 300, `total=${totalMs} sum=${sumMs(perMs)}`);
  check("总计 ≥ 本页（第二页）", totalMs >= perMs[1] - 50, `total=${totalMs} current=${perMs[1]}`);

  // 暂停 1s：计时停止累加
  await presenter.click('.pv-controls button:nth-child(2)');
  await sleep(300);
  pvState = await pv();
  check("HUD 进入暂停态", pvState.paused === true, `paused=${pvState.paused}`);
  const pausedElapsed = pvState.elapsedMs;
  const pausedPer = pvState.slideTimesMs.slice();
  await sleep(1000);
  pvState = await pv();
  check("暂停期间总计时冻结", Math.abs(pvState.elapsedMs - pausedElapsed) <= 50, `${pausedElapsed} → ${pvState.elapsedMs}`);
  check("暂停期间逐页计时冻结", Math.abs(sumMs(pvState.slideTimesMs) - sumMs(pausedPer)) <= 50, `${sumMs(pausedPer)} → ${sumMs(pvState.slideTimesMs)}`);

  // 继续：接着累加 1s
  await presenter.click('.pv-controls button:nth-child(2)');
  await sleep(300);
  pvState = await pv();
  check("继续后恢复计时", pvState.paused === false && pvState.elapsedMs >= pausedElapsed, `paused=${pvState.paused} ${pausedElapsed} → ${pvState.elapsedMs}`);
  await sleep(1000);

  // 结束放映：汇总总时长与逐页明细
  await presenter.click('.pv-controls button:nth-child(4)');
  await sleep(800);
  check("结束后讲者窗口关闭", (await browser.pages()).filter((p) => p.url().includes("presenter")).length === 0, "已关闭");
  const summary = await page.evaluate(() => window.__presenterSummary);
  check("结束给出总时长与逐页明细", summary && summary.perSlide.length === 3 && summary.totalSec >= 0, JSON.stringify(summary));
  check("逐页明细条数与页数一致", Array.isArray(summary.perSlideMs) && summary.perSlideMs.length === 3, JSON.stringify(summary.perSlideMs));
  check("结束总计 = 逐页之和（±300ms）", Math.abs(summary.totalMs - sumMs(summary.perSlideMs)) <= 300, `total=${summary.totalMs} sum=${sumMs(summary.perSlideMs)}`);
  check("逐页明细非负且合计合理", summary.perSlide.every((n) => n >= 0) && summary.perSlideMs.every((n) => n >= 0), JSON.stringify(summary.perSlide));

  // ---- 多选右键菜单 ----
  await sleep(300);
  const ids = await page.evaluate(() => {
    const a = window.__lanterna.addShape("rect");
    const b = window.__lanterna.addShape("rect");
    const c = window.__lanterna.addShape("rect");
    return { a: a.id, b: b.id, c: c.id };
  });
  const box = { a: { x: 100, y: 100, w: 120, h: 80 }, b: { x: 400, y: 200, w: 100, h: 120 }, c: { x: 700, y: 120, w: 140, h: 90 } };
  for (const [key, id] of Object.entries(ids)) {
    await page.evaluate(({ id, box }) => window.__lanterna.setBox(id, box), { id, box: box[key] });
  }
  await sleep(150);
  await page.evaluate((ids) => window.__lanterna.selectMany(Object.values(ids)), ids);
  await page.evaluate(() => window.__lanterna.setAlignBaseline("page"));
  await sleep(150);

  const openMenu = async () => {
    await page.evaluate(() => {
      const shell = document.querySelector(".canvas-shell");
      const rect = shell.getBoundingClientRect();
      shell.dispatchEvent(new MouseEvent("contextmenu", { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true }));
    });
    await sleep(150);
  };
  await openMenu();
  let menu = await page.$(".context-menu");
  check("多选右键菜单出现", Boolean(menu), "contextmenu");
  const distState = await page.evaluate(() => ({
    h: document.querySelector('[aria-label="横向分布"]')?.disabled,
    v: document.querySelector('[aria-label="纵向分布"]')?.disabled,
    align: document.querySelector('[aria-label="左对齐"]')?.disabled,
  }));
  check("三对象分布可用、对齐可用", distState.h === false && distState.v === false && distState.align === false, JSON.stringify(distState));

  await page.click('.context-menu [aria-label="左对齐"]');
  await sleep(150);
  const els = () => state().then((s) => s.deck.slides[s.index].elements);
  let after = await Promise.all([ids.a, ids.b, ids.c].map((id) => els().then((list) => list.find((el) => el.id === id))));
  check("菜单左对齐数值断言", after.every((el) => el.x === 0), after.map((el) => el.x).join(","));

  // 撤销回退
  const preUndo = after.map((el) => ({ x: el.x, y: el.y }));
  await page.evaluate(() => window.__lanterna.undo());
  await sleep(150);
  after = await Promise.all([ids.a, ids.b, ids.c].map((id) => els().then((list) => list.find((el) => el.id === id))));
  check("菜单对齐撤销回退", after.every((el, i) => el.x !== 0), JSON.stringify(after.map((el) => el.x)));

  // 两对象：分布禁用
  await page.evaluate(([a, b]) => window.__lanterna.selectMany([a, b]), [ids.a, ids.b]);
  await sleep(120);
  await openMenu();
  const singleState = await page.evaluate(() => ({
    h: document.querySelector('[aria-label="横向分布"]')?.disabled,
    v: document.querySelector('[aria-label="纵向分布"]')?.disabled,
    align: document.querySelector('[aria-label="左对齐"]')?.disabled,
  }));
  check("两对象分布禁用、对齐可用", singleState.h === true && singleState.v === true && singleState.align === false, JSON.stringify(singleState));

  // 点外部关闭菜单，不与框选冲突
  await page.mouse.click(20, 20);
  await sleep(150);
  check("点外部关闭右键菜单", (await page.$(".context-menu")) === null, "menu closed");

  check("控制台无错误", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  fail++;
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  const summary = `Lanterna 1.6 备注 / HUD / 右键菜单 E2E · PASS ${pass} / FAIL ${fail}\n${results.join("\n")}\n`;
  fs.writeFileSync(path.join(out, "e2e-1.6.txt"), summary, "utf8");
  console.log(summary);
}
