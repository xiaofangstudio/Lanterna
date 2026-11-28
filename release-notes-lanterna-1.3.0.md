# Lanterna 1.3.0 · 编辑生产力补齐

2026-11-28 发布。

## 新增

- **跨页查找替换**：在文字、形状文字、表格单元格与幻灯片备注中查找；支持区分大小写、包含备注。面板提供上一处 / 下一处、替换当前、全部替换与结果页码列表，`Ctrl+F` 打开，`Esc` 关闭。
- **文字强调**：文字元素支持斜体、下划线、删除线，整段生效；画布、编辑框、属性栏与 `.pptx` 导出一致，原生重开保留。
- **图片裁剪与填充**：记录源图自然尺寸，支持「填充框 / 拉伸」与「裁 16:9 / 4:3 / 1:1 / 原图比例」。填充框按中心裁剪，裁剪结果写进 `.pptx` 的 `<a:srcRect>`。
- **表格行列增删**：属性栏显示当前行列数，提供 `+行 / −行 / +列 / −列`；增删只作用于末行 / 末列。

## 验证

- `scripts/e2e-1.3.mjs`：25 PASS / 0 FAIL。
- `scripts/e2e-1.0.mjs`：47 PASS / 0 FAIL。
- `scripts/e2e-1.2.mjs`：23 PASS / 0 FAIL。
- `scripts/mcp-test.mjs`：11 PASS / 0 FAIL。
- `scripts/e2e-features.mjs`：5 PASS / 0 FAIL。
- 安装版 1.3 实测：1.3 烟测 25 PASS、1.0 回归 47 PASS、1.2 回归 23 PASS、MCP 11 PASS、激光笔 5 PASS，全部 0 FAIL；安装目录 exe SHA-256 `C88E6A95A84AB30DF28AD9AF8BFB7C5861ACB1442020EAABD9A6909E3E9AB386`。
- PowerPoint 实测打开 `review-features/lanterna-1.3.pptx`：3 页，页面 960×540 pt，文字斜体 / 下划线 / 删除线与图片 16:9 裁剪均按导出结果显示。
- 前端 `npm run build`：PASS，61 modules，主包 478.62 kB。

## 已知边界

- 查找替换按元素 / 整格定位，不做字符级高亮；替换范围为整段或整格。
- 文字强调是整段元素级，不做 run 级富文本。
- 图片裁剪为中心比例裁剪，暂不提供手动拖拽裁剪框。
- 表格只增删末行 / 末列，暂不支持单元格选择、列宽拖动与合并。

## 安装

- 安装包：`Lanterna_1.3.0_x64-setup.exe`
- 便携包：`Lanterna-1.3.0-portable-win64.zip`
- 标准格式：保存与导出均为 `.pptx`，不自造后缀。

