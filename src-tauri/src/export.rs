use crate::SaveResult;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub fn pdf(html: &str, output: &str) -> Result<SaveResult, String> {
    let edge = edge_binary().ok_or_else(|| "未找到 Microsoft Edge，无法生成 PDF".to_string())?;
    let out = PathBuf::from(output);
    if !out.is_absolute() {
        return Err("导出路径必须是本机绝对路径".into());
    }
    let out = if out.extension().map(|ext| ext.to_string_lossy().eq_ignore_ascii_case("pdf")).unwrap_or(false) {
        out
    } else {
        out.with_extension("pdf")
    };
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
    }

    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or(0);
    let temp = std::env::temp_dir().join(format!("lanterna-print-{stamp}.html"));
    let profile = std::env::temp_dir().join(format!("lanterna-edge-{stamp}"));
    std::fs::write(&temp, html.as_bytes()).map_err(|e| format!("写入临时 HTML 失败：{e}"))?;
    std::fs::create_dir_all(&profile).map_err(|e| format!("创建临时浏览器目录失败：{e}"))?;
    let _ = std::fs::remove_file(&out);
    let url = format!("file:///{}", temp.to_string_lossy().replace('\\', "/"));
    let target = format!("--print-to-pdf={}", out.to_string_lossy());

    let cleanup = |temp: &Path, profile: &Path| {
        let _ = std::fs::remove_file(temp);
        let _ = std::fs::remove_dir_all(profile);
    };

    let mut child = match Command::new(edge)
        .arg("--headless=new")
        .arg("--disable-gpu")
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--no-pdf-header-footer")
        .arg(format!("--user-data-dir={}", profile.to_string_lossy()))
        .arg(target)
        .arg(url)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
    {
        Ok(value) => value,
        Err(error) => {
            cleanup(&temp, &profile);
            return Err(format!("启动 Edge 失败：{error}"));
        }
    };

    let mut bytes = 0;
    let mut stable = 0;
    let mut exited = false;
    for _ in 0..160 {
        let current = out.metadata().map(|meta| meta.len()).unwrap_or(0);
        if current > 0 && current == bytes {
            stable += 1;
            if stable >= 3 {
                break;
            }
        } else {
            stable = 0;
            bytes = current;
        }
        if !exited && child.try_wait().map(|status| status.is_some()).unwrap_or(false) {
            exited = true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if !exited {
        let _ = child.kill();
        let _ = child.wait();
    }
    cleanup(&temp, &profile);
    if bytes == 0 {
        return Err("Edge 生成 PDF 超时（未写出文件）".into());
    }
    Ok(SaveResult { path: out.to_string_lossy().to_string(), bytes })
}

fn edge_binary() -> Option<PathBuf> {
    let candidates = [
        std::env::var_os("ProgramFiles(x86)").map(|base| Path::new(&base).join("Microsoft/Edge/Application/msedge.exe")),
        std::env::var_os("ProgramFiles").map(|base| Path::new(&base).join("Microsoft/Edge/Application/msedge.exe")),
        std::env::var_os("LOCALAPPDATA").map(|base| Path::new(&base).join("Microsoft/Edge/Application/msedge.exe")),
    ];
    candidates.into_iter().flatten().find(|path| path.is_file())
}
