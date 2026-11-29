# Lanterna 1.5.0 · 对象对齐与分布

发布日期：2026-11-29 ｜ 小方工作室 ｜ 套件：Papyra 办公套件之四

## 本次新能力

### 多选与选择模型
- 选择模型由单对象 `selectedId` 升级为多选集合 `selectedIds`，可同时驱动 Inspector、功能区、键盘方向键微调、删除与复制。
- Ctrl / Cmd / Shift 点选累加与取消；点击空白清除；画布框选（marquee）批量圈选，按住修饰键可与现有选区合并。
- 多选拖动时整组按同一位移平移；活动对象保留缩放手柄，其余选中对象显示虚线选区框。

### 对齐（六向 × 双基准）
- 左对齐 / 水平居中 / 右对齐 / 顶端对齐 / 垂直居中 / 底端对齐。
- 基准可在「页面」与「选区（包围盒）」之间切换：页面基准相对整页边距居中/贴边；选区基准相对当前选中集合的包围盒对齐。
- 单选时自动退化为相对页面对齐，行为与旧版一致。
- 坐标真实写回 `element.x / y`，每次对齐记录为一条可撤销历史，撤销后坐标完全回退。

### 等间距分布
- 横向等间距、纵向等间距：首末对象固定在选区两端，相邻对象边距相等，同一次操作内规则一致。
- 选中对象少于 3 个时分布按钮禁用，不再静默失败。

### 界面与导出
- 功能区「对齐」分组：基准切换、六向对齐、双向分布；按钮具备禁用（选择不足）与活动基准状态，配套 tooltip 与 aria-label。
- Inspector 多选时显示「已选 N 个对象」与选区包围盒（X / Y / 宽 / 高），不崩溃。
- 导出 `.pptx` 的对象位置与编辑态一致；经原生 PowerPoint COM 重读 Left / Top / Width / Height 校验通过。
- 文件后缀沿用原生 `.pptx`，未自造格式。

## MCP / 桥接说明

- 对齐与分布属于交互态内存操作，作用于当前选中集合、不落盘；MCP 工具面向已保存文件，故保持四个只读工具（`lanterna_info / lanterna_read_text / lanterna_validate_package / lanterna_deck_json`），不新增写入型工具。
- 前端桥接 `window.__lanterna` 暴露 `selectedIds`、`selectedId`、`selectionBbox`、`align`、`distribute`、`setAlignBaseline`；E2E 与 MCP 复用同一份计算函数（`src/lib/align.ts`）。

## 验收摘要

- 前端 `npm run build` PASS：62 modules，主包 496.59 kB。
- `scripts/e2e-1.5.mjs`：28 PASS / 0 FAIL（多选、六向对齐双基准、双向分布、撤销回退、pptx xfrm 断言、COM 重读断言）。
- 回归：`e2e-1.0.mjs`、`e2e-1.2.mjs`、`e2e-1.3.mjs`、`e2e-1.4.mjs`、`e2e-features.mjs`、`mcp-test.mjs` 全部 0 FAIL。

## 兼容与边界

- 功能区为高密度入口，不逐像素复刻 Office；右键上下文菜单仍未提供，多选操作经功能区、Inspector 与键盘完成。
- 分布按对象边距（间隙）相等计算；对象尺寸差异过大导致负间隙时，以首末固定、顺序排布为准。
- 历史版本记录见 README 与 BUILD.md。
