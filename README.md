# 智能康复训练辅助平台

《融合视觉姿态感知与动作质量评估的智能康复训练辅助平台设计与实现》

当前代码位于 `rehab-platform-next/`，支持指导者发布训练计划、训练者摄像头跟练、MediaPipe 骨架识别与角度反馈、逐组报告和人工复核。动作范围为肩前屈、肩外展、肘屈伸。

支持三段视频引导：立位辅助外展、牵引辅助前屈和肘关节力量训练，报告保存可用参考轨迹的比较依据。2026-11-29 调整为「登录 → 今日计划 → 示范与摄像头同屏跟练 → 保存 → 下一组或报告」，移除试练主入口，视频和采集统一暂停。参见 [同屏跟练更新记录](rehab-platform-next/docs/2026-11-29-follow-along.md)。

跟练中新增大字即时提示、当前偏差部位着色、保持进度和可关闭的语音提醒，使用指导者配置的个人要求。详见 [即时反馈更新记录](rehab-platform-next/docs/2026-11-29-live-coach.md)。

2026-11-25 新增肩部专项观察：辅助外展采用正面、牵引前屈采用训练侧侧面，显示逐关节诊断、起始校准、肘屈曲、躯干偏移和髋部位移。姿态容差由指导者配置，报告保存分项依据并支持复核及验收数据导出。真人准确性尚待验收，详见 [肩部专项使用与开发记录](rehab-platform-next/docs/2026-11-25-shoulder-quality.md)。

## 文档入口

- [VS Code 启动与调试指南](rehab-platform-next/docs/2026-12-01-vscode.md)
- [MySQL 启动、迁移与 Workbench 连接](rehab-platform-next/docs/2026-12-04-mysql.md)
- [数据库关系、MongoDB 启动与分表压测](rehab-platform-next/docs/2026-12-01-database.md)
- [安装、启动与演示账号](rehab-platform-next/README.md)
- [功能、目录结构、数据库关系和开发记录](rehab-platform-next/docs/2026-11-20-workspace-training.md)
- [姿态识别优化依据](rehab-platform-next/docs/2026-11-20-pose-optimization-sources.md)
- [整体重建设计](docs/superpowers/specs/2026-11-20-rehab-platform-next-design.md)

## 用 VS Code 启动

1. 在 VS Code 选择「文件 → 从文件打开工作区」，打开 [rehab-platform-next.code-workspace](rehab-platform-next.code-workspace)。
2. 按 **Ctrl+Shift+B** 运行「开发：启动 MySQL 版」。三个终端任务依次启动 MySQL（3307）、Java 后端（8082）和 Vue 前端（8081）。
3. 在 Chrome 或 Edge 打开 <http://127.0.0.1:8081/>。首次使用摄像头时选择允许。

本机运行工具已放在项目上级的 `.tools/` 中。换电脑时，按 [VS Code 启动与调试指南](rehab-platform-next/docs/2026-12-01-vscode.md) 准备 Node.js 24、JDK 17、Maven 和 MySQL 8.4。

也可以在三个 PowerShell 终端分别运行 MySQL、Java 和 Vue。[逐个输入启动命令](rehab-platform-next/docs/2026-12-01-vscode.md#在终端逐个启动)

点击顶部「训练工作台」，使用以下演示账号，密码均为 `Demo123!`：

| 账号 | 角色 |
| --- | --- |
| `teacher` | 指导者，负责 `trainee` |
| `trainee` | 训练者 |
| `admin` | 管理员 |
| `teacher2`、`trainee2` | 第二组指导关系，用于数据隔离验证 |

## 技术与范围

当前实现使用 Vue 3、TypeScript、MediaPipe、Canvas、Java 17、Spring Boot、Spring JDBC、Flyway 和 MySQL 8.4。MongoDB 可用于归档骨架关键点。数据及缓存保存在本机。

系统按组保存训练报告。训练者也可以在「手势花园」使用摄像头完成手指开合互动并保存记录。训练反馈用于动作观察和个人目标比较。

旧版可在 Git 历史及 `backup/before-next-20261120` 分支查看。
