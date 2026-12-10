//! Lanterna 本地文件与导出命令。

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::path::{Path, PathBuf};

pub mod export;
pub mod mcp;

#[derive(Serialize, Clone)]
pub struct SaveResult {
    pub path: String,
    pub bytes: u64,
}

pub fn write_atomic(path: &Path, data: &[u8]) -> Result<u64, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_millis())
        .unwrap_or(0);
    let temp = path.with_extension(format!("tmp-{stamp}"));
    std::fs::write(&temp, data).map_err(|e| format!("写入临时文件失败：{e}"))?;
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("替换目标文件失败：{e}")
    })?;
    Ok(path.metadata().map(|meta| meta.len()).unwrap_or(data.len() as u64))
}

fn absolute(path: &str) -> Result<PathBuf, String> {
    let target = PathBuf::from(path);
    if !target.is_absolute() {
        return Err("路径必须是本机绝对路径".into());
    }
    Ok(target)
}

#[tauri::command]
fn read_file_base64(path: String) -> Result<String, String> {
    let target = absolute(&path)?;
    let bytes = std::fs::read(&target).map_err(|e| format!("读取失败：{e}"))?;
    Ok(STANDARD.encode(bytes))
}

#[tauri::command]
fn write_file_base64(path: String, data: String) -> Result<SaveResult, String> {
    let target = absolute(&path)?;
    let bytes = STANDARD.decode(data.as_bytes()).map_err(|e| format!("文件数据不是合法 base64：{e}"))?;
    let bytes = write_atomic(&target, &bytes)?;
    Ok(SaveResult { path: target.to_string_lossy().to_string(), bytes })
}

#[tauri::command]
fn write_text_file(path: String, text: String) -> Result<SaveResult, String> {
    let target = absolute(&path)?;
    let bytes = write_atomic(&target, text.as_bytes())?;
    Ok(SaveResult { path: target.to_string_lossy().to_string(), bytes })
}

#[tauri::command]
fn export_pdf(html: String, output: String) -> Result<SaveResult, String> {
    crate::export::pdf(&html, &output)
}

#[tauri::command]
fn open_presenter(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window("presenter") {
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let url = if cfg!(debug_assertions) {
        tauri::WebviewUrl::External("http://127.0.0.1:1430/presenter.html".parse().expect("valid presenter url"))
    } else {
        tauri::WebviewUrl::App("presenter.html".into())
    };
    tauri::WebviewWindowBuilder::new(&app, "presenter", url)
        .title("Lanterna · 讲者视图")
        .inner_size(940.0, 720.0)
        .min_inner_size(760.0, 560.0)
        .visible(true)
        .center()
        .build()
        .map(|_| ())
        .map_err(|error| format!("打开讲者视图失败：{error}"))
}

#[tauri::command]
fn presenter_state(app: tauri::AppHandle, label: String, payload: serde_json::Value) {
    use tauri::Emitter;
    let _ = app.emit_to(&label, "lanterna:presenter", payload);
}

#[tauri::command]
fn presenter_action(app: tauri::AppHandle, action: String, payload: Option<serde_json::Value>) {
    use tauri::Emitter;
    let _ = app.emit_to("main", "lanterna:presenter-action", serde_json::json!({ "action": action, "payload": payload }));
}

#[tauri::command]
fn close_presenter(app: tauri::AppHandle, label: String) {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.close();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_file_base64,
            write_file_base64,
            write_text_file,
            export_pdf,
            open_presenter,
            presenter_state,
            presenter_action,
            close_presenter,
            copy_text
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lanterna");
}

#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|error| error.to_string())?;
    clipboard.set_text(text).map_err(|error| error.to_string())
}