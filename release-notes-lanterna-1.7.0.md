# Lanterna 1.7.0 · 幻灯片切换效果（淡出 / 推进 / 擦除）

发布日期：2026-12-04 ｜ 小方工作室 ｜ 套件：Papyra 办公套件之四

## 本次新能力

### 一、三类幻灯片切换 + 无切换
- 每页可单独设置：淡出（fade）、推进（push，方向 上 / 下 / 左 / 右）、擦除（wipe，方向 上 / 下 / 左 / 右）、无（none）。
- 功能区「切换」页与右侧 Inspector 都能看到当前页设置并切换方向；「应用到全部」把当前页的切换效果与方向刷到所有页。
- 推进 / 擦除方向选择器仅在对应效果下出现；淡出 / 无切换不保留方向。

### 二、标准 pptx `p:transition` 落盘与回读
- 导出在 `ppt/slides/slideN.xml` 写入标准过渡节点：`<p:transition spd="med"><p:fade/></p:transition>`、`<p:push dir="u|d|l|r"/>`、`<p:wipe dir="u|d|l|r"/>`，不写自定义部件、不自造后缀。
- 普通 pptx 导入时解析 `p:transition` 恢复每页 kind 与方向；原生包随 `ppt/lanterna.xml` 无损回填。
- PowerPoint COM 回读逐页对齐：`Slides.Item(i).SlideShowTransition.EntryEffect` 与设置一致（fade=3849；push up/down/left/right=3855/3852/3853/3854；wipe up/down/left/right=2818/2820/2817/2819；none=0）。

### 三、放映按设置真实播放过渡
- 淡出 = 透明度淡入；推进 = 按方向位移滑入；擦除 = 按方向裁切展开。默认中速，切页时画布重放对应动画。
- E2E 不只看 DOM 类名：切页后短时间内读取画布 computed transform / clip-path / opacity，断言位移与裁切真实发生。

## MCP / 桥接说明

- 四个只读工具保持不变；`lanterna_deck_json` 每页返回 `transition` 字段：`{ kind, direction }`，普通包与原生包口径一致。
- 前端桥接 `window.__lanterna` 新增 `setTransitionDir(dir)` 与 `applyTransitionAll(kind, dir)`。

## 验收摘要

- 前端 `npm run build` PASS：62 modules，主包 502.29 kB（gzip 163.81 kB），presenter JS 159.16 kB（gzip 52.31 kB）。
- `cargo test`：0 failed。
- `scripts/e2e-1.7.mjs`：18 PASS / 0 FAIL（三页 fade / push·up / wipe·left → 导出解压断言 `p:transition` 节点属性 → 导入回读一致 → COM EntryEffect 逐页断言 → 应用到全部生效 → 放映观测位移与 clip-path 真实变化 → 控制台 0 错误）。
- 回归：`e2e-1.0.mjs` 47、`e2e-1.2.mjs` 23、`e2e-1.3.mjs` 25、`e2e-1.4.mjs` 29、`e2e-1.5.mjs` 28、`e2e-1.6.mjs` 41、`e2e-features.mjs` 5、`mcp-test.mjs` 15，全部 0 FAIL。

## 发布件

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Lanterna.exe` | 3,705,344 B | `7745EFA71256B80BA0408C7D034494047FAA2215E2EB0E4EDA39A901394E1379` |
| `Lanterna_1.7.0_x64-setup.exe` | 1,473,029 B | `9D41FF2A718111A9EB8101EFE7F48D94B15F790C8CA5056C436D60BA258A143B` |
| `Lanterna-1.7.0-portable-win64.zip` | 1,709,557 B | `D7032324251B4C18FA7D0E52E0471FB4E29E8E885A6D0E428C6F0D9BC48434DB` |

- 安装版静默安装退出码 0，FileVersion / ProductVersion `1.7.0`，ProductName `Lanterna`，Company `fangstudio`；安装版 exe SHA-256 `70CAC7DDC4CD21A0C1F824F016BFA3024C10C4F003C292FF81332AC570A41809`（NSIS 写 bundle 信息后与发布件不同，属正常）；便携包解压 exe 哈希与发布件一致。

## 兼容与边界

- 文件后缀沿用原生 `.pptx`，未自造格式。
- 方向仅对推进 / 擦除有意义；淡出与无切换导出时不写方向属性。
- 历史版本记录见 README 与 BUILD.md。
