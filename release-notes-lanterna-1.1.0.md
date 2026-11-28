# Lanterna 1.1.0 发布说明

> 小方工作室 · Papyra 办公套件之四 · 2026-11-28

1.1.0 只做两件讲课时最常用的补齐：激光笔与动画顺序，不改动 1.0 的画布、主题、导出与讲者窗口。

## 新增

- **激光笔**：放映中按 `L` 或点 HUD「激光笔」，红点跟随指针；开启时单击不翻页，`Esc` 先关激光再退出。
- **动画顺序**：属性栏可把「出现动画」排到最前 / 最后，显示 `N / M` 位次；放映按 `animation.order` 触发，同序仍按图层顺序。

## 兼容

- 未设置 `order` 的旧文件按原插入顺序播放，行为与 1.0 一致。
- `.pptx` 的结构、`ppt/lanterna.xml` 字段与 1.0 兼容；新增字段缺失时取默认值。

## 验收

- `npm run build` PASS（59 modules）。
- `scripts/e2e-features.mjs` 5 PASS / 0 FAIL；`scripts/e2e-1.0.mjs` 回归 47 PASS / 0 FAIL，控制台 0 错误。
- 截图：`review-features/lanterna-laser.png`。

## 文件

- `Lanterna.exe`：Windows x64 发布件
- `Lanterna_1.1.0_x64-setup.exe`：NSIS 安装包
- `Lanterna-1.1.0-portable-win64.zip`：便携包（exe + LICENSE）

未签名。Windows SmartScreen 首次运行可能提示。
