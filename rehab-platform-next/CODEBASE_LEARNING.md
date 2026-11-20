# 舒展康复训练平台｜代码仓学习笔记

## 1. 项目概览

这是一个上肢康复训练辅助平台。指导者发布计划，训练者选择其中一个动作的一组进行摄像头跟练。浏览器显示动作阶段和暂计次数，Java 在「结束本组」时根据关键点生成正式报告，再由指导者复核。

项目主体使用 Vue 3、TypeScript、MediaPipe、Java 17、Spring Boot、Spring JDBC 和 Flyway。默认数据库为 H2，当前源码还包含可选的 MySQL 配置和 MongoDB 归档。Python 用于生成测试视频和数据库压测等辅助工作。正常跟练从浏览器直接提交到 Java。[前端依赖](web/package.json) · [后端依赖](server/pom.xml) · [启动脚本](start.ps1) · [浏览器测试说明](web/e2e/README.md)

**第一次阅读只跟一个动作的一组。** 从 [CameraTraining.vue 的结束按钮](web/src/CameraTraining.vue#L650) 开始，经过 [ObservationController.create](server/src/main/java/edu/course/rehabnext/ObservationController.java#L44)，读到 [ObservationService.insert](server/src/main/java/edu/course/rehabnext/ObservationService.java#L132)。这条路径解释了用户的点击如何变成一份报告。

本地演示可在项目目录执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -NoBrowser`。默认页面为 [127.0.0.1:8081](http://127.0.0.1:8081/)，Vite 把 `/api` 转到 Java 的 8082 端口。前端开发使用 `npm.cmd run dev`，后端使用 `server/start.ps1`，后端需要 Java 17。[Vite 代理](web/vite.config.ts) · [开发工具入口](dev.ps1)

## 2. 学习关注点

- **功能**：发布计划 → 选定组次 → 摄像头跟练 → 结束本组 → Java 分析和持久化 → 查看报告及复核。
- **问题**：页面从哪启动，提交的数据长什么样，谁决定计划目标和最终次数，失败后如何重试，一份报告关联哪些数据表。
- **范围**：`rehab-platform-next` 当前工作区。外层 Git 分支为 `main`，基准 HEAD 为 `114875fbc6098d4407ddad7dfe81664a5a80055a`。笔记包含当前本地修改和未跟踪源码，不能仅靠该提交重建所有描述的行为。
- **方法**：investigate-codebase 的 TRACE 模式与 working 深度，用实际功能验证调用链。learn-codebase 用于项目导览、阅读顺序和练习。Git Bash 运行 `--version` 即报 MSYS `NtCreateDirectoryObject` / `0xC0000022`，所以用 PowerShell、`rg` 和 `git` 手动生成结构快照，`repo_snapshot.sh` 本次未运行。[追踪技能](https://github.com/Data-System-School/agent-skills/blob/main/investigate-codebase/SKILL.md) · [学习技能](https://github.com/lc1314555/learn-codebase/blob/main/SKILL.md)

## 3. 高价值地图

按下表顺序读。先从页面拿到函数名，再跟着请求走到业务和 SQL。

| 顺序 | 文件与符号 | 要回答的问题 |
| --- | --- | --- |
| 1 | [App.vue](web/src/App.vue#L21) · `startAssigned` | 哪个状态决定显示工作台或摄像头页面？ |
| 2 | [Workspace.vue](web/src/Workspace.vue#L400) · `publishPlan` | 谁发布计划，如何选择动作和组次？ |
| 3 | [CameraTraining.vue](web/src/CameraTraining.vue#L417) · `finishTraining`、`saveReport` | 什么时候停采集，什么时候才算保存成功？ |
| 4 | [plan-camera.ts](web/src/plan-camera.ts#L19) · `observationRequest` | 本组采集如何变成 HTTP 请求？ |
| 5 | [ObservationController.java](server/src/main/java/edu/course/rehabnext/ObservationController.java#L44) · `create` | 哪个地址收请求，成功或重试返回什么？ |
| 6 | [ObservationService.java](server/src/main/java/edu/course/rehabnext/ObservationService.java#L68) · `save`、`insert` | 谁决定采用哪份计划，如何复算、防重和写库？ |
| 7 | [WorkspacePlans.java](server/src/main/java/edu/course/rehabnext/WorkspacePlans.java#L96) · `requireItem` | 为什么只能提交自己的计划明细？ |
| 8 | [MotionAnalysis.java](server/src/main/java/edu/course/rehabnext/MotionAnalysis.java#L17) · `analyze` | 关键点怎样变成正式动作结果？ |
| 9 | [CaptureFrames.java](server/src/main/java/edu/course/rehabnext/CaptureFrames.java#L11) · `insert`、`read` | 原始关键点 JSON 实际存在哪里？ |
| 10 | [WorkspaceReport.vue](web/src/WorkspaceReport.vue#L60) · `loadReport`、`saveEvent` | 已保存结果怎样被读取、复核？ |

## 4. 仓库结构

- `web/src/` 有 Vue 页面、摄像头接入、模型加载和 TypeScript 动作逻辑。计划及身份集中在工作台，跟练页持有本组采集，报告页显示后端结果。
- `server/src/main/java/` 有 Spring HTTP 入口、权限、业务规则和 SQL。数据库定义在 `server/src/main/resources/db/`，默认 H2 和可选 MySQL 使用各自的迁移路径。
- `shared/` 有动作示范目录、肩部规则和测试样例。前端和 Java 的构建使用这些共享数据。素材放在 `mp4/`，前端构建将所需资源准备到 `web/public/`。
- `web/tests/`、`server/src/test/`、`web/e2e/` 分别覆盖前端逻辑、服务接口与数据库、浏览器流程。初读可跳过 `node_modules/`、`dist/` 和 `target/`。[前端构建](web/package.json) · [后端资源配置](server/pom.xml) · [视频素材配置](shared/demonstrations.json)

## 5. 主要入口

| 场景 | 入口 |
| --- | --- |
| 打开网页 | [index.html](web/index.html#L10) 加载 [main.ts](web/src/main.ts#L5) 并挂载 `App`。默认渲染工作台，有指定组次后切换到摄像头组件。 |
| 启动 Java | [RehabNextApplication.main](server/src/main/java/edu/course/rehabnext/RehabNextApplication.java#L13) 启动 Spring Boot。路由分为工作台与训练观察两组。 |
| 登录与发布 | [WorkspaceController](server/src/main/java/edu/course/rehabnext/WorkspaceController.java#L57) 接收登录、账号、基线和计划请求。 |
| 保存与读报告 | [ObservationController](server/src/main/java/edu/course/rehabnext/ObservationController.java#L44) 接收采集、报告查询、证据和复核请求。 |
| 后台归档 | [PoseArchive](server/src/main/java/edu/course/rehabnext/PoseArchive.java#L54) 定时处理归档队列。 |

## 6. 核心流程走读

### 发布计划，再进入指定组次

1. 指导者提交计划表单，`Workspace.publishPlan` 调用 `POST /api/v1/plans`。Java 读取登录身份，`WorkspacePlans.publish` 校验动作参数、指导关系和训练者，在一个事务内插入 `workspace_plan` 与 `workspace_plan_item`。动作明细包含训练侧、组数、每组次数和观察或目标模式。可关联最新登记的基线。[Vue 提交](web/src/Workspace.vue#L400) · [计划接口](server/src/main/java/edu/course/rehabnext/WorkspaceController.java#L113) · [发布事务](server/src/main/java/edu/course/rehabnext/WorkspacePlans.java#L63)
2. 训练者加载计划和已保存组次，从某个动作选择一组。工作台把计划动作、组号、登录令牌等组成 `CameraAssignment`，交给 `App.startAssigned`。页面用计划明细 ID 与组号作为组件的 key，切换组时创建新的跟练组件。[工作台组次选择](web/src/Workspace.vue#L87) · [组件和事件绑定](web/src/App.vue#L58) · [组次工具](web/src/workspace.ts#L27)

### 结束本组到保存报告

下面是**按源码推导出的调用链**。以已发布的肘屈伸计划为例，训练者选择第 1 组，开启摄像头并完成起始校准，采集后点击「结束本组」。

```mermaid
flowchart TD
    A["Vue：结束本组"] --> B["finishTraining：暂停并保存"]
    B --> C["POST /api/v1/observations：组号、关键点、令牌、提交编号"]
    C --> D["Java：核对账号、计划明细和组号"]
    D --> E{"提交编号已有记录？"}
    E -->|相同采集| F["200：返回原报告"]
    E -->|内容冲突| G["409：返回冲突提示"]
    E -->|新提交| H["MotionAnalysis：用计划参数复算"]
    H --> I["SQL 事务：报告、逐次结果、关键点、证据"]
    I --> J["201：返回新报告"]
    I -.-> K["可选：后台归档到 MongoDB"]
```

| 步骤 | 数据如何变化 | 源码 |
| --- | --- | --- |
| 采集 | `runFrames` 间隔至少 100 ms 尝试处理新视频帧。每条 `Frame` 包含相对时间、画面宽高、人数和关键点。正式录制时，`recordFrame` 先保留帧，再把它交给浏览器观察器更新暂计次数和曲线。 | [采样循环](web/src/CameraTraining.vue#L309) · [记录一帧](web/src/CameraTraining.vue#L176) |
| 点击结束 | `finishTraining` 暂停采集，设置 `finished`，再调用 `saveReport`。**结束录制和保存成功是两个状态。** 没有帧时前端直接显示提示。 | [结束与保存](web/src/CameraTraining.vue#L417) |
| 组装请求 | JSON 包含 `frames`、`planItemId`、`setNumber`、动作设置等。请求头带 `Authorization: Bearer …` 和 `Idempotency-Key`。第一个标识是谁提交，第二个标识本组的这一次采集。 | [请求构造](web/src/plan-camera.ts#L19) · [Java Capture 定义](server/src/main/java/edu/course/rehabnext/Observation.java#L23) |
| 验权与取计划 | Spring 把 JSON 读成 `Capture`。`WorkspaceAuth.require` 校验令牌，`WorkspacePlans.requireItem` 用登录训练者 ID 查询计划明细并限制组次。Java 用数据库里的动作、训练侧和目标构造新的 `Capture`，采集帧和机位信息来自请求。 | [控制器](server/src/main/java/edu/course/rehabnext/ObservationController.java#L44) · [计划采集处理](server/src/main/java/edu/course/rehabnext/ObservationService.java#L68) |
| 防重与复算 | Java 根据采集内容计算摘要。相同提交编号、归属与摘要返回已有报告。新提交由 `MotionAnalysis.analyze` 校验帧时间、画面尺寸和关键点，然后逐帧复算可靠帧、完整循环和分项结果。 | [防重与事务边界](server/src/main/java/edu/course/rehabnext/ObservationService.java#L90) · [分析入口](server/src/main/java/edu/course/rehabnext/MotionAnalysis.java#L17) |
| 写库并返回 | `insert` 在 SQL 事务内写报告头、每次动作、计划组的关键点和归档任务，有可用画面时生成骨架缩略图。新报告返回 HTTP 201 与 `Location`，重试命中已有报告返回 200。前端用响应更新正式次数并发出 `saved` 事件。 | [SQL 插入](server/src/main/java/edu/course/rehabnext/ObservationService.java#L132) · [HTTP 返回](server/src/main/java/edu/course/rehabnext/ObservationController.java#L44) · [页面结果](web/src/CameraTraining.vue#L445) |

### 报告进入指导者复核

`WorkspaceReport` 用报告 ID 请求 `GET /api/v1/observations/{id}` 和复核详情。指导者可对实际未达标的指标提交确认或驳回，再填写总体意见。后端对当前指导关系和报告状态做校验。最终提交要求已处理所有未达标项，并保留复核记录。训练者仍可查看获授权的报告及指导意见。[报告页面](web/src/WorkspaceReport.vue#L60) · [复核接口](server/src/main/java/edu/course/rehabnext/ObservationController.java#L99) · [复核业务](server/src/main/java/edu/course/rehabnext/ObservationService.java#L277)

## 7. 后端与数据库

把 `planItemId`、`setNumber`、`observationId` 和 `Idempotency-Key` 分开理解。前两个指计划中的哪个动作、哪一组。报告 ID 指某一次实际保存，提交编号用来识别同一次采集的重试。主动重练会产生新的提交编号，`ReportQueries.latestSets` 按动作和组号取最新报告用于工作台进度。[采集编号生成](web/src/CameraTraining.vue#L352) · [进度查询](server/src/main/java/edu/course/rehabnext/ReportQueries.java#L62)

| 数据 | 位置与关联 |
| --- | --- |
| 训练安排 | `workspace_plan` → `workspace_plan_item`。前者归属训练者，后者定义动作和目标。 |
| 本次结果 | `training_observation` 保存报告 ID、`plan_item_id`、`set_number`、目标快照和统计。逐次结果位于 `observation_repetition`，用报告 ID 关联。 |
| 本组关键点 | 计划组的 JSON 按报告 ID 奇偶写入 `observation_frames_0` 或 `observation_frames_1`。两个表在同一关系库。此时报告头的 `frames_json` 写入空数组。 |
| 证据与归档 | `observation_preview` 保存骨架 PNG。 `observation_archive` 跟踪归档，配置 MongoDB 后异步写入 `pose_chunks`，每段最多 100 帧。未归档或 MongoDB 读取失败时从 SQL 读。 |
| 指导者复核 | 分项写入 `observation_event_review` 或 `observation_posture_review`。总体意见通过 `APPLY_REPORT_REVIEW` 更新状态并追加历史。 |

表定义及写入：[基础迁移](server/src/main/resources/db/migration/V1__create_training_observation.sql) · [工作台迁移](server/src/main/resources/db/migration/V3__workspace.sql) · [计划采集与复核迁移](server/src/main/resources/db/migration/V4__planned_observations.sql) · [分表与复核例程](server/src/main/resources/db/migration/V10__capture_partitions_and_review_routine.sql) · [后台归档](server/src/main/java/edu/course/rehabnext/PoseArchive.java)

| 场景 | 页面与 API 的行为 |
| --- | --- |
| 点击时没有采集帧 | 页面提示未生成记录，不发送保存请求。 |
| 登录过期 | 计划保存返回 401，页面保留当前内存帧，重新登录原训练者账号后重试。 |
| 请求超时或网络中断 | 页面显示可重试。同一提交编号和内容可在服务端已保存的情况下取回原报告。关闭或刷新会丢失未保存的内存帧。 |
| 组号超出计划或帧时间不递增 | 返回 400，页面展示服务端消息。 |
| 用相同提交编号上传不同内容 | 返回 409，已有报告保留。 |

异常处理：[前端保存与重新登录](web/src/CameraTraining.vue#L425) · [Java 保存与重试](server/src/main/java/edu/course/rehabnext/ObservationService.java#L68) · [HTTP 错误响应](server/src/main/java/edu/course/rehabnext/ObservationController.java#L117)

**当前配置与 README 有一处差异。** 默认仍为 H2 文件库，源码已加入 `mysql` Spring profile、MySQL JDBC 驱动和独立 Flyway 迁移。本次的 Java 检查使用 H2 内存库，MySQL 连接与迁移未在本轮实测。MongoDB 通过 `REHAB_MONGO_URI` 可选开启。[默认配置](server/src/main/resources/application.yml) · [MySQL 配置](server/src/main/resources/application-mysql.yml) · [MySQL DDL](server/src/main/resources/db/mysql-migration/V1__mysql_schema.sql) · [README 边界说明](README.md#L112)

## 8. 姿态模型与动作算法

1. 浏览器使用 `getUserMedia` 获取画面，本地加载 **MediaPipe Pose Landmarker Full** 预训练模型 `pose_landmarker_full.task`，权重清单指向 `float16/1`。MediaPipe 给出人体关键点和可见性，Canvas 用它们绘制骨架。[摄像头接入](web/src/camera.ts) · [模型加载](web/src/pose.ts#L8) · [权重清单](web/public/models/manifest.json)
2. 前端用二维投影几何计算肘或肩的角度，平滑后识别「起始校准 → 抬起 → 返回」。回到起始区域满足规则才记一个完整循环。肩部专项对角度、躯干和位移分别判断观测条件，主角度有效时仍可记录单独无法判断的分项。[计数与平滑](web/src/motion.ts#L133) · [肩部规则](web/src/shoulder.ts)
3. Java 对提交的关键点重做这些计算。 `observe` 模式记录动作表现，`target` 模式按个人计划分别比较幅度、节奏和保持。正式报告的测量口径是指定机位下的二维投影。项目使用预训练关键点模型和自编规则，手势花园独立使用 Hand Landmarker。[Java 复算](server/src/main/java/edu/course/rehabnext/MotionAnalysis.java#L17) · [手势模型](web/src/hand.ts)

## 9. 测试与证据

| 状态 | 本次证据 | 覆盖范围 |
| --- | --- | --- |
| SOURCE | 从按钮到 Java 控制器、事务、Flyway 表和报告页逐段核对 | 说明当前工作区源码的调用路径和配置。 |
| RUNTIME | 在 `web/` 执行 `node --test tests/training-flow.test.ts tests/motion.test.ts`，9 项通过 | 覆盖完整返回才计数、遮挡、保持、暂停后校准、跳过已保存组。 |
| RUNTIME | Java 17 下执行 `ObservationHttpTest,WorkspaceHttpTest`，18 项通过 | Spring MockMvc 配合隔离 H2 内存库，覆盖计划发布、访问范围、保存复算、重试防重和复核。 |
| UNKNOWN | 本次未执行真人摄像头、端到端浏览器回归、MySQL 与 MongoDB 联调 | 真实环境下的设备延迟、识别准确性和数据库部署状态仍需独立验证。 |

Java 定位用例：[计划参数以服务端为准](server/src/test/java/edu/course/rehabnext/ObservationHttpTest.java#L177) · [同编号提交与冲突](server/src/test/java/edu/course/rehabnext/ObservationHttpTest.java#L102) · [指导者发布和计划隔离](server/src/test/java/edu/course/rehabnext/WorkspaceHttpTest.java#L142)。需要继续验证正常页面链路时，可按 [e2e 说明](web/e2e/README.md) 运行 Playwright。该套回归使用虚拟摄像头和隔离数据库。

本次 Java 复现命令在 `server/` 下执行，使用工作区已有的 JDK 和 Maven 缓存。显式加载 Mockito agent，以适配本机测试进程环境。

```powershell
$env:JAVA_HOME = (Resolve-Path ../../.tools/jdk-17.0.18-lite).Path
$maven = (Resolve-Path ../../.tools/apache-maven-3.9.9/bin/mvn.cmd).Path
$repo = (Resolve-Path ../../.tools/m2).Path
$agent = (Resolve-Path ../../.tools/m2/org/mockito/mockito-core/5.17.0/mockito-core-5.17.0.jar).Path
Remove-Item Env:REHAB_OBSERVATION_TEST_URL,Env:REHAB_WORKSPACE_TEST_URL,Env:REHAB_MONGO_URI -ErrorAction SilentlyContinue
& $maven -o "-Dmaven.repo.local=$repo" '-Dtest=ObservationHttpTest,WorkspaceHttpTest' "-DargLine=-javaagent:$agent" test
```

## 10. 学习路线

1. **先认识入口。** 打开 `main.ts` 和 `App.vue`，找到控制工作台与摄像头切换的 `assignment`。
2. **从前端追到后端。** 在 `finishTraining` 和 `saveReport` 找到 URL、请求体和响应后触发的事件。
3. **跟进数据关联。** 在 `ObservationService.insert` 写下生成报告 ID 后依次写了哪些表，找出各表使用的关联字段。
4. **用测试验证理解。** 阅读 `plannedCaptureUsesServerTargetAndLimitsReportAccess`，对照观察模式与目标模式、请求参数和报告输出。
5. **再分别深挖。** 想理解动作识别，读 `motion.ts` 与 `MotionAnalysis.java`。想理解数据库，读 `CaptureFrames`、`ReportQueries`、`PoseArchive`。

## 11. 练习任务

1. 在浏览器开发者工具的 Network 里找到保存请求，分别圈出 `planItemId`、`setNumber` 和响应里的报告 `id`。也可以只读接口测试来完成练习。
2. 在自己的练习副本里修改「本组已保存」的显示文案，比较改动前后 HTTP 请求和 SQL 均保持原样。借此辨认页面文案和业务边界。
3. 阅读幂等测试，再预测两种结果。同一个 `Idempotency-Key` 原样重试会返回什么？保持编号不变但修改关键点会返回什么？
4. 在 `MotionAnalysis` 找到一次循环成立的条件。预测用户抬起后还没回到起始位置就点击结束时，完整次数会怎样变化，再用前端规则测试的输入核对。

## 12. 未解问题

- 当前本机实际启动的是 H2 还是 MySQL，以及 MongoDB 是否已配置，由运行时参数决定。本次只验证源码配置与隔离 H2 测试。
- 单模型对真人遮挡、机位变化和不同动作幅度的误差，需要真人采集与人工参考测量。规则测试或虚拟摄像头测试分别验证对应软件行为。
- Git Bash 在当前环境的限制仍存在，学习技能配套脚本的执行结果未知。

## 13. 下一步阅读目标

1. [指导者发布事务](server/src/main/java/edu/course/rehabnext/WorkspacePlans.java#L63)。确认计划头和动作明细各有哪些字段。
2. [动作状态机](server/src/main/java/edu/course/rehabnext/MotionAnalysis.java#L140)。比较起始校准、遮挡、回到基线和目标检查。
3. [报告查询](server/src/main/java/edu/course/rehabnext/ReportQueries.java#L62) 与 [归档服务](server/src/main/java/edu/course/rehabnext/PoseArchive.java#L54)。比较训练进度、正式报告和原始采集证据的读取方式。
