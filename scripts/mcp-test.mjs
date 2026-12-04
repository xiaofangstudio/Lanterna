import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const exe = process.env.LANTERNA_EXE ? path.resolve(process.env.LANTERNA_EXE) : path.resolve("src-tauri/target/debug/lanterna.exe");
const native = path.resolve("review-1.0/M15-e2e.pptx");
const standard = path.resolve("review-1.0/M15-standard.pptx");
const transitionDeck = path.resolve("review-1.7/transition-1.7.pptx");
const out = [];
let pass = 0;
let fail = 0;
const check = (name, okay, detail = "") => {
  if (okay) { pass++; out.push(`PASS ${name}${detail ? ` · ${detail}` : ""}`); }
  else { fail++; out.push(`FAIL ${name}${detail ? ` · ${detail}` : ""}`); }
};

const child = spawn(exe, ["--mcp"], { stdio: ["pipe", "pipe", "pipe"] });
const pending = new Map();
let buffer = "";
child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  const lines = buffer.split("\n");
  buffer = lines.pop() || "";
  for (const line of lines) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  }
});
child.stderr.on("data", () => {});

function call(id, method, params) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout ${method}`)), 8000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

const init = await call(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "e2e", version: "1.0" } });
check("MCP initialize", init.result?.serverInfo?.name === "lanterna", init.result?.serverInfo?.version);
const list = await call(2, "tools/list", {});
check("MCP tools/list 4", list.result?.tools?.length === 4, `${list.result?.tools?.length}`);
check("MCP 工具名", ["lanterna_info", "lanterna_read_text", "lanterna_validate_package", "lanterna_deck_json"].every((name) => list.result.tools.some((tool) => tool.name === name)));

const infoNative = await call(3, "tools/call", { name: "lanterna_info", arguments: { path: native } });
const payloadNative = JSON.parse(infoNative.result.content[0].text);
check("MCP 原生识别", payloadNative.native === true, JSON.stringify(payloadNative));
check("MCP 原生页数", payloadNative.slides >= 3, `${payloadNative.slides}`);
check("MCP 原生备注", payloadNative.notes >= 1, `${payloadNative.notes}`);
const readNative = await call(4, "tools/call", { name: "lanterna_read_text", arguments: { path: native } });
const textNative = JSON.parse(readNative.result.content[0].text);
check("MCP 提取文字", textNative.text.includes("要点一") && textNative.text.includes("这一页讲三件事"), "文字与备注");
const validate = await call(5, "tools/call", { name: "lanterna_validate_package", arguments: { path: native } });
const validated = JSON.parse(validate.result.content[0].text);
check("MCP 包校验", validated.ok === true && validated.native === true, JSON.stringify(validated.issues));
const deck = await call(6, "tools/call", { name: "lanterna_deck_json", arguments: { path: native } });
const deckJson = JSON.parse(deck.result.content[0].text);
check("MCP 返回原生 deck", deckJson.theme === "ember" && deckJson.slides.length === payloadNative.slides, `${deckJson.theme}/${deckJson.slides?.length}`);
check("MCP 原生 deck 备注字段可读", deckJson.slides.some((slide) => typeof slide.notes === "string" && slide.notes.trim()), deckJson.slides.map((s) => (s.notes || "").slice(0, 12)).join("|"));

const infoStd = await call(7, "tools/call", { name: "lanterna_info", arguments: { path: standard } });
const payloadStd = JSON.parse(infoStd.result.content[0].text);
check("MCP 普通包不冒充原生", payloadStd.native === false, JSON.stringify(payloadStd));
check("MCP 普通包页数", payloadStd.slides === 2, `${payloadStd.slides}`);
const deckStd = await call(8, "tools/call", { name: "lanterna_deck_json", arguments: { path: standard } });
const deckStdJson = JSON.parse(deckStd.result.content[0].text);
check("MCP 普通包 deck 按页映射备注", Array.isArray(deckStdJson.slides) && deckStdJson.slides.length === 2 && deckStdJson.slides.every((slide) => typeof slide.notes === "string"), JSON.stringify(deckStdJson.slides.map((s) => (s.notes || "").slice(0, 12))));

const deckTrans = await call(9, "tools/call", { name: "lanterna_deck_json", arguments: { path: transitionDeck } });
const deckTransJson = JSON.parse(deckTrans.result.content[0].text);
const trans = deckTransJson.slides.map((slide) => slide.transition);
check("MCP 每页返回 transition 字段", Array.isArray(trans) && trans.length === 3 && trans.every((t) => t && typeof t.kind === "string"), JSON.stringify(trans));
check("MCP 切换 kind/direction 一致", trans[0]?.kind === "fade" && trans[1]?.kind === "push" && trans[1]?.direction === "up" && trans[2]?.kind === "wipe" && trans[2]?.direction === "left", JSON.stringify(trans));

child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "exit" }) + "\n");
child.stdin.end();
const summary = `Lanterna MCP · PASS ${pass} / FAIL ${fail}\n${out.join("\n")}\n`;
fs.writeFileSync(path.resolve("review-1.0/mcp-test.txt"), summary);
console.log(summary);
process.exit(fail ? 1 : 0);
