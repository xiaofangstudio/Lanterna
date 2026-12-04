//! Lanterna 自带 MCP（stdio JSON-RPC）。只读 `.pptx`，含 `ppt/lanterna.xml` 时返回完整演示 JSON。

use base64::{engine::general_purpose::STANDARD, Engine as _};
use roxmltree::Document;
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::Path;

const PROTOCOL_FALLBACK: &str = "2024-11-05";

struct Package {
    path: String,
    title: String,
    slides: usize,
    elements: usize,
    notes: usize,
    text: String,
    deck: Option<Value>,
    native: bool,
    notes_list: Vec<String>,
    transitions: Vec<Value>,
}

pub fn run_stdio() -> i32 {
    eprintln!("[lanterna-mcp] stdio server ready");
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(value) => value,
            Err(_) => return 1,
        };
        if line.trim().is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(line.trim()) {
            Ok(value) => value,
            Err(_) => {
                let _ = writeln!(stdout, "{}", error_response(Value::Null, -32700, "JSON 解析失败"));
                let _ = stdout.flush();
                continue;
            }
        };
        if request.get("method").and_then(Value::as_str) == Some("exit") {
            break;
        }
        let Some(id) = request.get("id").cloned() else { continue };
        let method = request.get("method").and_then(Value::as_str).unwrap_or("");
        let params = request.get("params").cloned().unwrap_or(Value::Null);
        let response = match method {
            "initialize" => initialize(id, &params),
            "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
            "tools/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tools() } }),
            "tools/call" => {
                let name = params.get("name").and_then(Value::as_str).unwrap_or("");
                let arguments = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                tool_result(id, call(name, &arguments))
            }
            _ => error_response(id, -32601, "不支持的方法"),
        };
        let _ = writeln!(stdout, "{response}");
        let _ = stdout.flush();
    }
    0
}

fn initialize(id: Value, params: &Value) -> Value {
    let version = params.get("protocolVersion").and_then(Value::as_str).unwrap_or(PROTOCOL_FALLBACK);
    json!({
        "jsonrpc": "2.0", "id": id, "result": {
            "protocolVersion": version,
            "capabilities": { "tools": { "listChanged": false } },
            "serverInfo": { "name": "lanterna", "title": "Lanterna 演示文稿", "version": env!("CARGO_PKG_VERSION") },
            "instructions": "Lanterna 的本地演示文稿工具。读取标准 .pptx；若含 ppt/lanterna.xml，返回原生完整演示 JSON。全部工具只读。"
        }
    })
}

fn tools() -> Vec<Value> {
    let schema = json!({
        "type": "object",
        "properties": { "path": { "type": "string", "description": "本机绝对路径 .pptx" } },
        "required": ["path"]
    });
    vec![
        json!({ "name": "lanterna_info", "description": "页数、元素数、备注数、标题与原生状态", "inputSchema": schema }),
        json!({ "name": "lanterna_read_text", "description": "按页提取全部可见文字", "inputSchema": schema }),
        json!({ "name": "lanterna_validate_package", "description": "校验 pptx 必需部件与 lanterna.xml", "inputSchema": schema }),
        json!({ "name": "lanterna_deck_json", "description": "返回原生演示 JSON；普通 pptx 返回文本导入模型", "inputSchema": schema }),
    ]
}

fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn tool_result(id: Value, output: Result<Value, String>) -> Value {
    match output {
        Ok(value) => json!({
            "jsonrpc": "2.0", "id": id,
            "result": { "content": [{ "type": "text", "text": serde_json::to_string_pretty(&value).unwrap_or_default() }], "isError": false }
        }),
        Err(error) => json!({
            "jsonrpc": "2.0", "id": id,
            "result": { "content": [{ "type": "text", "text": error }], "isError": true }
        }),
    }
}

fn call(name: &str, arguments: &Value) -> Result<Value, String> {
    let package = load(path_argument(arguments)?)?;
    match name {
        "lanterna_info" => Ok(info(&package)),
        "lanterna_read_text" => Ok(json!({ "title": package.title, "pages": package.slides, "text": package.text, "native": package.native })),
        "lanterna_validate_package" => validate(&package),
        "lanterna_deck_json" => Ok(package.deck.clone().unwrap_or_else(|| json!({
            "title": package.title,
            "imported": true,
            "slides": package.notes_list.iter().zip(&package.transitions).map(|(note, transition)| json!({ "notes": note, "transition": transition })).collect::<Vec<Value>>(),
        }))),
        _ => Err(format!("未知工具：{name}")),
    }
}

fn path_argument(arguments: &Value) -> Result<String, String> {
    arguments.get("path").and_then(Value::as_str).map(|value| value.to_string())
        .filter(|value| !value.trim().is_empty()).ok_or_else(|| "缺少 path 参数".into())
}

fn slide_notes_for_index(zip: &mut zip::ZipArchive<std::fs::File>, index: usize) -> String {
    let rels_name = format!("ppt/slides/_rels/slide{index}.xml.rels");
    let mut rels_xml = String::new();
    {
        use std::io::Read;
        match zip.by_name(&rels_name) { Ok(mut part) => { let _ = part.read_to_string(&mut rels_xml); }, Err(_) => return String::new() }
    }
    let target = rels_xml
        .split("<Relationship")
        .skip(1)
        .find(|chunk| chunk.contains("notesSlide"))
        .and_then(|chunk| chunk.split("Target=\"").nth(1))
        .and_then(|rest| rest.split('"').next())
        .unwrap_or("");
    if target.is_empty() { return String::new(); }
    let notes_name = match target.strip_prefix("../") { Some(rest) => format!("ppt/{rest}"), None => target.to_string() };
    let mut notes_xml = String::new();
    {
        use std::io::Read;
        match zip.by_name(&notes_name) { Ok(mut part) => { let _ = part.read_to_string(&mut notes_xml); }, Err(_) => return String::new() }
    }
    Document::parse(&notes_xml)
        .map(|doc| doc.descendants().filter(|node| node.tag_name().name() == "t").filter_map(|node| node.text()).collect::<Vec<_>>().join("\n"))
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn transition_of(xml: &str) -> Value {
    let dir_name = |dir: &str| match dir { "u" => "up", "d" => "down", "l" => "left", "r" => "right", _ => "right" };
    if xml.contains("<p:fade") { return json!({ "kind": "fade", "direction": null }); }
    if let Some(pos) = xml.find("<p:push") {
        let chunk = &xml[pos..(pos + 120).min(xml.len())];
        let dir = chunk.split("dir=\"").nth(1).and_then(|rest| rest.split('"').next()).unwrap_or("r");
        return json!({ "kind": "push", "direction": dir_name(dir) });
    }
    if let Some(pos) = xml.find("<p:wipe") {
        let chunk = &xml[pos..(pos + 120).min(xml.len())];
        let dir = chunk.split("dir=\"").nth(1).and_then(|rest| rest.split('"').next()).unwrap_or("r");
        return json!({ "kind": "wipe", "direction": dir_name(dir) });
    }
    json!({ "kind": "none", "direction": null })
}

fn normalize_slide_transition(slide: &mut Value) {
    let kind = slide.get("transition").and_then(Value::as_str).unwrap_or("none");
    let mut direction = slide.get("transitionDir").and_then(Value::as_str);
    if kind != "push" && kind != "wipe" { direction = None; }
    slide["transition"] = json!({ "kind": kind, "direction": direction });
}

fn load(path: String) -> Result<Package, String> {
    let target = Path::new(&path);
    if !target.is_absolute() {
        return Err("路径必须是本机绝对路径".into());
    }
    let file = std::fs::File::open(target).map_err(|e| format!("打开失败：{e}"))?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("不是有效 pptx：{e}"))?;
    let mut text = String::new();
    let mut slides = 0usize;
    let mut deck = None;
    let mut notes_list: Vec<String> = Vec::new();
    let mut transitions: Vec<Value> = Vec::new();
    if let Ok(mut part) = zip.by_name("ppt/lanterna.xml") {
        let mut xml = String::new();
        use std::io::Read;
        part.read_to_string(&mut xml).map_err(|e| format!("读取 lanterna.xml 失败：{e}"))?;
        if let Ok(doc) = Document::parse(&xml) {
            if let Some(node) = doc.descendants().find(|node| node.tag_name().name() == "lanterna") {
                let encoded = node.text().unwrap_or("").trim();
                if let Ok(bytes) = STANDARD.decode(encoded.as_bytes()) {
                    if let Ok(mut value) = serde_json::from_slice::<Value>(&bytes) {
                        slides = value.get("slides").and_then(Value::as_array).map(|items| items.len()).unwrap_or(0);
                        if let Some(items) = value.get("slides").and_then(Value::as_array) {
                            for slide in items {
                                if let Some(elements) = slide.get("elements").and_then(Value::as_array) {
                                    for element in elements {
                                        if let Some(content) = element.get("text").and_then(Value::as_str) {
                                            if !content.trim().is_empty() {
                                                text.push_str(content);
                                                text.push('\n');
                                            }
                                        }
                                    }
                                }
                                let mut slide_notes = String::new();
                                if let Some(notes) = slide.get("notes").and_then(Value::as_str) {
                                    if !notes.trim().is_empty() { text.push_str(notes); text.push('\n'); }
                                    slide_notes = notes.trim().to_string();
                                }
                                notes_list.push(slide_notes);
                                transitions.push(json!({
                                    "kind": slide.get("transition").and_then(Value::as_str).unwrap_or("none"),
                                    "direction": slide.get("transitionDir").and_then(Value::as_str)
                                }));
                                text.push_str("\n---\n");
                            }
                        }
                        if let Some(items) = value.get_mut("slides").and_then(Value::as_array_mut) {
                            for slide in items { normalize_slide_transition(slide); }
                        }
                        deck = Some(value);
                    }
                }
            }
        }
    }
    if deck.is_none() {
        for index in 1..=200 {
            let name = format!("ppt/slides/slide{index}.xml");
            let mut xml = String::new();
            {
                let mut part = match zip.by_name(&name) { Ok(value) => value, Err(_) => continue };
                use std::io::Read;
                part.read_to_string(&mut xml).map_err(|e| format!("读取 {name} 失败：{e}"))?;
            }
            slides += 1;
            if let Ok(doc) = Document::parse(&xml) {
                for node in doc.descendants().filter(|node| node.tag_name().name() == "t") {
                    if let Some(value) = node.text() {
                        text.push_str(value);
                        text.push('\n');
                    }
                }
            }
            let notes = slide_notes_for_index(&mut zip, index);
            if !notes.is_empty() { text.push_str(&notes); text.push('\n'); }
            notes_list.push(notes);
            transitions.push(transition_of(&xml));
            text.push_str("\n---\n");
        }
    }
    let title = deck.as_ref().and_then(|value| value.get("title")).and_then(Value::as_str).map(|value| value.to_string())
        .unwrap_or_else(|| target.file_stem().map(|value| value.to_string_lossy().to_string()).unwrap_or_else(|| "未命名演示".into()));
    let elements = deck.as_ref().and_then(|value| value.get("slides")).and_then(Value::as_array)
        .map(|slides| slides.iter().filter_map(|slide| slide.get("elements").and_then(Value::as_array).map(|items| items.len())).sum())
        .unwrap_or(0);
    let notes = notes_list.iter().filter(|note| !note.trim().is_empty()).count();
    let native = deck.is_some();
    Ok(Package { path, title, slides, elements, notes, text, deck, native, notes_list, transitions })
}

fn info(package: &Package) -> Value {
    let chars = package.text.chars().filter(|value| !value.is_whitespace()).count();
    json!({
        "path": package.path, "title": package.title, "slides": package.slides,
        "elements": package.elements, "notes": package.notes, "chars": chars, "native": package.native
    })
}

fn validate(package: &Package) -> Result<Value, String> {
    let target = std::fs::File::open(&package.path).map_err(|e| format!("打开失败：{e}"))?;
    let mut zip = zip::ZipArchive::new(target).map_err(|e| format!("不是有效 pptx：{e}"))?;
    let mut issues = Vec::new();
    for name in ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/_rels/presentation.xml.rels"] {
        if zip.by_name(name).is_err() { issues.push(format!("缺少 {name}")); }
    }
    if package.slides == 0 { issues.push("没有幻灯片".into()); }
    Ok(json!({
        "path": package.path, "slides": package.slides, "native": package.native,
        "issues": issues, "ok": issues.is_empty()
    }))
}
