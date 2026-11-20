# 跟练即时提示实施计划

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 训练者无需解读角度，即可看见并听见可观察的具体偏差。
**Architecture:** live-feedback.ts 独立决策与防抖；speech.ts 管理浏览器语音边界及取消；Vue 面板展示并与实际采集帧、骨架和生命周期连接。Java 报告逻辑保持不变。
**Tech Stack:** Vue/TypeScript、Canvas、浏览器 SpeechSynthesis、Node24、Playwright、既有 Java API。
**Spec:** docs/superpowers/specs/2026-11-29-live-coach-design.md

## Global Constraints
- 原工作区保存并保留已有改动，不改 Git 元数据，不提交或推送。
- 不新增临床阈值、模型或依赖，不把无法判断算作通过。
- 用户已批准大字、着色与语音方案，直接实施。

## Review Focus
- 暂停/后台/离开时取消旧语音和旧偏差，不能由旧回调重启。
- 旧校准快照不能在新校准前用于躯干提示。
- 一个指标遮挡时保留其他可靠偏差，当前错误机位抑制质量评价。
- 幅度不足不在抬起途中判定，完成反馈不着色当前骨架。
- 观察模式和未配置姿态不能输出姿态达标。

### Task 1：规则与语音
- [x] 先写 live-feedback 与 speech 测试，验证 RED。
- [x] 实现分项提示、0.5 秒防抖、逐次结论和本地语音取消/去重，测试 GREEN。

### Task 2：页面与骨架
- [x] 新增 LiveFeedbackPanel，接入 CameraTraining 实际帧及暂停/隐藏/卸载生命周期。
- [x] drawPose 增加当前提示部位着色，详细指标与报告继续兼容。
- [x] 浏览器验证控制关键点下的真实页面和语音调用，保留真实模型回归。

### Task 3：验收与说明
- [x] 全部前端测试、生产构建、完整浏览器回归、截图检查。
- [x] 独立代码复核并修正实际缺陷，保存使用和限制说明。

## 执行记录
- 用户批准先前讨论的具体方案；原工作区已有两轮未提交改动，继续保留。
- 纯反馈/语音测试先 RED，再实现；新增实际保持进度、左右训练侧、缺失与已有偏差共存测试。前端全套 51 项和生产构建通过。
- 独立复核发现小幅回落后仍保持时漏掉倒计时；实际观察器用例复现 RED 后修复，复核确认解决。暴露当前/最长保持时长不改变计数或最终评价规则。
- 浏览器补充失败用例：短屏幕画面被固定按钮遮挡；语音 API 同步失败后原生开关仍显示开启。增加画面定位和渲染后关闭语音的处理，复验通过。失败预期是自动关闭，测试使用 click 而非要求保持选中状态的 check。
- 最终前端 51 项通过，生产构建通过；完整浏览器 13 项通过（`.runtime/live-coach-final.log`），检查桌面/窄屏截图。健康接口返回 ok、camera-rules-3。改动保存在本地，未提交/推送。
