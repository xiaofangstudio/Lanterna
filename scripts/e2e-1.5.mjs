import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const cdp = process.env.LANTERNA_CDP || "http://127.0.0.1:9473";
const out = path.resolve("review-1.5");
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
  check("版本 1.7.0", (await page.evaluate(() => window.__lanterna.version)) === "1.7.0", await page.evaluate(() => window.__lanterna.version));

  const state = () => page.evaluate(() => window.__lanterna.getState());
  const els = () => state().then((s) => s.deck.slides[s.index].elements);
  const byId = async (id) => (await els()).find((el) => el.id === id);

  await page.evaluate(() => { window.__lanterna.newDeck("ember"); });
  await sleep(300);
  await page.evaluate(() => window.__lanterna.go(0));
  await sleep(200);

  // 受控几何：三个对象放在已知位置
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

  // 多选
  await page.evaluate((ids) => window.__lanterna.selectMany(Object.values(ids)), ids);
  await sleep(150);
  let st = await state();
  check("多选选中 3 个对象", st.selectedIds.length === 3, `n=${st.selectedIds.length}`);
  check("桥接暴露选区包围盒", st.selectionBbox && Math.round(st.selectionBbox.w) === 740 && Math.round(st.selectionBbox.h) === 220, JSON.stringify(st.selectionBbox));

  const resetBox = async () => {
    for (const [key, id] of Object.entries(ids)) {
      await page.evaluate(({ id, box }) => window.__lanterna.setBox(id, box), { id, box: box[key] });
    }
    await sleep(120);
  };

  // ---- 页面基准对齐 ----
  await page.evaluate(() => window.__lanterna.setAlignBaseline("page"));
  await sleep(150);
  check("基准切换为页面", (await state()).alignBaseline === "page", (await state()).alignBaseline);
  await page.evaluate(() => window.__lanterna.align("left"));
  let after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("页面基准·左对齐", after.every((el) => el.x === 0), after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("right"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("页面基准·右对齐", after[0].x === 1160 && after[1].x === 1180 && after[2].x === 1140, after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("centerH"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("页面基准·水平居中", after[0].x === 580 && after[1].x === 590 && after[2].x === 570, after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("top"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("页面基准·顶端对齐", after.every((el) => el.y === 0), after.map((el) => el.y).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("middle"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("页面基准·垂直居中", after[0].y === 320 && after[1].y === 300 && after[2].y === 315, after.map((el) => el.y).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("bottom"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("页面基准·底端对齐", after[0].y === 640 && after[1].y === 600 && after[2].y === 630, after.map((el) => el.y).join(","));

  // ---- 选区基准对齐 ----
  await resetBox();
  await page.evaluate(() => window.__lanterna.setAlignBaseline("selection"));
  await sleep(150);
  check("基准切换为选区", (await state()).alignBaseline === "selection", (await state()).alignBaseline);
  await page.evaluate(() => window.__lanterna.align("left"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("选区基准·左对齐", after.every((el) => el.x === 100), after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("right"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("选区基准·右对齐", after[0].x === 720 && after[1].x === 740 && after[2].x === 700, after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("centerH"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("选区基准·水平居中", after[0].x === 410 && after[1].x === 420 && after[2].x === 400, after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("top"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("选区基准·顶端对齐", after.every((el) => el.y === 100), after.map((el) => el.y).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("middle"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("选区基准·垂直居中", after[0].y === 170 && after[1].y === 150 && after[2].y === 165, after.map((el) => el.y).join(","));

  await resetBox();
  await page.evaluate(() => window.__lanterna.align("bottom"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("选区基准·底端对齐", after[0].y === 240 && after[1].y === 200 && after[2].y === 230, after.map((el) => el.y).join(","));

  // ---- 分布 ----
  await resetBox();
  await page.evaluate(() => window.__lanterna.distribute("h"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("横向等间距分布", after[0].x === 100 && after[1].x === 410 && after[2].x === 700, after.map((el) => el.x).join(","));

  await resetBox();
  await page.evaluate(({ ids }) => {
    window.__lanterna.setBox(ids.a, { y: 100 });
    window.__lanterna.setBox(ids.b, { y: 300 });
    window.__lanterna.setBox(ids.c, { y: 180 });
  }, { ids });
  await sleep(120);
  await page.evaluate(() => window.__lanterna.distribute("v"));
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("纵向等间距分布", after[0].y === 100 && after.find((el) => el.id === ids.c).y === 195 && after[1].y === 300, after.map((el) => `${el.id.slice(-4)}:${el.y}`).join(","));

  // ---- 禁用态：少于 3 个对象 ----
  await page.evaluate(([a, b]) => window.__lanterna.selectMany([a, b]), [ids.a, ids.b]);
  await sleep(150);
  const disabled = await page.evaluate(() => ({
    h: document.querySelector('[aria-label="横向分布"]')?.disabled,
    v: document.querySelector('[aria-label="纵向分布"]')?.disabled,
    alignLeft: document.querySelector('[aria-label="左对齐"]')?.disabled,
  }));
  check("分布按钮 <3 对象禁用", disabled.h === true && disabled.v === true, JSON.stringify(disabled));
  check("对齐按钮单选仍可用", disabled.alignLeft === false, JSON.stringify(disabled));

  // ---- 撤销回退 ----
  await page.evaluate(([a, b, c]) => window.__lanterna.selectMany([a, b, c]), Object.values(ids));
  await resetBox();
  const preUndo = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]).then((els) => els.map((el) => ({ x: el.x, y: el.y })));
  await page.evaluate(() => window.__lanterna.align("left"));
  await sleep(120);
  await page.evaluate(() => window.__lanterna.undo());
  await sleep(150);
  after = await Promise.all([byId(ids.a), byId(ids.b), byId(ids.c)]);
  check("撤销后坐标完全回退", after.every((el, i) => el.x === preUndo[i].x && el.y === preUndo[i].y), JSON.stringify({ preUndo, after: after.map((el) => ({ x: el.x, y: el.y })) }));

  // ---- 导出 pptx：xfrm 断言 ----
  await resetBox();
  const pptxPath = path.join(out, "align-1.5.pptx");
  fs.rmSync(pptxPath, { force: true });
  await page.evaluate((file) => window.__lanterna.exportPptx(file), pptxPath);
  await sleep(1000);
  check("导出 pptx 存在", fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 10000, `${fs.existsSync(pptxPath) ? fs.statSync(pptxPath).size : 0} B`);

  const bytes = fs.readFileSync(pptxPath);
  const zip = await JSZip.loadAsync(bytes);
  const slideXml = await zip.file("ppt/slides/slide1.xml").async("string");
  const blocks = slideXml.match(/<p:(sp|pic|graphicFrame)>[\s\S]*?<\/p:\1>/g) || [];
  const xfrms = blocks.map((block) => {
    const m = block.match(/<a:off x="(\d+)" y="(\d+)"\s*\/><a:ext cx="(\d+)" cy="(\d+)"/);
    return m ? { x: Number(m[1]), y: Number(m[2]), cx: Number(m[3]), cy: Number(m[4]) } : null;
  }).filter((item) => item !== null);
  const deckEls = (await els()).filter((el) => ["shape", "text", "image", "table"].includes(el.type));
  check("pptx 形状数与编辑态一致", xfrms.length === deckEls.length, `xfrm=${xfrms.length} deck=${deckEls.length}`);
  const EMU_PER_PX = 914400 * (13.333 / 1280);
  let xfrmOk = true;
  const xfrmDetail = [];
  deckEls.forEach((el, i) => {
    const f = xfrms[i];
    const expect = { x: el.x * EMU_PER_PX, y: el.y * EMU_PER_PX, cx: el.w * EMU_PER_PX, cy: el.h * EMU_PER_PX };
    const tol = 1500;
    const ok = f && Math.abs(f.x - expect.x) <= tol && Math.abs(f.y - expect.y) <= tol && Math.abs(f.cx - expect.cx) <= tol && Math.abs(f.cy - expect.cy) <= tol;
    if (!ok) xfrmOk = false;
    xfrmDetail.push(`${el.id.slice(-4)}:${ok ? "ok" : `x${f?.x}/${Math.round(expect.x)}`}`);
  });
  check("pptx xfrm off/ext 与编辑态一致", xfrmOk, xfrmDetail.join(" "));

  // ---- 原生 PowerPoint COM 重读 ----
  const ps1 = path.join(out, "com-check.ps1");
  fs.writeFileSync(ps1, `
param([string]$Pptx)
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
$slide = $pres.Slides.Item(1)
$shapes = @()
foreach ($s in $slide.Shapes) {
  $shapes += [pscustomobject]@{ Left=$s.Left; Top=$s.Top; Width=$s.Width; Height=$s.Height }
}
$pres.Close(); $ppt.Quit()
$shapes | ConvertTo-Json -Compress
`, "utf8");
  const psExe = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
  const com = spawnSync(psExe, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, pptxPath], { encoding: "utf8", timeout: 60000 });
  const comText = (com.stdout || "").trim();
  check("COM 重开成功", com.status === 0 && comText.length > 0, `status=${com.status} ${(com.stderr || "").slice(0, 160)}`);
  let comShapes = [];
  try { comShapes = JSON.parse(comText); if (!Array.isArray(comShapes)) comShapes = [comShapes]; } catch { comShapes = []; }
  const PT_PER_PX = 72 * (13.333 / 1280);
  let comOk = true;
  const comDetail = [];
  deckEls.forEach((el, i) => {
    const f = comShapes[i];
    const expect = { Left: el.x * PT_PER_PX, Top: el.y * PT_PER_PX, Width: el.w * PT_PER_PX, Height: el.h * PT_PER_PX };
    const tol = 2;
    const ok = f && Math.abs(f.Left - expect.Left) <= tol && Math.abs(f.Top - expect.Top) <= tol && Math.abs(f.Width - expect.Width) <= tol && Math.abs(f.Height - expect.Height) <= tol;
    if (!ok) comOk = false;
    comDetail.push(`${el.id.slice(-4)}:${ok ? "ok" : `L${f?.Left}/${Math.round(expect.Left)}`}`);
  });
  check("COM 读回 Left/Top/Width/Height 一致", comOk && comShapes.length === deckEls.length, comDetail.join(" "));

  check("控制台无错误", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  fail++;
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  const summary = `Lanterna 1.5 对齐与分布 E2E · PASS ${pass} / FAIL ${fail}\n${results.join("\n")}\n`;
  fs.writeFileSync(path.join(out, "e2e-1.5.txt"), summary, "utf8");
  console.log(summary);
}
