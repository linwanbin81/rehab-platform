# 视频引导与动作参考实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 三个素材接入先学习后跟练，并保存可解释的专项规则与参考反馈。

**Architecture:** 保留旧动作，新动作独立代码；共享 JSON 保存示范元数据和参考轨迹；浏览器实时规则，Java 权威复算并保存快照；构建准备本地视频，页面独立管理学习状态。

**Tech Stack:** Vue 3、TypeScript、MediaPipe、Java 17、Spring Boot、Flyway/H2、Playwright。

**Spec:** docs/superpowers/specs/2026-11-20-video-guided-training-design.md

## Global Constraints

- 不删除旧数据、不改写已执行迁移、不自动推送；素材与生成缓存分离。
- 保留原三动作；新动作 camera-rules-2；示范非临床阈值。
- 不通过轨迹对齐替代原始节奏，不填造标准曲线。

## Review Focus

- 加载失败或切动作不能沿用已学习状态。
- 前屈正面与用户侧面机位不可直接比较。
- 缺髋的支撑肘动作和肩动作分别处理。
- 旧记录不受新模板与规则版本修改影响。
- 参考不足不输出伪分数，前后端规则一致。

### Task 1: 专项动作与素材准备

Files: motion.ts、MotionAnalysis.java、共享示范 JSON、prepare-assets.mjs、新增脚本及前后端测试。

- [x] 新增失败测试：supported_elbow 肩肘腕可见且髋缺失时有角度并计数；肩动作缺髋拒绝；新代码可发布计划。
- [x] 观察 RED，增加专项代码、必要关节配置及视频元数据；旧动作保持兼容。
- [x] 构建准备三素材；提取实际参考角度，保留不可比/不足原因；验证摘要与来源。
- [x] 前后端规则测试 GREEN。

### Task 2: 学习与跟练页面

Files: 新增 DemonstrationPanel.vue、demonstration.ts、reference.ts；修改 CameraTraining.vue、styles.css、Workspace.vue、plan-camera.ts；浏览器回归。

- [x] 新增学习切换/加载失败测试，RED 后实现播放器、学习确认、机位与器械说明及分阶段指引。
- [x] 计数期间展示参考与个人目标的不同意义；新动作开始前必须学习确认，旧动作可继续试练。
- [x] 新增真实视频浏览器用例：播放、错误恢复、切动作、开始摄像头与保存。

### Task 3: 参考比较与报告证据

Files: reference.ts、Java DemonstrationAnalysis.java、Observation.java/Service.java、V5迁移、报告页面、测试、文档。

- [x] 新增 DTW 测试：同形不同长度、不同轨迹、缺失观测、前屈不可比，RED 后实现有界比较；节奏独立。
- [x] Java 从服务器模板计算，保存示范摘要/版本及每次差异/不可比原因；HTTP 保存读回一致、旧报告可读。
- [x] 跑 npm test/build、Maven package、浏览器全套；重建启动 8081，更新验收和使用文档。


## 验收与复核结果

- 前端 `npm.cmd test`：23 项通过；`npm.cmd run build` 类型检查和生产构建通过。
- Maven package：20 项测试通过（DemonstrationHttpTest 4、ObservationHttpTest 11、WorkspaceHttpTest 5）。
- 浏览器 `node --test e2e/camera.test.mjs`：8 项通过，包含实际三素材播放、学习门槛、失败恢复和摄像头保存。
- PowerShell 5.1 `tests/launcher-sources.ps1`：可选目录缺失、新源和缺构建产物三个断言通过。
- 独立代码复核发现两个 P2，均已 RED→GREEN 修复：视频故障后暂停恢复、缺 mp4 目录导致常规启动终止。
- 应用在 8081 运行；健康接口返回 camera-rules-2；三个视频 HEAD 请求均返回 200。
- 实施决定：参考仅对可用的辅助外展片段开放；前屈因机位、肘因可靠性不足保留不可比原因。生成视频与原始观测放在忽略目录。当前工作未提交或推送。


## 用户反馈修正：登录后的任务与评价

- 根因：演示训练者原来只有 V3 的 elbow_flexion/observe 旧计划。新视频只匹配新专项动作，且 observe 没有个人目标。
- 新增 V6 为 trainee 追加三个视频动作的演示任务，保留旧计划历史；HTTP 回归先因原计划仍在首位失败，再修正通过。
- 计划标明视频关联及评价模式；指导者可复制成新的个人目标计划草稿，不凭空填入患者参数。
- 新增统一任务评价函数，区分仅观察、待完整动作、信息不足、符合目标及具体偏差；摄像头与报告共同使用。
- 验证：26 前端、21 Java、9 浏览器回归及生产构建通过；实际生产演示库中已确认新任务出现。
