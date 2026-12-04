# Lanterna 构建与验收

> Papyra 办公套件之四 · 演示文稿 · 版本 `1.7.0` · 2026-12-04

## 一 环境

| 项 | 版本 / 路径 |
| --- | --- |
| Windows | 10/11 x64，WebView2 Runtime |
| Node.js | 22.x（本机 22.23.2） |
| Rust | stable-x86_64-pc-windows-msvc |
| Tauri | 2.x，NSIS 打包 |
| 工程根 | `D:\20533\deskbox\fangwork\Papyra\Lanterna` |

```powershell
Set-Location 'D:\20533\deskbox\fangwork\Papyra\Lanterna'
npm install
```

## 二 常用命令

```powershell
# 开发：Vite 1430 + Tauri 窗口
npm run tauri dev

# 只跑前端
npm run dev            # http://localhost:1430

# 类型检查 / Web 构建
npx tsc --noEmit
npm run build

# Rust 检查
Set-Location src-tauri; cargo check; Set-Location ..

# 发布：release exe + NSIS
npx tauri build

# 应用图标（改了 assets/icon.svg 后）
npx tauri icon assets/icon.png

# 端到端（需要已启动窗口 + CDP）
node scripts/e2e-1.4.mjs
node scripts/e2e-1.0.mjs

# MCP stdio
node scripts/mcp-test.mjs

# 单页 CDP 截图
$env:LANTERNA_CDP='9473'; node scripts/capture.mjs
```

`scripts/e2e-1.0.mjs` 默认连 `http://127.0.0.1:9473`，找 `localhost:1430` 主页面。
对安装版 / release 跑时：

```powershell
$env:LANTERNA_RELEASE='1'
$env:LANTERNA_CDP='http://127.0.0.1:9474'
node scripts/e2e-1.0.mjs
```

## 三 开发与 CDP 截图

```powershell
$env:WEBVIEW2_USER_DATA_FOLDER='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.0\webview-dev'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9473'
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npm run tauri dev > review-1.0\tauri-dev.log 2>&1'
```

- 主页面 `http://localhost:1430/`；讲者页 `presenter.html`。
- 不要复用 Penna 的 9471；两个 Tauri 应用会抢同一个 CDP 端口。
- `capture.mjs` 会优先选 `localhost:1430` 且排除 `presenter`，避免误截讲者窗口。

```powershell
$env:LANTERNA_CDP='9473'
$env:LANTERNA_WIDTH='1360'; $env:LANTERNA_HEIGHT='860'
$env:LANTERNA_ACTION='{}'      # 可选：先执行测试桥动作
$env:LANTERNA_WAIT='700'
node scripts/capture.mjs review-1.0/001-welcome.png
```

## 四 1.0 发布构建

停止 dev，避免 `debug\lanterna.exe` 锁文件：

```powershell
taskkill /PID <dev-cmd-pid> /T /F
npx tauri build
```

1.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,677,696 B | `D0F4657FB5EB74AE3AEE9F92F373FF16C289C7653B8FF38FB93E9E8FDDCC7E19` |
| `Lanterna_1.0.0_x64-setup.exe` | 1,454,637 B | `9CB5118EBBDD32726B5804D925DD2260111A6C9A822D2A7CB83113DE9CD40055` |
| `Lanterna-1.0.0-portable-win64.zip` | 1,732,238 B | `E5C8AFE540C789691624E05DD4A4780B2D96799EE6B1A3D829B285D053232A3A` |

- 全新 release 编译 3m 16s；本轮讲者窗口修复后的增量 release 约 1m。
- NSIS 安装包 1.39 MiB。
- 构建日志：`review-1.0/build-release.log`。

1.2.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,680,768 B | `131B374B7742BB7E2359A0B2FACE0F37DAE3F1AC86C9495B68585A944084E93A` |
| `Lanterna_1.2.0_x64-setup.exe` | 1,457,389 B | `DD8F9FCF8885D69C2D052DB64B620F0859B2B6668347A8CBD4710596BBFABC39` |
| `Lanterna-1.2.0-portable-win64.zip` | 1,736,780 B | `71FE2CCDD982F864CEFA05FBD25872A6D9C144BCF66AB5C1B45D78FCCC68F2F6` |

- 第二次构建改动只涉及前端（A4 讲义 CSS），Rust 增量约 2m 14s；最终安装包 1.39 MiB。
- 1.2 端到端：安装版 `e2e-1.2.mjs` 23 PASS / 0 FAIL、`e2e-1.0.mjs` 47 PASS / 0 FAIL、`mcp-test.mjs` 11 PASS / 0 FAIL、`e2e-features.mjs` 5 PASS / 0 FAIL。

1.3.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,684,864 B | `4B70F685AC2A918CD6BA64EF32A8BCF44C01FB1CF3EF2B74DB5E7D2E39278FC0` |
| `Lanterna_1.3.0_x64-setup.exe` | 1,460,731 B | `FF0DD5E3D50B5E48076859A31B9000BE42B50ECE8819FC92BA986F804036C678` |
| `Lanterna-1.3.0-portable-win64.zip` | 1,740,040 B | `CA7AAAB7EB753A3A382EFE8A3715D56102E728D8F71A8AF7FDC9D3EB3898A0F3` |

- 前端 `npm run build`：61 modules，主包 478.62 kB。
- Rust 增量 release 约 1m 22s；NSIS 安装包 1.39 MiB。
- 1.3 端到端：`e2e-1.3.mjs` 25 PASS / 0 FAIL、`e2e-1.0.mjs` 47 PASS / 0 FAIL、`e2e-1.2.mjs` 23 PASS / 0 FAIL、`mcp-test.mjs` 11 PASS / 0 FAIL、`e2e-features.mjs` 5 PASS / 0 FAIL。

1.4.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,687,936 B | `B2ECFD6D7E35D80155A4D0E839DD65B53C6D8260736DA03786ED4C5F868A845B` |
| `Lanterna_1.4.0_x64-setup.exe` | 1,464,525 B | `90582AD3AD352F71EEC03B55B05E788E3A81ED4028F8ABAF209346C066FD9999` |
| `Lanterna-1.4.0-portable-win64.zip` | 1,741,761 B | `5EAB53DDA2F3F63C27865150A8B13BBCD0BAFBC4916BE221C868AB9F5C10C9A7` |

- 前端 `npm run build`：61 modules，主包 489.96 kB，presenter CSS 38.00 kB。
- 构建日志 `review-features/build-release-1.4.log`；Rust release 1m 23s，NSIS 安装包 1.40 MiB。
- 1.4 端到端：`e2e-1.4.mjs` 29 PASS / 0 FAIL、`e2e-1.0.mjs` 47 PASS / 0 FAIL、`e2e-1.2.mjs` 23 PASS / 0 FAIL、`e2e-1.3.mjs` 25 PASS / 0 FAIL、`mcp-test.mjs` 11 PASS / 0 FAIL、`e2e-features.mjs` 5 PASS / 0 FAIL。

1.5.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,689,984 B | `BFD86E004AA1EA2689433ABC7D670F711E286DC917C8E1B6C432D8E049FC2CA7` |
| `Lanterna_1.5.0_x64-setup.exe` | 1,466,422 B | `72DA51E6103BFE89C26D07927FC8B30F7B62E63A51CD7126B82E23A87DED6764` |
| `Lanterna-1.5.0-portable-win64.zip` | 1,744,161 B | `F96B59607CE0C8116C283A2B0DBB05C7219ECF789640335BE0EC9F284A260829` |

- 前端 `npm run build`：62 modules，主包 496.59 kB，presenter CSS 38.32 kB。
- 构建日志 `review-1.5/build-release-1.5.log`；Rust release 3m 41s（CARGO_BUILD_JOBS=2），NSIS 安装包 1.40 MiB。
- 1.5 端到端：`e2e-1.5.mjs` 28 PASS / 0 FAIL；回归 `e2e-1.0.mjs` 47 PASS / 0 FAIL、`e2e-1.2.mjs` 23 PASS / 0 FAIL、`e2e-1.3.mjs` 25 PASS / 0 FAIL、`e2e-1.4.mjs` 29 PASS / 0 FAIL、`e2e-features.mjs` 5 PASS / 0 FAIL、`mcp-test.mjs` 11 PASS / 0 FAIL。

1.6.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,698,176 B | `5D7EB6CFF745505C0F433906DC509ED85B83873A03ABB31984742170A262E58D` |
| `Lanterna_1.6.0_x64-setup.exe` | 1,469,715 B | `3FB28CD4673EF7242467DEDF02FBAAFAB419E84DC9777352B1C0F72D672EF3FC` |
| `Lanterna-1.6.0-portable-win64.zip` | 1,748,864 B | `C5D0F2CCDD07E31199F2FD2AF997E28D58398CEDB5F4818C23B3DF6A1F9037D4` |

- 前端 `npm run build`：62 modules，主包 500.15 kB（gzip 163.17 kB），presenter CSS 40.04 kB，presenter JS 159.16 kB。
- 构建日志 `review-1.6/build-release-1.6.log`；Rust release 1m 46s（CARGO_BUILD_JOBS=2），NSIS 安装包 1.40 MiB。
- 1.6 端到端：`e2e-1.6.mjs` 41 PASS / 0 FAIL；回归 `e2e-1.5.mjs` 28、`mcp-test.mjs` 13，0 FAIL；历史回归 `e2e-1.0.mjs` 47、`e2e-1.2.mjs` 23、`e2e-1.3.mjs` 25、`e2e-1.4.mjs` 29、`e2e-features.mjs` 5。
- 计时口径：内部毫秒，取整只在显示层；总计时 = 逐页计时之和，无独立起点，暂停不计入任何一页。

1.7.0 实际结果：

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `src-tauri/target/release/lanterna.exe` → `Lanterna.exe` | 3,705,344 B | `7745EFA71256B80BA0408C7D034494047FAA2215E2EB0E4EDA39A901394E1379` |
| `Lanterna_1.7.0_x64-setup.exe` | 1,473,029 B | `9D41FF2A718111A9EB8101EFE7F48D94B15F790C8CA5056C436D60BA258A143B` |
| `Lanterna-1.7.0-portable-win64.zip` | 1,709,557 B | `D7032324251B4C18FA7D0E52E0471FB4E29E8E885A6D0E428C6F0D9BC48434DB` |

- 前端 `npm run build`：62 modules，主包 502.29 kB（gzip 163.81 kB），presenter JS 159.16 kB（gzip 52.31 kB）。
- 构建日志 `review-1.7/build-release-1.7.log`；Rust release 1m 39s（CARGO_BUILD_JOBS=2），NSIS 安装包 1.40 MiB。
- 1.7 端到端：`e2e-1.7.mjs` 18 PASS / 0 FAIL；回归 `e2e-1.0.mjs` 47、`e2e-1.2.mjs` 23、`e2e-1.3.mjs` 25、`e2e-1.4.mjs` 29、`e2e-1.5.mjs` 28、`e2e-1.6.mjs` 41、`e2e-features.mjs` 5、`mcp-test.mjs` 15，0 FAIL；`cargo test` 0 failed。
- 切换效果：fade / push / wipe / none，push/wipe 带方向；落盘标准 `p:transition`，COM `EntryEffect` 逐页对齐，MCP 每页 `transition: { kind, direction }`。

## 五 安装烟测

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.0\install-smoke'
.\Lanterna_1.0.0_x64-setup.exe /S "/D=$install"
```

1.0 实际结果：

- 退出码 0。
- 安装内容 `lanterna.exe` 3,677,696 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- FileVersion / ProductVersion `1.0.0`，ProductName `Lanterna`，Company `fangstudio`。
- 安装版 exe SHA-256 `55B7CD88F8F3CE62007FF1A313BCDC53176972B5C458B3C4CA26AEF9249B332E`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 安装版 E2E 47 PASS / 0 FAIL；安装版 MCP 11 PASS / 0 FAIL。
- 卸载 `uninstall.exe /S` 退出码 0；安装目录删除；HKCU Uninstall 残留 0。
- 记录：`review-1.0/install-smoke.txt`、`installed-e2e-1.0.txt`、`installed-mcp.txt`。

1.2.0 安装复验：

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.0\install-smoke'
.\Lanterna_1.2.0_x64-setup.exe /S "/D=$install"
```

- 退出码 0；覆盖升级，安装目录仍为 `review-1.0\install-smoke`。
- `lanterna.exe` 3,680,768 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- FileVersion / ProductVersion `1.2.0`，ProductName `Lanterna`。
- 安装版 exe SHA-256 `BA5FF8CF6B1D733B801ADB22951A494D9D0AB237AA25EE306D15C4585F869F48`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 安装版烟测：1.2 23 PASS、1.0 回归 47 PASS、MCP 11 PASS、激光笔 5 PASS，全部 0 FAIL。

1.3.0 安装复验：

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.0\install-smoke-1.3'
.\Lanterna_1.3.0_x64-setup.exe /S "/D=$install"
```

- 退出码 0；全新目录安装。
- `lanterna.exe` 3,684,864 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- 安装版 exe SHA-256 `C88E6A95A84AB30DF28AD9AF8BFB7C5861ACB1442020EAABD9A6909E3E9AB386`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 安装版 1.3 烟测 25 PASS、1.0 回归 47 PASS、1.2 回归 23 PASS、MCP 11 PASS、激光笔 5 PASS，全部 0 FAIL。

1.4.0 安装复验：

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.0\install-smoke-1.4'
.\Lanterna_1.4.0_x64-setup.exe /S "/D=$install"
```

- 退出码 0；全新目录安装。
- `lanterna.exe` 3,687,936 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- FileVersion / ProductVersion `1.4.0`，ProductName `Lanterna`，Company `fangstudio`。
- 安装版 exe SHA-256 `A64396398E2E0E5FA75BE16334B0F6AF5A31AAA894E51CB1FD49F16995248DAE`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 安装版 1.4 功能区烟测 29 PASS、1.0 回归 47 PASS、1.2 回归 23 PASS、1.3 回归 25 PASS、MCP 11 PASS、激光笔 5 PASS，全部 0 FAIL；欢迎页版本 `v1.4.0`。

1.5.0 安装复验：

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.5\install-smoke'
.\Lanterna_1.5.0_x64-setup.exe /S /D=$install
```

- 退出码 0；全新目录安装。
- `lanterna.exe` 3,689,984 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- FileVersion / ProductVersion `1.5.0`，ProductName `Lanterna`，Company `fangstudio`。
- 安装版 exe SHA-256 `5D447D13E0270681D02BF3D04FD9E8B8857C99341F820EEC20227B1261502B94`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 安装版 MCP 11 PASS / 0 FAIL；便携包解压后 `Lanterna.exe` SHA-256 与发布件一致。

1.6.0 安装复验：

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.6\install-smoke'
.\Lanterna_1.6.0_x64-setup.exe /S /D=$install
```

- 退出码 0；全新目录安装。
- `lanterna.exe` 3,698,176 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- FileVersion / ProductVersion `1.6.0`，ProductName `Lanterna`，Company `fangstudio`。
- 安装版 exe SHA-256 `F5FBBA6C42E3A8185DB32D1B5219963A7570834D00029271F517733C515D405F`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 便携包解压后 `Lanterna.exe` SHA-256 `5D7EB6CFF745505C0F433906DC509ED85B83873A03ABB31984742170A262E58D`，与发布件一致。

1.7.0 安装复验：

```powershell
$install='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.7\install-smoke'
.\Lanterna_1.7.0_x64-setup.exe /S /D=$install
```

- 退出码 0；全新目录安装。
- `lanterna.exe` 3,705,344 B、`uninstall.exe` 79,454 B、`LICENSE` 1,090 B。
- FileVersion / ProductVersion `1.7.0`，ProductName `Lanterna`，Company `fangstudio`。
- 安装版 exe SHA-256 `70CAC7DDC4CD21A0C1F824F016BFA3024C10C4F003C292FF81332AC570A41809`（NSIS 写 bundle 信息后与发布件不同，属正常）。
- 便携包解压后 `Lanterna.exe` SHA-256 `7745EFA71256B80BA0408C7D034494047FAA2215E2EB0E4EDA39A901394E1379`，与发布件一致。

## 六 便携包

```powershell
$stage='review-1.0\portable-lanterna'
New-Item -ItemType Directory -Force $stage | Out-Null
Copy-Item Lanterna.exe,LICENSE $stage
Compress-Archive -Path "$stage\*" -DestinationPath Lanterna-1.0.0-portable-win64.zip -CompressionLevel Optimal
```

解压后 `Lanterna.exe` 与发布件 SHA-256 一致。

## 七 MCP

```powershell
node scripts/mcp-test.mjs

# 对安装版
$env:LANTERNA_EXE='D:\20533\deskbox\fangwork\Papyra\Lanterna\review-1.0\install-smoke\lanterna.exe'
node scripts/mcp-test.mjs
```

- stdio：`lanterna.exe --mcp`
- 工具：`lanterna_info / lanterna_read_text / lanterna_validate_package / lanterna_deck_json`
- 全部只读；`native` 由 `ppt/lanterna.xml` 是否存在决定，普通 pptx 不冒充原生。
- 1.0 实测 11 PASS / 0 FAIL；普通 pptx 导入后 native=false。
- 1.5 说明：对齐 / 分布属于**交互态内存操作**，作用于当前选中集合，不落盘；MCP 工具面向已保存文件，故不新增写入型工具，仍保持四个只读工具。前端桥接 `window.__lanterna` 暴露 `selectedIds`、`selectedId`、`selectionBbox`（选区包围盒）与 `align / distribute / setAlignBaseline`，E2E 与 MCP 复用同一份计算函数（`src/lib/align.ts`）。
- 1.6 说明：备注随每页 `notes` 持久化并写入标准 notesSlides；`lanterna_deck_json` 普通包按页映射 `notes`，原生包返回每页备注，MCP 只读读取。1.6 实测 `mcp-test.mjs` 13 PASS / 0 FAIL。

## 八 PowerPoint 兼容性

```powershell
$ppt=New-Object -ComObject PowerPoint.Application
$ppt.Visible=1
$pres=$ppt.Presentations.Open('review-1.0\M15-export.pptx',$true,$false,$false)
"slides=$($pres.Slides.Count)"
for($i=1;$i -le 3;$i++){ $pres.Slides.Item($i).Export("review-1.0\ppt-check\幻灯片$i.PNG","PNG",1280,720) }
$pres.Close(); $ppt.Quit()
```

- 1.0 实测：4 页，表格表头/正文、圆角形状、主题背景均正常。
- 预览：`review-1.0/ppt-check/幻灯片1.PNG` ~ `幻灯片3.PNG`。
- 记录：`review-1.0/powerpoint-check.txt`。

## 九 验收清单

| 项 | 结果 |
| --- | --- |
| `npm run build` | PASS，59 modules |
| `cargo check` | PASS |
| E2E dev | 47 PASS / 0 FAIL |
| E2E 安装版 | 47 PASS / 0 FAIL |
| MCP dev | 11 PASS / 0 FAIL |
| MCP 安装版 | 11 PASS / 0 FAIL |
| 讲者窗口关闭后重开 | 4 PASS / 0 FAIL，页码与备注恢复 |
| 性能烟测（30 页） | 11 PASS / 0 FAIL，拖动 p95 6.2ms、最大 24.4ms、长任务 0；100 页打开并渲染缩略图 164ms |
| PowerPoint | 4 页，打开与导出正常 |
| 控制台错误 | 0 |

### 性能验收

```powershell
$env:LANTERNA_CDP='http://127.0.0.1:9477'
$env:LANTERNA_PERF_PAGES='30'
node scripts/perf-1.0.mjs
node scripts/perf-100-deep.mjs
```

- 结果：`perf-1.0` 11 PASS / 0 FAIL，记录 `review-1.0/perf-1.0.txt`；`perf-100-deep` 6 PASS / 0 FAIL，记录 `review-1.0/perf-100.txt`。
- 30 页 deck 连续拖动：p95 帧间隔 6.2ms、最大 24.4ms、长任务 0。
- 100 页 deck 打开并完成缩略图渲染：164ms（红线 1s）。
- 100 页深度：拖动 p95 6.2ms、100 张缩略图滚动 p95 6.2ms、全量主题切换 65ms、保存 309ms。
- 100 页导出 `.pptx` 280,805 B；PowerPoint 热启动打开 212ms、可见窗口 780ms，首次切页 1.3s 后稳定在 13–36ms，记录 `review-1.0/ppt-100-check.txt`。
- 缩略图 `480×270`，只重绘内容变化的页。
- 停止编辑 4 秒后自动保存，9 秒观察窗口内没有 `.busy-overlay`，没有保存 toast，`dirty=false`。

截图文件：

- `012-many-slides.png` 15 页缩略图侧栏（1360×860）
- 其余历史验收截图已按约定在上一轮汇报后清理

## 十 已知构建 / 运行注意

- Rust 命令不能写回 `#[tauri::command] pub fn`：Tauri 宏会生成同名重导出，`E0255`。当前命令全部是私有 `fn`。
- Rust 端 `WebviewWindowBuilder` 建第二个 WebView 在 dev 下会得到 `about:blank`；讲者窗口必须由前端 `new WebviewWindow` 创建，路径用相对地址。
- 讲者窗口不要复用固定标签：用户关掉后 `getByLabel` 可能仍返回失效句柄，`show()` 会静默成功但窗口不出现。当前用 `presenter-1`、`presenter-2` 递增标签，能力文件 `windows` 必须含 `main`、`presenter` 与 `presenter-*`。
- 讲者窗口关闭走 Rust `close_presenter(label)`，不要在前端对子窗口调 `window.close()`；前端关闭可能把整个进程带走，Rust 按标签关闭只关子窗口。
- `presenter_state` 必须带目标 `label` 做 `emit_to`；动态窗口收不到固定 `"presenter"` 的事件。
- `ppt/lanterna.xml` 的 Content-Type 是 `application/vnd.fangstudio.lanterna+json`；PowerPoint 忽略未知部件，Lanterna 靠它无损恢复。
- pptx 形状填充透明度必须写 `0`；写 `100` 会让形状在 PowerPoint 中全透明。
- 表格正文填充用 `panel` 令牌；未注册令牌会落成 `000000`，PowerPoint 里变黑。
- 普通 pptx 只按文本重建；导入时必须弹出降级清单，不能宣称格式还原。

*小方工作室 · Lanterna 1.6 · Papyra 办公套件 ｜ 2026-11-29*


