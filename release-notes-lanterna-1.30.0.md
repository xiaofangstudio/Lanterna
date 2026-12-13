# Lanterna 1.30.0

## 这一版

### 智能图形（SmartArt）不再整块消失

以前遇到 SmartArt 直接跳过，老师课件里“教学目标 / 重点难点 / 活动流程”这类整块图形打开就是空白。1.30.0 在 `pptx.ts` 新增 `parseSmartArt`：

- 从 `p:graphicFrame` 的 `dgm:relIds` 取 `r:dm`，读 `ppt/diagrams/dataN.xml`；
- 按原顺序提取所有节点文字（去重），按框体大小估算字号，在原来的图形框里按居中文本回退渲染；
- 展示时给一条警告“智能图形按文字回退：版式与配色未能还原，文字已按原内容保留”，导出的 pptx 仍是原件部件，不破坏。

实测：PowerPoint 生成的四节点 SmartArt（教学目标 / 重点难点 / 课堂活动 / 课后作业）导入后，元素表里是 1 个 text 元素、四行文字齐全，截图 `lan-smartart.png`。

### 文本框内边距按原稿 bodyPr 还原

之前所有文本框固定按 4px 内边距排版。现在解析 `a:bodyPr` 的 `lIns / tIns / rIns / bIns`（EMU → px，缺省 9.6 / 4.8 / 9.6 / 4.8），富文本与纯文本两条渲染路径都按真实内边距落笔，右对齐与底对齐也扣掉对应边距。

回归：`p1.pptx` 第 2 页与 PowerPoint 导出的 960×720 基准逐像素比对，RMS 从 79.9 降到 61.7，断行位置与末行位置一致；标题块仍比 PowerPoint 低约 8px（字体 ascent 取整与 bodyPr 行距处理差异，尚未消除）。

## 产物

- `Lanterna_1.30.0_x64-setup.exe`（1.43 MiB）
- 源码：`src/lib/pptx.ts`（parseSmartArt、insets 解析）、`src/lib/model.ts`（SlideElement.insets）、`src/lib/render.ts`（两条文本路径按 insets 排版）
