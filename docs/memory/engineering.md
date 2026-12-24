# ENG 工程与交付

[共享索引](../../MEMORY.md) · [开发与部署](../local-development.md) · [DSH 环境](../dsh-local-app.md) · [插件开发](../../dsh-plugins/README.md)

## ENG-01 发布快照

**[进展][已提交]** 2026-12-17 · 代码发布对话及本地 Git 核对 · 父仓库 `codex/current-code-20261217`（`1a76a83b`），子模块 `LiteraryAgent`（`9ef1215d10`）

当批记录为插件构建通过、Python 229 项和插件 779 项通过。发布版阶段待办使用项目样式，保留带许可的 Badge 与图标，发布样式当时未做桌面视觉复验。

**[进展][已验证]** 2026-12-24 · 父仓库 `codex/current-code-20261224` · LitIsLand 隔离副本

本批源码含 Teams、Chat、Story Data、Dashboard 更新和共享记忆。锁定依赖离线安装成功，`npm run check` 构建及 905 项测试通过。实际项目另跑工作板、规划交接与请求定向测试 25 项通过。

发布版待办沿用项目样式，打包清单含 Badge 和图标许可证。本机原演示样式保存在工作区，发布版未复跑桌面视觉验收或新的模型实验。[PLAN-02](planning.md#plan-02-跨章规划验收) 的真实桌面规划仍未通过，[DATA-02](story-data.md#data-02-认知更新验收) 的两章认知更新结论仍限于当时副本。

## ENG-02 工程基准与兼容

**[实验][已验证]** 2026-12-13 · [自研代码审计](../code-audit-20261213.md) · 本机合成数据，服务函数中位数

首批审计范围内自研源码净减 5,400 行（6.2%），其中 AbstractModel 减 42.3%。后续插件开发工具与回归另有新增，未达到整体减半。1,200 条故事概览从 989.1 降到 17.2 毫秒，时间线从 509.4 降到 45.8 毫秒。不能据此推算桌面帧率或生产负载。

旧确定性抽取链的 11 个模块已按当批授权退役，仓外直接导入可能失效。保留 [LIB-01](library.md#lib-01-数据流水线) 的三个抽象库命令。对插件做小改动时，在 `dsh-plugins/` 可用 `npm run check -- lg-review` 检查指定包及关联客户端，按需替换包名。

## ENG-03 产品与旧架构

**[决策][沿用]** 2026-11-07 · [迁移决定](../conversation-context.md) · [主循环审计](../../experiments/codex-dsh-loop-audit/README.md)

DSH / Cordis 负责宿主、原生会话、模型和工具循环。文学功能优先落在 `dsh-plugins/lg-*`，不把旧 CLI、Extension 或 Mac App 的验收直接套到新入口。固定的 `LiteraryAgent` 子模块保留作迁移对照，修改前遵守其目录规则。实际模型效果与工程验证分别记录，旧实验额度不结转。
