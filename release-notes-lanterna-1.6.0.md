# Lanterna 1.6.0 · 演讲者备注 · 讲者 HUD 排练计时 · 多选右键菜单

发布日期：2026-11-29 ｜ 小方工作室 ｜ 套件：Papyra 办公套件之四

## 本次新能力

### 一、演讲者备注（标准 pptx notesSlides）
- 每页备注在 Inspector / 底部备注面板可编辑，自动持久化到当前 deck 的 `notes` 字段。
- 导出写出标准 pptx 备注部件：`ppt/notesSlides/notesSlideN.xml`、`notesMaster`、对应 rels 与每页 slide 的 notesSlide 关系；备注文本进入 notesSlide 的 body 占位符，未写成旁挂文件或自定义部件。
- 原生 PowerPoint COM 回读：`Presentation.Slides.Item(i).NotesPage` 内文本与编辑态一致。
- 标准 pptx 导入时经 slide 关系链回读 notesSlide 文本，回填 `slide.notes`。

### 二、放映演讲者 HUD（真流程，非静态遮罩）
- 现有 presenter.html / PresenterView.tsx 双入口讲者视图：当前页缩略 / 页码、下一页缩略、总计时、本页分计时、逐页明细、演讲者备注全文（可滚动）、暂停 / 继续、上一页 / 下一页、结束放映。
- HUD 操作经 Rust `presenter_action` 命令反向驱动主投屏窗口，主投屏与 HUD 同步。
- 排练计时：开始放映即计时；暂停停止累加，继续接着累加；切页记录本页耗时；结束给出总时长与逐页明细。内部一律用毫秒，取整只在显示层；总计时等于逐页计时之和，不再使用独立起点，暂停期间不计入任何一页。E2E 直接断言总计 ≈ 逐页之和（±300ms）、暂停冻结与逐页条数。

### 三、多选右键菜单（补齐 1.5 遗留）
- 选中 ≥2 对象时右键出上下文菜单，含六向对齐（左 / 水平居中 / 右 / 顶 / 垂直居中 / 底）与横向 / 纵向分布。
- 单对象时对齐退化为相对页面；分布两项在选中 <3 时禁用。
- 菜单跟随选区光标定位、点外部或 Esc 关闭，不与框选冲突；对齐 / 分布结果写回真实坐标并可撤销回退。

## MCP / 桥接说明

- 四个只读工具保持不变；`lanterna_deck_json` 普通包兜底按页映射备注，原生包返回每页 `notes` 字段，MCP 可读出备注。
- 前端桥接 `window.__lanterna` 新增 `toggleNotes()`；讲者视图暴露 `window.__pv`，主窗口暴露 `window.__presenter` 与结束后 `window.__presenterSummary`。

## 验收摘要

- 前端 `npm run build` PASS：62 modules，主包 500.15 kB（gzip 163.17 kB），presenter CSS 40.04 kB，presenter JS 159.16 kB。
- `scripts/e2e-1.6.mjs`：41 PASS / 0 FAIL（备注编辑 → 导出 pptx → 解压 notesSlide XML 断言文本 → PowerPoint COM 回读；HUD 开始 3s → 切页 2s → 暂停 1s → 继续 1s → 结束，断言总计 = 逐页之和 ±300ms、暂停冻结、逐页条数与页数一致；右键菜单对齐数值断言 + 撤销回退 + 两对象分布禁用 + 点外部关闭）。
- 回归：`e2e-1.5.mjs` 28、`mcp-test.mjs` 13，0 FAIL；其余历史回归 `e2e-1.0.mjs` 47、`e2e-1.2.mjs` 23、`e2e-1.3.mjs` 25、`e2e-1.4.mjs` 29、`e2e-features.mjs` 5。

## 发布件

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Lanterna.exe` | 3,698,176 B | `5D7EB6CFF745505C0F433906DC509ED85B83873A03ABB31984742170A262E58D` |
| `Lanterna_1.6.0_x64-setup.exe` | 1,469,715 B | `3FB28CD4673EF7242467DEDF02FBAAFAB419E84DC9777352B1C0F72D672EF3FC` |
| `Lanterna-1.6.0-portable-win64.zip` | 1,748,864 B | `C5D0F2CCDD07E31199F2FD2AF997E28D58398CEDB5F4818C23B3DF6A1F9037D4` |

- 安装版静默安装退出码 0，FileVersion / ProductVersion `1.6.0`；安装版 exe SHA-256 `F5FBBA6C42E3A8185DB32D1B5219963A7570834D00029271F517733C515D405F`（NSIS 写 bundle 信息后与发布件不同，属正常）；便携包解压 exe 哈希与发布件一致。

## 兼容与边界

- 文件后缀沿用原生 `.pptx`，未自造格式。
- 分布按对象边距（间隙）相等计算；选中不足 3 个时禁用，不静默失败。
- 历史版本记录见 README 与 BUILD.md。
