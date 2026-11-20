# 肩部专项观察与评价实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 使两类肩部训练显示分项观测、校准与有依据的姿态反馈，可靠保存和复核。

**Architecture:** 独立 shoulder 模块提取特征与聚合证据；原 motion 状态机提供校准/循环边界；Java镜像复算；可选姿态目标随计划下发，前后端共享夹具，新增迁移保存快照。

**Tech Stack:** Vue/TypeScript、MediaPipe、Java17/Spring Boot、Flyway/H2、Node24、Playwright。

**Spec:** docs/superpowers/specs/2026-11-25-shoulder-quality-design.md

## Global Constraints

- 原工作区实施，不自动修改 Git 元数据或推送；既有文件及历史迁移保留。
- 姿态容差必须由指导者配置；工程采集门槛不标成临床标准。
- 未观察到的数据不能算通过；机位估计不冒充真实三维测量。

## Review Focus

- 腕遮挡不应抹掉肩角，髋遮挡不应抹掉肘角。
- 长遮挡与暂停后的新校准不得沿用旧姿态基线。
- 已知偏差与其他指标未知并存时，偏差证据仍保留。
- 计划目标不可由训练者上传覆盖；幂等重试包含机位设置。
- 旧数据可读，新姿态事件必须支持人工复核。

### Task 1：独立特征与校准

Files: shoulder.ts、motion.ts、shoulder-rules.json、tests/shoulder.test.ts、共享夹具。

- [x] 写独立特征/遮挡/左右/机位/校准/小幅循环测试并观察 RED。
- [x] 实现分项观测、工程机位检查、噪声阈值及校准反馈。
- [x] 前端完整测试通过。

### Task 2：计划、Java复算与持久化

Files: ShoulderAnalysis.java、MotionAnalysis.java、Observation.java/Service.java、WorkspacePlans.java、V7迁移、HTTP测试。

- [x] 写姿态配置、持久化、未知/偏差、越权及复核测试，观察 RED。
- [x] 实现规则镜像、目标下发、快照和姿态事件复核。
- [x] Java与共享夹具、HTTP全套通过。

### Task 3：页面与验收工具

Files: ShoulderFeedback.vue、CameraTraining.vue、Workspace.vue/Report.vue、assessment.ts、离线重放脚本及验收说明。

- [x] 接入逐点提示、分项数值、机位确认、校准和逐次结论；新配置不预填临床值。
- [x] 导出当前组关键点包、本地重放与人工标注对照。
- [x] 运行构建、后端、浏览器与回归；完成独立代码复核并修正实际缺陷。
- [x] 更新记录，明确受控验收与待补真人验收的边界。

## 验证记录（2026-11-25）

前端 37 项、Java 24 项、浏览器 9 项通过，生产构建通过。独立复核发现循环首尾遮挡遗漏，通过前后端失败用例重现后修复，并排除疑似机位错误帧。应用健康接口确认 `camera-rules-3`。

交付说明：`rehab-platform-next/docs/2026-11-25-shoulder-quality.md`。

## 真人验收（待补，不属于已通过的自动化结果）

- [ ] 采集独立真人场次并取得专业标注或同定义参考测量。
- [ ] 统计真人计数误差、偏差误报/漏报及无法判断比例。
- [ ] 根据验收结果调整并再次验证；目前不声明真人准确率或临床有效性。
