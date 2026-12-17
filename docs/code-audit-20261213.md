# 自研代码审计与接手路径 · 2026-12-13

基线为父仓库 `f4081f29` 加本轮开始时的磁盘改动，包含尚未跟踪的 lg-chat。子仓库固定在 `9ef1215d10`。未变更 DSH、第三方插件、子仓库、桌面配置或作品数据。

## 从一次用户操作追踪实现

| 要改什么 | 先打开 | 需要保持的行为 |
|---|---|---|
| 作品打开、书架与归档 | [Books 服务](../dsh-plugins/lg-books/index.js) → [书架](../dsh-plugins/lg-books/src/bookshelf.js) → [读事务](../dsh-plugins/lg-books/src/read.js) | 归档作品可读，移出后禁止读取。每次操作重验登记和作品身份 |
| 资料卡、时间线与导出 | [读模型](../dsh-plugins/lg-books/src/story-data/read-model.js) → [筛选](../dsh-plugins/lg-books/src/story-data/store.js) → [时间查询](../dsh-plugins/lg-books/src/story-data/queries.js) | 单页上限 200，聚合上限 5,000 条、500 个事件。保留原文依据、章节截点、确认状态与历史 |
| 登记、审查、展示 | [Storydata](../dsh-plugins/lg-storydata/README.md)、[Teams](../dsh-plugins/lg-agent-teams/index.js)、[Dashboard](../dsh-plugins/lg-dashboard/src/client.jsx) | 区分协议维护、独立复核和作者视图。数据版本由 Books 提供 |
| 会话协作或草稿 | [Chat](../dsh-plugins/lg-chat/README.md)、[团队任务与账本](../dsh-plugins/lg-agent-teams/src/store.js)、[阅读审阅](../dsh-plugins/lg-reading-review/README.md) | 待办不代表作者批准。计量、实验额度与正式采用各有独立条件 |
| 数据入库、分析和抽象 | [CLI 清单](../pyproject.toml) → fetcher → hardmodel → softmodel → infermodel → [bridge_cli](../Jormungandr/abstractmodel/bridge_cli.py) | 站点差异放在适配器。抽取、物化、审核分别执行，保留来源和复核记录 |

其余包按功能查[插件目录](../dsh-plugins/README.md)。初次接手可先读一个调用链和对应测试。避免从历史交接记录推断当前插件安装情况。

## 规模与兼容

| 父仓库自研工作范围 | 改前行数 | 改后行数 | 净变化 |
|---|---:|---:|---:|
| Python 流水线、共享库和根目录脚本 | 61,197 | 55,762 | −5,435 |
| LG 包、插件共享源码和构建脚本 | 25,699 | 25,734 | +35 |
| 合计 | 86,896 | 81,496 | −5,400（6.2%） |
| 其中 AbstractModel | 12,111 | 6,983 | −5,128（42.3%） |

按 Git 跟踪及未忽略的工作树文件统计物理行，含空行和注释。目录为 `Jormungandr`、`fetcher`、`shared`、`scripts`、`dsh-plugins/lg-*`、`dsh-plugins/shared`、`dsh-plugins/scripts`。统计 Python、JS/TS、JSX/TSX、CSS、Shell 等源码，排除测试目录、夹具、配置、文档、第三方包目录和被忽略的构建产物。LG 包内已有的嵌入式组件和定价源码计入两边。测试另增 155 行。这个口径未覆盖独立 LiteraryAgent 仓库。距离减半仍差 38,048 行。

经作者批准退役 `Jormungandr/abstractmodel/` 下旧的确定性抽取链，共 5,077 行。文件为 `book_aggregator.py`、`extractor.py`、`generalizer.py`、`global_patterns.py`、`graph.py`、`pipeline.py`、`preflight.py`、`quality.py`、`template_registry.py`、`validator.py`、`writer.py`。仓外脚本直接导入这些模块会失效。对照旧实现可查看父仓库基线或本机备份。当前三个 abstractmodel 命令、包级导出、scheduling 兼容入口和旧库名映射保留。两条抽取链的算法和输出不同，不能直接替换旧脚本中的 import。

## 历史依据

GitHub 全状态分页查询 [LiteraryGiant](https://github.com/ZhiHaOuang/LiteraryGiant/pulls?q=is%3Apr) 和 [LiteraryAgent](https://github.com/ZhiHaOuang/LiteraryAgent/pulls?q=is%3Apr) 各 0 个 PR。父仓库本地全部引用有 45 个提交、0 个合并提交。子仓库分叉前历史中的上游 PR 不归入 LG。没有可用于排名的创建、审查、合并时间。

| 提交 | 对今天的影响 |
|---|---|
| 父 `6b23abb9`、`bb8138ce`、`344c2f56` | 多站点与分阶段处理形成。标题去尾和全文替换、原始 href 和解析后路径有语义差异，保留站点选择，合并清洗和去重 |
| 父 `3dfb4152`、`52f75f7c` | 抽象层与本地入库经历两轮演进。当前入口只到 Bridge。旧分库编号、采样指纹私有实现已经由统一内容 ID 和流式草图取代，保留真实旧数据回退路径 |
| 子 `65d613c020`、`44ac590f18`、`dadd663a3e`、`5fcb8d7869` | 固定 Core、共享后端及移除直连扩展是既有决定。CLI、TUI、独立服务端仍有兼容职责，不改子模块引用 |
| 父 `f932349a`、`b921b0d2` | 固定 DSH、第三方快照与自研插件分开引入。Host 独立加载，Client 可构建期共享。保留可选 connection 注入和宿主同一份 peer 依赖 |
| 父 `896534f9`、`bcbc9d14`、`cd948f6d`、`05a18809`、`abe7d2a6`、`f4081f29` | 阅读、资料登记和审读经历迁移。旧独立阅读与 Ai4Scholar 已退役，批注、正文版本和作者确认仍在使用。保留兼容读、第三方来源与原始示例 |

## 卡顿复测

Node 24.22.1 和 LitIsLand Python 3.12，全部使用合成数据。下表为本机耗时中位数，单位毫秒。Node 先预热，账本计 7 次，其余计 5 次。Python 独立计 5 次。这里测的是服务函数，桌面绘制、磁盘负载和网络延迟会改变用户实际体验。

| 路径 | 改前 | 改后 | 原因与约束 |
|---|---:|---:|---|
| 411 条故事概览 | 144.9 | 6.1 | 整表读取 6→1，普通概览跳过导出专属字段 |
| 1,200 条故事概览 | 989.1 | 17.2 | 整表读取 12→1。同一事务只算一次数据版本 |
| 1,200 条时间线 | 509.4 | 45.8 | 整表读取 6→1，保留时间图校验、警告与摘要 |
| 1,200 条取第二页 | 85.9 | 17.2 | 复用中文数字排序器和已解析的记录 |
| 10 本 / 50 本逐本读取 | 22.7 / 447.0 | 6.7 / 35.5 | 50 本身份查询 2,550→100。仍遍历目录核对容量，未缓存权限 |
| 5,000 条 Teams 账本 | 19.3 | 6.77 | 按预约时记录的角色列分组。尝试解析 JSON 再分组耗时 34.72，未采用 |
| 1,000 个情绪窗口片段 | 113.7 | 33.5 | 每片段 JSON 序列化 9→1，保留同分排序和锚点 |

故事基准基于 `createStoryFixture`，补人物至目标总量并驳回一条记录。比较同一库的单页、时间线、概览与四种快照筛选摘要。只看有效卡片时，时间线仍需检查被排除记录，允许第二次不同范围的读取。书架用 `createBook` 与真实 Books 服务。情绪、世界观两个窗口的输出摘要均一致。

并行测试最慢的三项是 120 组计量写入、故意持锁导致提交失败和装入 102 个历史版本。单独串行约 84、2,118、47 毫秒。保留锁等待与回滚检查。此结果只说明测试场景，不能归因于某个 PR。

## 验证与后续约束

按[开发说明](local-development.md)准备环境。从仓库根执行 `python -m unittest discover -s tests`。在 `dsh-plugins` 执行 `npm run build` 和 `npm run test:all`。新增客户端使用声明发现，现有侧栏顺序有独立回归。共享 HTTP 只处理相同的响应协议，有独立 404、流式内容或审批含义的路径继续单独处理。

变更前对照 20 个 CLI 的帮助输出、14 个适配器的离线样本，变更后核对 17 个包级导出。自动化结果无法证明所有桌面交互、真实模型质量、GPU 全流程或仓外脚本兼容。下一轮应先为 `fetcher/local_archive.py` 的提交、恢复和失败处理建立独立场景，再拆分长函数。避免为缩减行数合并写入前复核、来源验证和授权步骤。
