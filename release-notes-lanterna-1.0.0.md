# Lanterna 1.0.0 发布说明

> 小方工作室 · Papyra 办公套件之四 · 2026-11-28

Lanterna 是 Papyra 的演示文稿工作台：在 1280×720 画布上做文字、形状、图片与表格，套主题、排动画、全屏放映，最后存成标准 `.pptx`。没有账号、没有云端、没有 AI 代写。

## 1.0 能做什么

- **画布编辑**：文字、矩形 / 圆角矩形 / 椭圆 / 三角 / 箭头 / 线条、图片、表格；拖动、八向缩放、8px 吸附参考线。
- **页面管理**：缩略图增删、复制、拖拽排序；双击进入页面。
- **主题与版式**：赤陶 / 午夜 / 松林 / 岩蓝 / 日出 / 黑白 6 套主题一键换肤；标题页、内容页、两栏、图片页、空白 5 种内置版式。
- **切换与动画**：淡入 / 推入 / 擦除 / 揭开；对象淡入 / 飞入 / 缩放，可设延迟与时长，放映逐条触发。
- **备注与放映**：每页备注；`F5` 从头、`Shift+F5` 当前页、方向键 / 空格翻页、`B` 黑屏、`W` 白屏、`Esc` 退出。
- **独立讲者窗口**：当前页预览、下一页预览、本页备注、计时与页码；放映时自动打开，关闭后可从 HUD「讲者窗口」重新唤起。
- **标准 `.pptx` 读写**：PresentationML 页面可在 PowerPoint / WPS 打开；Lanterna 的主题、版式、备注、切换与动画写入 `ppt/lanterna.xml`，重开无损恢复。
- **第三方 `.pptx` 导入**：按页提取文本重建，并明确提示版式、图片、表格、动画与母版的降级。
- **导出**：PDF（可含备注版）、逐页 PNG（1.5×）、自包含 HTML 放映包（方向键 / N 备注 / F 全屏）。
- **MCP**：`lanterna_info`、`lanterna_read_text`、`lanterna_validate_package`、`lanterna_deck_json` 四个只读工具，原生与普通 pptx 用 `native` 字段区分。

## 已知边界

- 没有母版编辑；「版式」是套用内置版式并替换当前页元素，不是母版联动。
- 文字是单一样式，没有 run 级富文本、旋转、多选、组合、形状布尔。
- 对象动画按元素插入顺序触发，没有顺序拖拽面板。
- 激光笔、4:3 开关、讲义打印、二维码投屏不在 1.0。
- 普通第三方 pptx 只做文本级导入；HTML / PDF / PNG 是静态页导出，对象动画不写入 HTML。

## 验收

- `scripts/e2e-1.0.mjs`：release 与安装版各 47 PASS / 0 FAIL，控制台 0 错误。
- 讲者窗口关闭后重开：4 PASS / 0 FAIL，页码与备注恢复。
- 性能烟测：`scripts/perf-1.0.mjs` 11 PASS / 0 FAIL；30 页拖动 p95 6.2ms、最大 24.4ms、长任务 0；100 页打开并渲染缩略图 164ms；自动保存不弹阻塞遮罩。
- 100 页深度烟测：`scripts/perf-100-deep.mjs` 6 PASS / 0 FAIL；拖动与缩略图滚动 p95 6.2ms、主题切换 65ms、保存 309ms；导出 `.pptx` 280,805 B，PowerPoint 热启动打开 212ms。
- `scripts/mcp-test.mjs`：release 与安装版各 11 PASS / 0 FAIL。
- 安装版最终导出的 `M15-export.pptx` 由 Microsoft PowerPoint 打开成功，4 页，表格与形状正常渲染。
- 静默安装 / 卸载退出码 0，Version 1.0.0；构建、便携包与 SHA-256 见 `BUILD.md` 与 `release-lanterna-1.0.0.sha256`。

## 文件

- `Lanterna.exe`：Windows x64 发布件。
- `Lanterna_1.0.0_x64-setup.exe`：NSIS 安装包。
- `Lanterna-1.0.0-portable-win64.zip`：便携包（exe + LICENSE）。

未签名。Windows SmartScreen 首次运行可能提示，属正常现象。
