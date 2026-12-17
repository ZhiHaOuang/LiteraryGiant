# LG 文学 Agent 预设（preset-v1）

## 更新当前档案 Main

在作品的 LG 主会话明确要求「分析这一章的指定情节，更新人物和情节 Main，独立审查后提交」。主会话固定章节来源，用同一个 source_id 依次派发两个 analysis 任务。

| 环节 | 工具和可用数据 |
|---|---|
| 提议 | 委派时填 `outline_action: propose`、空 inputs。成员读任务上下文，用 `lg_outline_prior` 比较每个目标档案，提交文字、关联和逐字短引文。宿主附上实际读取的旧版本、文档 ID 和原文摘要。 |
| 审查 | 新任务使用 `outline_action: review`，inputs 只含提议任务 ID。另一个成员读取原文与固定的 before/after，用 `lg_outline_review` 提交决定和具体理由。 |
| 提交 | 主会话将已批准的审查任务 ID 交给 `lg_team_outline_commit`。Outline 复查版本和证据后，在同一事务内更新涉及的 Main 模块。驳回或无变化即结束。 |

每次申请的证据及旧摘要须落在本次选定的章节与版本内。若旧档案引用其他章节，可以把这些章节一起纳入阅读范围。量化测试用原生主循环、两个独立的分析子会话和合成书。运行 `node --test lg-agent-teams/tests/outline*.test.mjs` 可复验批准、驳回、权限范围、引用和版本冲突。两个插件需同时启用。


使用 DSH 原生 AgentLoop、subagents.startActivation 和自动成员回报。主 Agent 与作者讨论，并按需委派分析、规划、创作；简单讨论不创建成员。无自制模型循环，不改 Runtime，不依赖 Dashboard。

## 四个原生预设

| 预设 | 职责 | 执行方式 |
|---|---|---|
| `lg` / LG 主 Agent | 与作者讨论；可以直接处理短任务，按需委派 | Standard 衍生的 Native 工具调用 |
| `lg-analysis` / LG 分析 | 选择相关维度，区分事实、人物信念、推断、未知，附原文证据 | Native；仅上下文读取与分析提交 |
| `lg-planning` / LG 规划 | 场景目标、人物选择、后果与取舍；默认一个候选 | Native；仅上下文读取与规划提交 |
| `lg-writing` / LG 创作 | 按指定来源与作者要求写完整候选正文 | Native；仅上下文读取与创作提交 |

使用 DSH 原生 preset 注册器与 Native executor，保留会话、取消、自动成员回报、上下文压缩、结果裁剪及主 Agent 澄清。没有复制或修改 AgentLoop。四份新提示词见 [主 Agent](presets/prompts/coordinator.md)、[分析](presets/prompts/analysis.md)、[规划](presets/prompts/planning.md)、[创作](presets/prompts/writing.md)。组合入口是 [presets/index.js](presets/index.js)。

当前三个成员仅需读取一次限定上下文并提交，尚无证据表明 PTC 的代码编排能带来收益，因此先统一 Native，保留以后单独比较 PTC 的可能。Creator 不接入；人物侧写的 Minimal 预设尚未实现。本版不注入旧 methods，不新增 Skill，不强制三成员流水线，也不把文学质量提升当作已验证结论。

封闭连续性审读使用同一个 `lg-analysis`。派发时传 `closed_check: true`，成员使用本次来源的 brief 作为审读目标，读取固定来源后可提交空的 `findings`。主 Agent 用 `lg_team_result` 读回执；仅已完成的封闭审读有 `review_outcome`，取值为 `no_findings`、`insufficient_evidence` 或 `issues_found`。发现与证据缺口可以同时返回。普通分析仍须提交至少一项发现。

在已登记作品的**新会话**选择「LG 主 Agent」；已有有内容会话遵守 DSH 原生预设切换限制。安装插件会添加四个选项，不改变全局 Standard 默认。三个成员只能由主 Agent 创建，单独选中后发送消息会在调用模型前拒绝。未绑定作品的 LG 会话也在请求前拒绝。

在已登记作品的新会话中，例如：

> 只阅读第 2、3 章。先分析人物认知，再规划一个建立信任但各有保留的场景，试写 500—700 汉字；不把沉默写成同意，不引入新能力。所有内容仅为候选。

主 Agent 可 prepare → source → 直接回答，也可 prepare → 按需 delegate → 自动回报 → result；catalog 查询职责，需要时 cancel 或 ask_user_question。直接回答保留在 DSH 会话历史，只有成员 submit 写入独立协作候选。成员可读本任务上下文、提交本职责候选，装有 lg-chat 时还可汇报进度。准备来源冻结章节、版本、作者要求和汉字范围；上游制品必须来自同一会话、同一来源且已完成。每次最多 8 章、120 KB 上下文、3 个并发成员；日常 beta 不设总请求或单成员请求次数上限；实验模式才执行次数限制。

分析引文由程序验证章号、段落、原句，并绑定真实 document/version/hash。它只证明引用存在，不证明解释正确。写作按 Unicode Han 字符计数，标点、数字、空白不计；失败反馈要求重新提交完整对象。

## 状态与边界

任务、候选、请求用量保存在 profile 的 lg-agent-teams/teams.sqlite3（或配置的 stateDirectory）；DSH 继续保存会话。书级数据库和正文不被本插件写入。所有方案和正文均为候选，没有采纳、确认事实或修改长期规划的工具。

默认 activation=preset，仅 LG 主预设及其受派成员启用文学规则，普通 Standard 不再因位于书籍目录而被接管。已登记作品的 Standard 会话也支持短句发起的单章正文合理性审读，例如“分析一下第100章合理不合理”。这时工具先验证该章的活动版本，有正文就启动一名原生分析成员，Main 按其带引文的报告回答。正文缺失则说明缺口，供作者选择补文或改审章卡。其他问法继续使用原生对话循环；作品内的 Standard 可以自行准备实际章节，委派只读分析或规划，取回或取消任务。委派正文创作和档案变更使用 LG 主预设。工具白名单绑定具体会话，执行守卫由预设与任务服务共同检查；不能用通用工具绕过候选边界。当前成员不能使用 shell、任意文件访问、其他插件的写入工具或自行创建下一层成员。每个角色独立上下文，不继承作者完整聊天。读取的故事资料仅包含本次选定章节内、来源有效的记录，候选身份保持不变。模型自身可能记得原小说后文，程序无法消除预训练记忆。

配合 `lg-chat`，已登记作品的 Standard 和 LG 主会话均支持直接提出情节规划。`lg.team-planning.v1` 固定当前工作板、版本、作者请求和答复、Main 的步骤，以及明确选定的 1–8 章正文。仅当作者明确规划“第 N 章之后”且没有更窄的阅读限制时，可自动向前取至多 3 章有效正文，总上限 64,000 字节。保留缺章原位，绝不把下一章正文作为依据。无明确选章的其他规划仍可仅用工作板。指定先分析选中章节时，先取回有引文的分析，规划任务通过 `inputs` 继承同一来源的结果。规划成员在独立会话调用 `lg_team_context`、`lg_planning_submit`，再由 Main 通过 `lg_team_result` 获取候选。交接、整理与写卡均核对作品及版本。失败不交由 Main 冒充成员补写。规划交付只更新会话草稿，后续是否采纳由作者决定。

续接任务的 `source.narrative` 保存叙事位置、缺章、近期章号、人物与未决线索的来源覆盖和已有规划提案。只按章筛选具有有效证据的记录，人物认知、历史状态与候选保留各自标记。旧提案仅读取登记作品 `plans/plan-起章-止章.md` 中覆盖下一章的一个文件，限 192 KiB，最多带回 6 幕标题和 6 章内容摘要。文件、可见资料或近期正文变动会使原候选失效。

`source.plan.contract` 固定 Main 的候选数、核实问题和完整交付标题。规划成员在 `evidence` 中按问题序号提交原文章段及逐字引文。同一问题可有 1—4 条不同的逐字依据，按有引文的问题数计算覆盖。明确询问某章结尾、原文等具体位置时，其他章的旁证继续传给 Main，但没有当章引文就不计入已覆盖项。章节时间边界不作指定引文。引文定位通过不代表语义判断已经核实。普通独立任务仍要求准确数量，协作规划可交回部分有效候选，使用 `metrics` 记录差额。任务的 `completed` 只记录成员执行生命周期，作者面板另看交付核对结果。

每次委派只在当前成员的原生工具中声明方案数上限、可引用章号与问题范围。材料同时列出提交要求。校验失败时一并告知方案数、取舍字段和引文范围问题，保留安全的错误摘要。受限实验耗尽成员额度时，主会话显示限制和最近的校验反馈，不自动重派。

成员和 Main 共享本次许可范围内的逐段正文、版本、历史资料和缺章标记。Main 的 `basis.checks` 按原序号关联问题和已校验引文。空引文只表示未交依据。作者点选方向后，按当前作品、主会话、来源指纹、成员任务和选项 ID 重新核对。下一次派单在 `source.plan.previous` 中携带原问题、所选方向的完整转折与取舍、原约束和章卡目标。选项标题中的章号不扩大阅读范围。旧资料失效时停止沿用。

状态来源变化后旧任务不能继续提交；历史候选仍可查看。中断不自动续费或重试，冷启动将失去活跃执行的任务标为已中断。重放相同 operation 返回原任务；内容不同会拒绝。任务库有单宿主占用保护。

## 配置与安装

作为 DSH Host 插件安装，依赖 lg-books 及宿主的 agents、subagents、tools、systemPrompt、llm 服务，使用 spawn 提供器。package.json 和 cordis.patch.yml 提供安装入口。安装与 profile 修改前退出桌面 App；已有模型凭据仍由 DSH 管理，不放入此插件配置。

配置项：stateDirectory 默认当前 profile 的 lg-agent-teams。产品 bundle 默认 budgetMode=usage，日常使用仅计量，忽略遗留的 budgetId/requestLimit，不受旧实验关闭标记影响；新请求记入 interactive-usage 分区，旧请求和预算原样保留。实验须显式配置 budgetMode=limited、独立 budgetId 和 requestLimit（1—100）；未指定模式时为 auto：带 profileContext 的正式宿主仅计量，裸程序实验挂载仍限额，兼容旧 profile 整段覆盖配置的情况。带完整 profile 的实验也必须显式 limited。provider/model 留空继承主 Agent，当前验证固定 DeepSeek 账号 / deepseek-flash；activation 默认 preset；显式 registered-book 仅供旧流程回放与兼容，沿用旧 prompts/ 和 methods/。methods 只控制旧流程是否附加方法草稿，新预设始终不附加。成员 reasoningEffort=off，maxTokens=6000。

两种模式都在 llm/stream 调度时记录请求，失败、未知用量和中断均保留。usage 返回 limit=null、remaining=null，表示不设额度，不是零额度。limited 模式才检查总上限、每成员每预算最多6次及预算关闭状态，重启不重置计数。真实实验的账号适配器设置 maxRetries=0，避免隐式重试；不能将其他适配器内部 HTTP 重试当成已逐次计量。主 Agent 与成员分别累计，输入含缓存 Token，不估造费用。

Dashboard 通过只读 /api/lg/teams 查看角色 Prompt、方法草稿、按日期/作品筛选的请求和 Token 占比，以及完整候选、来源和字数。隔离实验任务有明确标签；实验用量不并入旧 Context 图，不能相加当总账。

## 免费验证

先按仓库说明准备 Node 24 与已构建的固定 DSH，然后在仓库根运行：

```sh
.dsh-dev/node/bin/node --test dsh-plugins/lg-agent-teams/tests/*.test.mjs
.dsh-dev/node/bin/node dsh-plugins/scripts/build.mjs lg-dashboard
```

原生循环测试使用真实 DSH 调度、工具和成员回报，仅模型响应为脚本替身；不需要凭据或模型费用。隔离测试可用 LG_DSH_ROOT 指向仓库 dsh。实验报告另见 ../../experiments/agent-teams-v1/README.md。

## beta 用量与实验额度分离（2026-11-12）

作者日常测试不受实验预算限制。产品 bundle 使用 usage，实验驱动使用 limited；主 Agent、成员及辅助请求继续统一计量，候选和作者控制规则不变。无需清空旧账本、重开旧预算或修改凭据。已链接源码的日常 App 保存后重启加载。

专项回归覆盖同一成员120次模拟请求及重开后第121次，已关闭旧实验记录逐字保留，有限实验仍会按额度拒绝。独立实际 App 宿主验证故意保留 requestLimit=1 的旧配置，完整15次模拟请求仍成功并全部计量；没有外部模型调用。

## 本轮验证（2026-11-11）

LitIsLand 隔离副本与实际项目各通过 45 项测试，覆盖真实预设注册、三职责独立派发、直接阅读、过期来源、普通 Standard 不受接管、空会话切换、先选 LG 后选作品，以及请求上限。模型接口为脚本替身。

已安装 LiteraryGiant.app 的 CLI 在两个独立 profile 分别加载隔离源码和实际项目源码，完整现有插件集共存；四个 LG 预设无 broken，三个成员以对应预设完成候选。每次 15 个模拟请求（含1个标题请求）全部计量，工具错误0，真实模型请求0。结果与同步前备份位于本机 LitIsLand 的 audits/lg-presets-20261111。日常 App 没有强制重启，保存后重启加载；没有修改其默认预设、凭据或预算。

## 本版尚未证明

三角色协作提升文学质量、方法草稿的因果收益、百万字持续创作与复杂人物认知隔离仍未验证。新预设配置没有消耗真实模型额度，也没有重置或扩大旧预算。分析报告尚未自动导入 13 类书级资料；Dashboard 的旧故事资料与本插件候选分别展示。人物侧写/扮演、正式采用和新独立 UI 不在本版范围。

## Agent 监控（2026-11-11）

只读 overview 额外返回 monitoring：按角色聚合、最近300次请求趋势及遗漏数量。旧字段保持兼容。模型流新增本地数字计量，记录输入语句分类字符数、输出字符分类、首Token和流阶段耗时，不保存原文。输入Token含缓存一次；字符占比不能当作计费Token。旧记录不补造阶段数据，工具执行耗时尚不在模型流计时内。Dashboard可独立关闭，计量不依赖其UI，也不改变原额度。
