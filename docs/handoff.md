# 开发交接 — 2026-10-18

## 2026-12-05：lg-chat 三模块与执行中状态

按作者确认的左右布局，取消顶部横向 workflow，左侧依次放 Agent 协作、情节与章节、阶段待办；右侧保留原生对话。三卡同宽、横纵间距 12px，内容有高度上限并滚动。协作复用 Dashboard 的 Main／分析／规划／创作头像，次数和交接依据真实 Teams 任务及 inputs；支持重复、按需与并行依赖，不再把计划阶段当作实际成员。当前线路常显，详细调用与工作概括分开查看。官方 Badge 文件摘要未变。

板面 v2 支持情节内多章节、唯一当前位置、阶段待办的情节／章节关联与章号范围。待办可绑定同会话实际成员任务，状态自动投影；author_review 只能由作者完成，不可由 Agent 改类或移除。旧单层计划读取兼容、原文与顺序保留，不推测章节；保存才写新结构。日常会话仍显示旧计划并提示整理，没有写入示例。

Host 将会话开始／结束及已知文学工具活动映射为公开工作记录；新增 lg_chat_progress，Main 与被委派成员可在交稿前汇报简短进度，成员只能汇报自己，不改主面板。没有复制推理、命令参数或工具输出。前端可见时每 1 秒读取，断线停止不可靠动画并恢复轮询；不是逐 Token 推送。Main 下一步动态上下文包含板面版本与作者最近修改版本，要求重读，不自动启动新模型请求。原生命令预览默认收敛为工作记录，执行详情可恢复，审批仍保留。

先在 LitIsLand/lg-chat-workspace-v2-20261205 验证，再核对原文件摘要应用 23 个源码／测试／说明文件。修改范围为 lg-chat 与 Teams 的可选工具许可及回归；未改 DSH Core、Dashboard 实现或作品正文。隔离检查发现未安装 lg-chat 时成员要求不存在的工具，已修复为可选加载并复验；扩展资料审查测试缺少副本依赖，补齐隔离副本后 4 项通过。

主项目构建、48 项相关回归和实际 App 独立配置桌面检查均通过，页面错误 0；状态可见延迟约 1.3 秒。固定响应通过原生循环验证成员交稿前进展可读取、作者修改版本进入模型上下文，无付费模型调用，不等同真实模型维护面板或文学质量验收。日常 App 在空闲、输入框为空时正常退出重开，三模块、旧会话和旧计划已检查。没有删除文件、提交或推送。

接口、数据范围和操作见 [lg-chat README](../dsh-plugins/lg-chat/README.md)。预览与结果：.dsh-dev/ui-previews/lg-chat-workspace-v2-20261205/（运行与章节示例使用隔离合成数据）。原文件与应用清单位于对应 LitIsLand 目录 before/、baseline.json、applied.json；回退恢复本批对应源码并重建，保留新增活动表和后来改动。

## 2026-12-04：工作台状态统一使用官方 Badge

按作者要求，Agent workflow、阶段任务详情、左侧情节进度、顶部状态和计数均直接使用同一份 affectUI badge-clean.tsx，与 Runs 卡片一致。官方文件逐字节保持不变，SHA-256 为 d5e6309addea4d8a9d65e4c58abd1075ed85bef43f6e65812e55a9918d3b234f。保留官方字体链、六种配色、图标尺寸和 1.8 秒光晕；当前情节使用静态 info，只有运行状态使用 live。

旧 Badge.jsx 的仿写实现及样式注入已移除，文件仅保留官方组件的兼容转导出，没有删除文件。工作台根节点传入主题，通用 SVG 尺寸规则排除官方 Badge 内图标，避免覆盖官方尺寸与描边。未修改后端、任务状态语义或作品数据。

先在 LitIsLand/lg-chat-unified-badge-20261204 隔离验证，再经原文件摘要保护应用 6 个源码／测试／说明文件并重建。主项目构建、10 项状态测试与实际 App 独立配置桌面回归通过，页面错误 0；验证各区域字体／颜色一致、明暗主题、窄栏、图标、运行开始结束及 reduced-motion。日常 App 原会话已显示统一标签。未调用模型、修改真实计划、提交或推送。

预览和结果：.dsh-dev/ui-previews/lg-chat-unified-badge-20261204/，示例运行状态来自隔离合成数据。原文件与应用清单位于对应 LitIsLand 目录 before/、applied.json；恢复本批原文件并重建可回退，保留后来改动。

## 2026-12-04：按官方演示修正 Runs 卡片

作者明确要求官方原生 Badge 和截图中的完整卡片。已用 pnpm dlx shadcn@latest 在隔离副本重新核对：badge-clean.tsx 与 registry／作者附件逐字节一致。进一步取得官网 clean 演示源码、clean CSS 及 Clock01Icon／PauseIcon 对象，沿用原 DOM 和样式，替换上批自定义分组折叠列表。来源及摘要见 lg-chat/src/components/ui/affectui-sources.json。

左侧现在是独立 Runs 卡片：400px 最大宽、44px 头尾、48px 双行任务、16px 内边距、13／12px 文字，右上真实待处理计数和底部 Main Agent／Beta。英文状态沿用演示，实际任务来源／说明常显；不编造示例时间、数量或定时执行。Paused 改为中性暂停图标。左侧整体滚动，留出滚动条空间；宿主主题误把 __title 标成衬线标题，在插件外围恢复官方原值，未修改主题或 Badge 原文件。

LitIsLand/lg-chat-native-runs-20261204 隔离验证后，摘要保护同步 13 个文件。主项目构建、10 项状态回归、实际桌面回归均通过，页面错误 0；验证官方字体／尺寸／图标、真实计数、说明常显、长文悬停与键盘、窄栏、明暗和光晕。日常 App 已显示原会话的 4 项 Done 与 Needs you 0，未修改作品、会话计划或调用模型。未删除文件、提交或推送。

预览：.dsh-dev/ui-previews/lg-chat-native-runs-20261204/；六任务卡片截图使用隔离合成数据。上一版备份和本批清单保存在对应 LitIsLand 目录 before/、applied.json。还原本批旧文件并重建即可回退，无需删除原生组件或状态数据。

## 2026-12-04：官方 affectUI Badge 与左侧任务运行列表

按作者指令在 LitIsLand/lg-chat-runlist-20261204 的插件目录执行 shadcn add badge-clean.json（CLI 4.24.0）。官方组件保存在 lg-chat/src/components/ui/badge-clean.tsx，逐字节匹配 registry；原色调、尺寸、CSS、暗色和动画未修改。无新增运行依赖；components.json 与 tsconfig.json 提供官方路径及 JSX 构建配置。来源、摘要与 React 18／19 兼容边界见 [lg-chat README](../dsh-plugins/lg-chat/README.md)。

左侧情节下方新增「任务运行」，复用会话计划和 Teams 读取，分来源显示；支持展开说明／失败原因。计划 running 在主会话空闲／等待作者时转为待继续／待回应，Teams 成员独立按实际状态显示，失败／取消／中断分别保留；读取失效后停止运行光晕。通过 theme/change 对接官方 data-theme 暗色规则，未修改 DSH Core 或后端数据结构。

隔离构建与桌面检查通过后，以文件摘要防覆盖同步 13 个源码／配置／测试／说明文件，再重建主项目。主项目 10 项状态回归及实际 App 独立 profile 回归通过，页面错误 0；覆盖来源隔离、五类状态和终止状态、展开／键盘、明暗、650px 窗口／360px 面板、长标题、运行开始结束与 reduced-motion。日常 App 已显示原会话的 4 项计划任务，没有写入测试成员、修改计划、发送消息或调用模型。未删除文件、提交或推送。

预览与结果：.dsh-dev/ui-previews/lg-chat-runlist-20261204/。原文件保留在 LitIsLand/lg-chat-runlist-20261204/before/，本批清单 applied.json。若回退，恢复清单中原有文件并重建即可停用新列表，无需删除官方组件或故事状态；注意保留后来新增的改动。

## 2026-12-04：按作者 Badge 源码修订 lg-chat

重排流程和情节两个模块，新增 Badge.jsx，按作者示例统一 18／20px 标签、11／12px 字号、12px 图标、6px 状态点、柔和状态色及 1.8 秒运行光晕。面板采用本地 Inter 字体链，节点／连线中性化，流程旁展示最近任务；情节标题与状态同排，长标题换行，窄栏标签完整。运行态才播放光晕，减少动态效果时关闭；编辑列表独立滚动，保存／取消保持可见。React 18 用插件生命周期注入样式，未引入新依赖或修改后端。

先在 LitIsLand/lg-chat-badge-20261204 隔离修改，保留上一版源文件，以 SHA-256 校验同步 6 份 UI／测试文件。构建、6 项既有状态回归及实际 App 桌面回归通过，覆盖明暗、650px 窗口、360px 受限组件、长标题、焦点、错误保留、运行开始／结束和减少动态效果；页面错误 0。日常 App 已刷新，打开原会话确认两个模块与原生历史显示，未修改真实计划或正文。示例运行成员仅在测试配置提供，零模型请求。未提交或推送。

预览与结果：.dsh-dev/ui-previews/lg-chat-badge-20261204/；源码备份：LitIsLand/lg-chat-badge-20261204/before/。恢复前版 client.jsx、workspace.jsx、workspace.css 并重建即可回退样式，不必删除 Badge 文件或计划数据。

## 2026-12-04：lg-chat 创作工作台

新增独立 [lg-chat](../dsh-plugins/lg-chat/README.md)，在原会话窗格中展示上方四阶段流程、左侧情节时间线、右下原生 DSH 对话。伏笔归规划、文风归创作，具体工作方式单独显示；阶段可展开任务与推进记录，支持编辑目标／情节、专注对话及窄栏标签切换。操作图标从本日上一批的 18px 缩为 13px，保留 30px 点击区域。没有修改 DSH Core 或第三方主题。

工作计划保存在 profile 的 lg-chat.sqlite3，按会话隔离、版本检查，最多 24 项情节与任务，保留 40 条计划变更记录。Main Agent 的 lg_chat_read／lg_chat_update 与作者编辑共用检查；冲突拒绝覆盖，子 Agent 不可修改主面板。UI 可读取 Agent Teams 的实际成员状态，计划状态不冒充执行／审查／作者批准。面板操作把自然语言请求插入原生草稿，作者确认发送；自动打断运行中的 Agent、跨会话共享计划和正式采纳入口尚未实现。没有生成或修改正式正文，也未调用真实模型。

先在 LitIsLand/lg-chat-panel-20261204 隔离开发，以原文件 SHA-256 确认没有并行修改后，同步新插件及 8 个相关文件。主项目构建、34 项针对性回归通过；实际 App 独立无凭据 profile 加载主项目产物，验证双栏、图标、复制、目标编辑、任务带入、草稿保留、会话隔离、650px 窄窗、明暗主题和空会话，页面错误 0。原生循环的模型端用固定响应测试，证明作者修改可被工具读取和回写，不代表真实模型自主维护计划的效果验收。

日常 App 已通过原生 Plugins 安装本地链接并启用，组件显示 1 running；已回到作者原有会话确认完整面板及历史正文显示。第一次热加载遇到此前 Agent Teams 更新的旧模块缓存（closedCheckPrompt 导出不一致），正常退出并重开 App 后解决，再启用 lg-chat 成功。没有强制终止、删除文件、提交或推送。历史会话的工作计划初始为空，不自动把聊天转为正式剧情。

截图与检查结果：.dsh-dev/ui-previews/lg-chat-20261204/，其中示例计划均为隔离合成数据。原文件备份：LitIsLand/lg-chat-panel-20261204/before/。回退界面可在 Plugins 关闭 lg-chat，原生会话壳恢复，计划数据保留；还原代码时仅恢复本批对应文件，不覆盖同期其他改动。

## 2026-12-04：对话字体、操作栏与工具首页精简

lg-brand 恢复已安装 Claude 主题的英文字体链（缺少 Anthropic 字体时使用内置 Noto Serif／Inter），收紧正文、列表及回复间距，链接和操作态改为深橙色。操作图标 16→18px，点击区域 28→30px、间距 8→2px；取消负左边距，焦点边框内收，避免背景／边框残缺。左侧作品和会话导航保留。

右侧工具首页来自 DSH ui-sidebar-right，底部工具坞来自 dsh-better-sidebar。本批在 LG 展示层移除两者常驻首页、展开入口及顶部 Standard mode／Chat 标签，清除底部预留空间和过渡；未卸载工具插件或修改 Agent Core。显式正文引用仍可打开文件预览，已分栏／浮动的原生内容容器不一并隐藏。选择器依赖当前宿主标记，升级宿主需复验；新建任务中的预设选择仍保留。

先在 `LitIsLand/lg-chat-ui-20261204/` 隔离开发，以原文件摘要校验同步 3 份样式相关源码及 2 份桌面回归文件。隔离和主项目构建、各 2 项已有回归通过；真实 App 使用全新独立配置加载主项目产物，验证浅色／深色、820px 窗口、复制、反馈弹窗打开／取消、键盘焦点、文件引用预览及返回首页后的空间回收，页面错误为 0。测试使用合成会话，没有调用模型、修改真实作品、重启日常 App、删除文件、提交或推送。自动脚本及限制见 [插件说明](../dsh-plugins/README.md#lg-brand最小-ui-插件例子)。

截图和结果在 `.dsh-dev/ui-previews/chat-ui-20261204/`。原源码保存在隔离目录 `before/lg-brand/`；如需回退，恢复其中的 `src/client.js` 与 `src/desktop-style.css` 后重新构建 lg-brand，新样式即不再被引用，无需删除文件。日常 App 保存编辑后刷新窗口加载本次前端产物。

## 2026-11-25：阅读编辑器静态写作建议

Reading Review 新增 Check writing 入口，Review 侧栏分 Notes／Suggestions。重复标点、相邻重复虚词和 Lieflat 的八条 A/B 正则规则共用建议格式，可分别开关；正文波浪线与侧栏卡片互相定位，支持忽略、恢复、接受到草稿及撤销最后一次接受。Lieflat 只给句式提示，不自动生成语义改写；作者可填写替换文本。检查完全本地运行，不调用模型。

建议绑定被检查的完整文本；接受后重定位后续位置，重叠提示失效，手工修改后必须重新检查。接受只更新编辑草稿，正式保存仍走 lg-books 的版本检查、预览和明确确认。检查决定仅保留在当前打开的章节视图，尚未持久化。引文／对白和代码等受保护内容不扫描；长行与结果数量受限，部分扫描有提示，不作 AI 来源或文学质量判定。规则来源固定为 lieflat-less-ai-tone 的 53160078a04926d98de57a233549612d1b89bdc9，保留 CC BY-NC 4.0、来源及改编说明；商业复用须取得相应许可。

先在 LitIsLand 隔离副本开发，保留同期工具栏折叠菜单与既有批注修改后，以摘要校验同步 11 个文件。隔离及主项目各 13 项测试、插件构建通过；实际 App 使用隔离配置加载主项目产物，通过定位、忽略／恢复、接受／撤销、连续替换、旧建议失效、预览锁定、候选保存、超过 30 条建议定位以及窄屏／深色模式检查，页面错误为 0，合成作品当前正式正文未变。未修改真实作品、未重启日常 App、未提交或推送。保存手头编辑后刷新／重新打开 Reading Review 加载；实现与限制见 [插件说明](../dsh-plugins/lg-reading-review/README.md)。本机实验与原文件备份位于 `~/.local/share/python-envs/LitIsLand/lg-reading-review-checks-20261125/`。

## 2026-11-25：移除 Ai4Scholar

按作者要求删除 Ai4Scholar 插件的 107 个版本管理文件及其独立依赖、构建产物，移除来源清单、安装说明和 lg-brand 侧栏条目。日常 App 通过原生卸载入口清除依赖、锁文件条目和 Cordis bundle，并清理 pnpm 遗留的本地链接。源码确认搜索历史、快照和积分统计为内存状态；日常配置无专用覆盖项、独立数据目录或已保存的专用 API Key。Books、Library、Reading Review 和双栏焦点样式保持不变。

先在 LitIsLand 验证卸载、构建及 16 项既有测试；隔离桌面确认 Dashboard 和章节阅读页正常、插件入口消失、旧工作台接口返回 404，页面错误为 0。应用后实际项目构建及 19 项当前测试通过，差异检查通过。原 App 已正常退出并重开，插件列表无 Ai4Scholar，Reading Review 显示原书 100 章及已有 2 条批注。未调用模型或外部文献 API，未提交或推送。

## 2026-11-25：双栏焦点淡化提示

lg-brand 的 desktop-style.css 新增一条仅作用于主工作区双栏的样式：复用 DSH 的 `data-dockkit-pane-active`，未聚焦栏 opacity 为 0.7，聚焦栏与单栏保持原样。标题、操作区和正文一起淡化；未新增焦点状态、事件监听、依赖、滤镜或过渡动画，也不改变侧栏、弹出菜单和内嵌分栏的样式。

LitIsLand 使用原 App 可执行文件验证点击与键盘焦点、当前栏侧栏导航、章节搜索输入、Agent 对话、单栏恢复、菜单、深浅主题和缩放，几何尺寸不变，页面错误为 0。隔离及实际项目构建与 13 项既有测试通过，两个构建产物一致。原 App 已正常重开，实际双栏截图确认聚焦栏清晰、另一栏淡化。未调用模型，未提交或推送。

## 2026-11-25：移除独立 Reading 插件

按作者要求删除 Reading 的 100 个版本管理文件及其独立依赖、构建产物；清除来源清单、安装说明和 lg-brand 侧栏配置中的对应条目。日常 App 使用原生卸载入口移除包依赖、锁文件条目和 Cordis bundle，额外清除 pnpm 遗留的本地链接。作者另行确认删除独立书库副本、进度与批注，已移除 `~/.literarygiant-dsh/reading-workbench/`；未备份这份已明确不要的数据。

保留 Reading Review、Books、Library 和其他插件。本轮没有修改 DSH 框架。LitIsLand 构建及 16 项既有测试通过；原 App 可执行文件使用隔离配置验证 Dashboard、Reading Review 章节页、插件列表及旧健康接口返回 404，页面错误为 0。同步后实际项目构建与 17 项测试通过（当前阅读审阅另有新增的既有测试），差异检查通过。原 App 已正常退出并重开，确认 Reading 不再安装，Reading Review 仍显示原书 100 章及原有 2 条批注，Global Dashboard 正常。未调用模型，未提交或推送。

## 2026-11-19 故事数据控制台

原 lg-outline 更名为 [lg-storydata](../dsh-plugins/lg-storydata/README.md)。日常 App 左栏「故事数据」提供总览和分书使用两个只读视图。总览汇总可读的已登记作品（含归档），展示人物协议目录、字段和审查规则。分书可按模块、二级类别查看当前条目。结构化模块按 entries 条数计，通用摘要按一条计；原始提取记录按当前版本的类型和审查状态单列。

本机日常 App 实测 4 本可读作品，当前 Main 共 11 条，提取记录共 411 条。样例书含罗兰 10 条人物资料，使用 8 组、40 个二级类别中的 7 组、9 类，另有 1 条情节摘要。新接口为 `/api/lg/storydata`，原 Dashboard 读取和 Teams 审查继续兼容。隔离与实际项目相关测试各通过 87 项。正文存储与版本写入仍由 lg-books 管理。

## 2026-11-19：lg-outline 与 Agent Teams 的单情节 Main 验收

桌面插件管理器已通过本仓库链接启用 lg-outline。日常 App 正常重启后两个插件开关均为 on，Teams 和预设组件均为 Running。进入已登记作品的 LG 主会话，可要求分析指定情节、更新人物和情节 Main、独立审查后提交。使用方法见 [Agent Teams](../dsh-plugins/lg-agent-teams/README.md)。

第一章广场暂缓审判的验收在样例书 SQLite 一致性副本中完成。提议成员和审查成员分别在独立 DSH 子会话中运行。工具从阅读记录绑定档案旧版本，从原文绑定文档、版本、段落和逐字引文。审查任务检查原文、候选与旧档案，主会话凭审查任务 ID 提交整批。驳回、越权调用和旧版本冲突均有测试。此次实验固定了主会话的派发流程，提议和审查的文学内容由本机 Qwen 14B 分别生成。日常自然语言请求的自主选工具成功率仍待测。

首轮因模型填错旧版本被拦截，现由宿主绑定。独立审查曾驳回对人物动机的概括，修订时收窄到当场行动与命令，保留驳回记录；修订提交前另有一次关联格式错误被拦截。最终只在副本写入两条已审摘要。人物条目接近原文摘录，审查理由仍较笼统。三轮共 8 次本机推理。项目与隔离各 63 项回归通过；浏览器用实际 Dashboard StoryData、Books 与 Outline 路由打开人物卡、关联情节并返回。原书 Main 0 条，副本 2 条；两者正文版本摘要相同，Canonical 计数均为 0。实验收据与界面截图仅保存在本机 LitIsLand 的 outline-teams-e31yleol 实验目录。


## 2026-11-18：Dashboard 紧凑两栏、无滚动书籍表、像素一致热力图

Agent两栏仅在 lg-dashboard 容器560px以下竖排，移除原900px容器／700px视口提前竖排规则；同一断点隐藏整个 companion-slot，扩宽自动恢复。卡片内容240px以下收紧主头像、缩小小图并隐藏其日期、压缩六人头像及名称，避免保持双栏时左侧内容溢出。

Book Progress状态筛选直接复用lgd-segment三按钮Active／Archived／All，Add book也使用相同底框。移除滚动容器，fixed table布局；按卡片1000／760／500／360px逐步隐藏最近活动和候选、采用／费用／状态、章节、字数。书名超长省略且title保留，书名与Archive／Remove始终可用。现有新建／归档／恢复／移出确认流程保留；桌面回归由select切换更新为分段按钮。

Activity原fr分数格宽和cqw分数间距会在像素栅格上交替取整，造成视觉粗细不一。ResizeObserver根据可用宽度和devicePixelRatio计算整设备像素的统一格宽和间距，月份与网格共享尺寸，多余宽度两侧均分；缩放／resize重新计算，维持53周、正方形与无横向滚动。

LitIsLand/dashboard-responsive-20261118隔离构建。真实组件＋作者API回归通过归档／恢复／移出／添加、取消／错误及1000／800／600／390／280px表格无滚动；热力图1200／720／390／280px数值验证格宽与间距一致、设备像素对齐、星期位置、英文、切指标和点日期。App独立profile用窗口内合成团队数据＋现有只读preview统计验证1040／820／640px双栏、500／390px竖排隐藏人物、扩宽恢复，左侧子区域无溢出。初次测试补齐真实四角色及有效timeline后复验，临界窄栏溢出已修。哈希保护同步后项目构建、实际App入口（不注入隔离CSS）及git diff --check通过。备份.dsh-dev/backups/dashboard-responsive-20261118/rollback.py；预览.dsh-dev/ui-previews/dashboard-responsive-20261118/。无真实作品／统计修改、模型调用或日常App退出；刷新／重开Dashboard加载。

## 2026-11-18：Activity 英文日历布局与宽度自适应

移除 Earlier／Newer 导航及组件分页状态，保持 heatmapWindow 默认最近53周，时间范围不受顶部统计筛选影响。日期范围改英文完整年份，月份用 Jan 等英文缩写，星期 Mon／Wed／Fri／Sun 对齐第1／3／5／7行；指标、等待提示和图例全部英文。移除720px最小宽度及横向滚动容器，53列minmax(0,1fr)、间距与圆角随容器收缩，保留正方形；weekday contain:size 避免窄屏字体撑高日历。420px以下隔月显示标签避免拥挤。主题橙色、每日悬停详情、指标切换与点击日期筛选保留。

LitIsLand/activity-fit-20261118隔离开发构建；7项数据回归通过。真实组件Electron夹具验证1200／720／390／280px无横向溢出、371格正方形、星期中心对齐、英文调用者中文locale、去分页、指标切换与日期选择；初次窄屏标签撑高问题修复后通过。哈希保护同步2源码＋2测试文件，项目构建与实际App独立profile入口1400／850／600px验证通过，git diff --check通过。备份.dsh-dev/backups/activity-fit-20261118/rollback.py，截图.dsh-dev/ui-previews/activity-fit-20261118/。无真实数据变更或日常App退出；刷新／重新打开Dashboard加载。

## 2026-11-18：文学 Agent 统计切换框居中

team-panel.css 仅将 lgt-monitor-controls 的 justify-content 从 space-between 改为 center，四个页签整体居中，大小及配色不变。LitIsLand/agent-tabs-center-20261118 隔离构建及项目构建通过；独立 App 测试窗口用空团队展示数据验证 1400／850／600px 中心偏差小于 1px。最小测试 profile 无 teams 服务，使用窗口内 fetch 替身，不改真实统计。旧 CSS 和 bundle 备份在 .dsh-dev/backups/agent-tabs-center-20261118/。刷新／重新打开 Dashboard 加载。

## 2026-11-18：Book Progress 与 workspace 联动、操作样式

修复上一轮 shelf.sync 只创建 active workspace、归档／移出仍留侧栏登记的问题。现在仅针对 archivedProjects／removedProjects 的明确路径撤销原生 workspace 登记；不删除作品目录或会话日志，不影响其他 workspace。原生重新创建不会找回旧会话归属，因此在移除前将标题及 sessionIds 保存至插件配置 shelvedWorkspaces；恢复／重新添加后按原顺序 attachSession，成功后清除关联备份。保存失败不移除登记，同步失败返回 workspaceErrors，并在 Book Progress 显示重试。启动和刷新会补齐旧归档／移出状态。

Book Progress 去掉 Search books 与排序工具行，状态筛选移至标题右侧 Add book 旁；按最近活动排序。表头／作品名／数据／操作居中，Archive（归档列表为 Restore）与 Remove 使用现有 lgd-segment 紧凑底框，悬停／当前确认操作为主题橙色，保留书名确认与忙时锁定。确认文案说明侧栏入口同步隐藏及文件保留。

先在 LitIsLand/book-workspace-sync-20261118 实验：10 项定向后端回归通过，覆盖归档／移出／恢复／添加、会话关联保存恢复、重启、无关 workspace 保留、保存与登记删除失败重试、作品文件摘要不变。Electron 真实组件＋真实作者 API 验证新增／归档／移出／取消／错误／390px、无搜索行和单元格居中。旧测试 profile 引用已不存在的 lg-workbench，未改产品插件，改用全新 credential-free 最小 profile；此前临时修改的两个旧测试依赖链接已恢复。真实 App 验证侧栏入口实时移除／恢复及重启持久化；哈希保护同步项目后重新构建，并以实际项目插件路径再次通过宿主验证。git diff --check 通过。

备份 .dsh-dev/backups/book-workspace-sync-20261118/rollback.py；预览 .dsh-dev/ui-previews/book-workspace-sync-20261118/。只使用合成测试作品，未操作真实作品、调用模型、退出日常 App 或提交／推送。需保存编辑后完整重启日常 App 加载后端更新。

## 2026-11-18：Book Progress 书籍新增、归档与移出

全局作品进度抽为book-progress.jsx，保留进度／用量列并新增右上“新增书籍”、新建／添加已有LG目录两种表单、进行中／已归档／全部筛选，每行提供归档／恢复／移出书架。新建复用create-preview token与稳定operation确认流程；移出明确只移除登记，作品文件、数据库及对话保留，可重新添加。操作需显示作品名并确认，忙时防重复提交，失败保留表单与错误。原书级导航保留。归档仍可打开，待审汇总不再列归档作品；全局历史归属／统计仍包含已登记归档作品。

lg-books配置新增archivedProjects／removedProjects；createBookManagement串行保存目录成员状态，校验当前path与project id及confirmed，不修改作品内容。默认list排除归档，shelf返回含archived标识的登记作品供管理页筛选；removed路径被扫描忽略，避免刷新自动加回，add清除其归档／移出状态。registered按规范路径校验（兼容macOS /var→/private/var），移出后不再授权原书服务读取；已有workspace与会话不删除。状态在宿主配置持久保存，写入失败不先更新内存。

LitIsLand/book-management-20261118隔离开发；8项后端测试覆盖真实API、新建幂等、确认／错误ID拒绝、配置失败、并发添加、刷新／重启持久化、归档／恢复／移出／重新添加及全部原作品文件摘要不变。Electron真实React组件＋真实作者API验证全流程、取消、错误、390px；初始夹具React重复副本已通过固定测试React解析解决，不改产品依赖。真实Cordis宿主profile另验证配置保存、App重启后归档／移出仍生效及Book Progress归档列表。测试只用LitIsLand临时作品，没有操作真实作品。哈希保护同步10文件后构建及同8项通过，实际项目App入口加载前后端通过；测试profile已恢复项目链接。

预览.dsh-dev/ui-previews/book-management-20261118/；回退.dsh-dev/backups/book-management-20261118/rollback.py，--check通过。保留已有工作树改动，无模型调用、删除文件、日常App退出、提交或推送。本轮新增后端接口，日常App请保存编辑后完整重启加载。

## 2026-11-17：人物 Card／List／Pack 三视图

故事三要素选中后，其余两项缩为64px（窄屏74px）标题＋统计卡，隐藏说明／主题并移到选中板块上方。人物默认Card view，每页6人、宽屏三列小头像矩形卡；List横向列出，Pack使用同一组卡片节点收拢旋转，左右六项栏目说明可打开当前人物的对应栏目。卡叠可前后选人，返回列表保留视图选择；现有搜索、排序、候选／阶段身份、来源与详情接口保持。人物内容区上限490px，视图区域336px；窄屏内部滚动，修复Pack卡叠与说明区相互覆盖。

复用现有framer-motion，未增加GSAP、品牌图像、通用多框架内核或产品依赖。补tablist／键盘方向键／Home／End、共享选中背景、系统与主题减少动态及卸载清理。先在LitIsLand/people-views-20261117实验，逐文件摘要保护后同步8个源码／测试文件并构建。隔离与项目各14项相关Node回归通过。Safari隔离实际组件验证三视图、键盘、卡叠选人、对应认知栏目、返回保留模式及375／768／1440容器；首次窄屏重叠已修复并复验。日常App实际读到13人／3页、默认6张Card及阶段身份与候选标记。日常窗口自动化多次发生句柄／状态失效，未把真实App的Pack全流程记为已完成验证；该交互已在隔离组件验证。桌面自动回归脚本更新了新顺序、三视图节点保留、键盘及窄屏不重叠断言，本轮未运行完整桌面脚本。触屏未使用硬件实测。

隔离夹具仅合成人物；正式数据库、作品、模型调用与用量账本均未动。备份.dsh-dev/backups/people-views-20261117/；没有删除、提交或推送。

## 2026-11-13：气泡按剩余高度渐隐，人物固定底部

撤销固定70px／五行文字上限。Companions外层新增flex剩余空间slot（最低只保留人物空间），框绝对定位于slot底部，气泡向上展开，不再用其内容高度撑大卡片。每次测量按slot高度减去人物行、框内距、气泡内距、尾尖间距及8px上方安全距离，写入动态文字max-height；空间足够完整显示，只有scrollHeight超过可用高度才渐隐。ResizeObserver监听slot、框与人物行，兼容卡片变高、窗口缩放及上方详情展开；剩余不足一行时隐藏气泡。保留原全文宽度分配、正文两端对齐／末行靠左、全文title和动画；动画行max-height也受可用空间限制，避免弹簧越过上方内容。人物始终锚定卡片底部。

LitIsLand/dashboard-bubble-space-20261113隔离构建、8项定向测试通过；Electron夹具验证长句超过五行完整展示，固定卡片高度下增加上方内容后才渐隐、移除后恢复全文，人物底部坐标不变，气泡与上方内容至少7px间距；原宽窄、两／三人、尾尖、配色与减少动态通过。哈希保护同步4文件并构建，实际App入口确认动态预算及气泡收起时人物不移位，页面错误0。预览.dsh-dev/ui-previews/dashboard-bubble-space-20261113/；回退.dsh-dev/backups/dashboard-bubble-space-20261113/rollback.py，--check通过。无作品／真实用量修改、模型调用、日常App退出、提交或推送；刷新／重开加载。

## 2026-11-13：长对白限高渐隐、完整标题尾部渐隐

气泡新增独立.lgt-bubble-text文字层，正文justify、末行left。可见文字最高70px（5×14px），溢出时底部14px渐隐，边框和箭头不受mask影响；完整句子保留于title。隐藏测量仍用全文参与宽度分配，预留动画高度限制到80px（含边框内距），避免长句向上撑高。台词、顺序及停留时长不变。

五组图标题移除Ana／Pla／Wri与首字母替换，恢复原始完整单词。文字内层按真实scrollWidth检测溢出，尾部12px渐隐；外层色块inline-flex居中、20px固定高度，解决旧font-size:0伪元素导致的行高／上下留白不一致。标题行20px、下间距10px保持原绘图区与共享基线位置。全部统计模式共用。

LitIsLand/dashboard-text-fade-20261113隔离构建、11项定向测试通过；Electron夹具用作者长对白在280px验证五行限高、渐隐、对齐、箭头及短句／三人回归；四页签×四宽度验证完整标签、溢出mask及色块垂直居中，页面错误0。哈希保护同步7文件并构建；测试profile恢复项目链接，实际入口单排／标题居中检查通过。预览.dsh-dev/ui-previews/dashboard-text-fade-20261113/；回退.dsh-dev/backups/dashboard-text-fade-20261113/rollback.py，--check通过。无模型调用、作品／真实用量修改、日常App退出或提交推送；刷新／重开加载。

## 2026-11-13：统计五组始终单排、标题按绘图区居中

Summarizer标题扣除左侧38px坐标区，中心对准实际plot。取消lgt-timeline 440px断点将五图拆为总和＋2×2的布局，全部模式始终五组单排、共享基线。空间变窄时减小组间隙、合并时间桶；timelineCapacity最低允许1桶（总量不变），避免窄组强塞两柱。组标题按自身容器宽度简写，极窄显示首字母，原文保留在DOM及title；限制宽度防重叠。时间图区320px以下省略坐标标签并移除对应留白，图表与标题仍对齐。其余饼图、统计、用量口径不变。

LitIsLand/dashboard-chart-row-20261113隔离构建与3项time-stacks回归通过。App测试profile临时链接隔离版，四页签×1050／850／700／390px验证标题对应plot中心、彼此不重叠、全部同排且高度<280px；原筛选、悬停、暗色、减少动态及对白检查通过，页面错误0。哈希保护同步5文件后项目构建通过；测试profile已恢复链接项目目录，实际入口600px确认五图单排和标题居中。预览.dsh-dev/ui-previews/dashboard-chart-row-20261113/；回退.dsh-dev/backups/dashboard-chart-row-20261113/rollback.py，--check通过。未改真实用量或作品，未关闭日常App，未提交／推送；刷新／重开加载。

## 2026-11-13：气泡贴合文字与两端对齐

修复均衡换行后气泡仍占整条lane宽度造成的右侧空白。lane继续分配空间，隐藏气泡在不增加实际行数的前提下二分收紧到整像素最小宽度，可见气泡使用对应测量宽度，再计算箭头位置。取消气泡自身64px最小宽度（lane下限保留），正文text-align:justify／text-justify:inter-character，末行left自然收尾，保留text-wrap:balance。台词、两组三人、颜色及播放时序不变。

LitIsLand/dashboard-bubble-text-20261113隔离实现并构建，8项现有定向测试通过。Electron组件夹具使用作者截图中逃亡对白，验证完整行右缘、收紧后再少1px会增加行数、320／440px两人和360px三人、边距、尾尖及减少动态。移除旧“长短句宽度必须不同”的断言，改为实际文字贴合判定，因为长句两行与短句一行可以合理同宽。哈希保护同步4文件后项目构建通过；实际App隔离profile入口验证justify、显式测量宽度、固定两组三人、页面错误0。预览.dsh-dev/ui-previews/dashboard-bubble-text-20261113/；回退.dsh-dev/backups/dashboard-bubble-text-20261113/rollback.py，--check通过。无模型调用、作品／真实数据修改或日常App退出；刷新／重开加载。

## 2026-11-13：固定两组人物、气泡实际换行与边距

头像独立于speech lanes，始终左侧公主／青蛙／和摸伐、右侧罗密欧／与／朱丽叶；三条气泡可分别指向12／34／56候选人物，不再重组头像。气泡第一句橙、第二句鼠尾草绿、第三句灰。移除顶部额外12px高度，最大气泡到上框与名字到底框同为8px内边距；气泡仍垂直居中，沿用进退场与高度弹簧。

companion-layout.js以4px步长做小型宽度分配，读取隐藏气泡的浏览器实际行数（含中文标点换行规则），在箭头候选可落入区域的条件下优先减少行数，行数相同优先让长句换行而保留短句完整；text-wrap:balance均衡各行。仅场景／宽度变化重新分配。正式台词、抽取及停留时序未改。guide同步新规则。

先在LitIsLand/dashboard-bubble-fit-20261113隔离实验。8项定向测试通过，Electron夹具检查440／360px两人和三人对白、短句单行、同中心、尾尖、固定两组三人、第三句灰、上下边距及减少动态。哈希保护同步后项目构建与8项测试通过，实际App隔离profile四模式×四宽度及对白箭头检查通过，页面错误0。预览.dsh-dev/ui-previews/dashboard-bubble-fit-20261113/；回退.dsh-dev/backups/dashboard-bubble-fit-20261113/rollback.py，--check通过（含修改前源文件及重建旧bundle）。未调用模型、修改作品／真实用量、关闭日常App、提交或推送；刷新或重开加载。

## 2026-11-13：统计保持横排、图例渐进压缩与对齐

所有四个统计页签共用：Requests／Tokens／Cache Hit／Output Speed居中；柱图区右侧预留14px（极窄10px），使标题不越过下方内容边缘。饼图始终在柱图区左侧；卡片900px以下先隐藏图例百分比、收窄为150px；740px以下收为112px，Lead／Analysis排饼图上方，Planning／Writing排下方；440px以下100px。百分比保留于图例按钮title。移除原720px上下切换与旧520px图例覆盖规则。五组柱图改按自身容器440px断点换行，避免卡片仍宽但实际图区域较窄时挤出边缘；统计数据与筛选逻辑不变。

LitIsLand/dashboard-horizontal-stats-20261113隔离修改，哈希保护同步5文件后项目构建通过。真实App隔离profile检查四页签×1050／850／700／390px，验证饼图始终在左、百分比隐藏、两上两下、指标居中、右侧边界和无横向溢出；原六档、悬停、对白、深色／减少动态仍通过，页面错误0。测试修正了原先误用下方半条Input占比条作为整行右边缘的断言，最终比较最右占比条。预览.dsh-dev/ui-previews/dashboard-horizontal-stats-20261113/；回退.dsh-dev/backups/dashboard-horizontal-stats-20261113/rollback.py，--check通过。没有改真实用量／作品、调用模型、关闭日常App、提交或推送；刷新或重开加载。

## 2026-11-13：替换作者对白、按宽度加权与按字数停留

companion-lines.json替换为本轮作者提供的36轮89句，17轮三人对白；每个1:开始新轮，使用conversations显式分组，active为空，原句标点保留（去除消息末尾HTML空格）。逐句与隔离保存的submitted-lines.txt核对；候选文件未加入播放。旧正式台词已备份。

createDialogue每轮读取实际对话框clientWidth，以简单线性权重0.7–1.3轻微偏向适合宽度的长／短对白，所有内容保留机会且避免连续重复。440px中性，宽窄差240px达到偏好上限；文本长度以80字符为中点。共同停留从最后一句入场完成后开始，整轮非空白Unicode字符数×250ms，最低4000ms，再乘0.9–1.1随机值；不设长句上限。进场顺序、退场、休止及布局保持。

LitIsLand/dashboard-dialogue-lines-20261112隔离修改、构建与7项对话回归通过；哈希保护同步后项目同7项与构建通过，实际App隔离profile播放新台词、两／三人尾尖、宽窄、减少动态及现有统计检查通过，页面错误0。桌面测试等待当前lane数量全部出现，兼容随机三人对白。预览.dsh-dev/ui-previews/dashboard-dialogue-lines-20261112/；回退.dsh-dev/backups/dashboard-dialogue-lines-20261112/rollback.py（--check通过），其中submitted-lines.txt保留本轮录入文本。未调用模型、修改作品／真实用量、关闭日常App、提交或推送；刷新或重开加载。

## 2026-11-12：对白均衡布局与统计界面减字

Companions按整轮台词预先规划lane权重和高度，长句区域较宽、每区保留头像最低空间；隐藏测量本轮全部台词，首句即预留最高气泡高度，同排气泡通过独立translate垂直中心对齐，保持原进退场动画。测量后的tail offset继续指向说话头像。两位speaker为两组三人；三位及以上为12／34／56三个双人区，第四至六位占同区另一头像，同一speaker轮内绑定稳定。每区最新一句替换上一句，休止收回，减少动态禁用对白。ResizeObserver在目标高度未变时不重启动画。正式台词未改，guide更新。

统计总和／成员组间距22→38px，成员之间16→28px，组内细柱和桶数自适应保留。移除30d test data按钮及“所选档位 · 所选作品”，按作者要求继续固定叠加月度测试样本；不再读取之前开关的localStorage状态。真实账本不改，待作者要求再撤下测试层。

LitIsLand/dashboard-dialogue-balance-20261112隔离实现；8项相关回归通过。真实组件Electron夹具验证两人长短句／三人对白的预留高度、同中心、尾尖、12/34/56与360px无重叠；夹具使用原创示例且未加入正式播放。整页实际App独立profile验证统计四模式、宽窄屏、六档、测试数据保留及两处文字不存在，页面错误0。初次冷后台窗口原生点击超时，测试导航改为dispatchEvent触发同一处理器；不涉及产品点击代码修改。哈希保护同步后项目构建、同8项回归及整页App检查通过。新测试dialogue-layout-desktop.mjs／dialogue-layout-fixture.jsx；原unified-statistics-desktop.mjs更新。预览.dsh-dev/ui-previews/dashboard-dialogue-balance-20261112/；回退.dsh-dev/backups/dashboard-dialogue-balance-20261112/rollback.py（--check通过）。未调用模型、改作品或真实用量、关闭日常App、提交或推送。

## 2026-11-12：统计标题色块、Requests橙绿与坐标间距

五组标题增加20%角色色混合的紧凑无框圆角背景（6px圆角、2px/6px内边距），Summarizer采用主题橙，其余使用现有roleColors，字号仍12px。Requests完成量统一使用主题橙，失败使用现有亮绿#74dcae，进行中保留浅蓝区别第三状态；requestColors供柱图、悬停和底部构成共用。Tokens多色分类不变。宽屏环图与纵坐标间距16→30px，窄屏上下布局保持16px；Requests轴标题缩写Calls避免贴柱。

LitIsLand/dashboard-stat-polish-20261112先隔离构建与验证，再哈希保护同步5文件。项目构建、10项相关回归通过；真实App隔离profile的四模式／六档／宽窄／悬停／深色／减少动画检查通过，页面错误0。预览.dsh-dev/ui-previews/dashboard-stat-polish-20261112/；回退.dsh-dev/backups/dashboard-stat-polish-20261112/rollback.py（--check通过）。没有改作品／真实用量、调用模型、关闭日常App、提交或推送；刷新或重开加载。

## 2026-11-12：统计饼图恢复、四页签统一与顶部时间控制

文学 Agent 用量改名为文学 Agent 统计。Tokens／Context／Requests／Duration 都显示原四角色占比环图与五组 Bencho 时间柱；宽屏左右，720px 以下上下排列。Tokens 保留线上输入／线下输出；其他模式单侧显示估算上下文构成、请求状态及请求耗时分段（不含工具执行），保留原始计量口径、缺失计量和独立缩放。各图细柱、配色、间距、共享基线、悬停和动画统一。底部构成继续支持环图选择角色。

删除旧7/30/90与日期输入栏，将六档时间控制移到Global标题右侧；Refresh迁到Writing folder，Global标题行顶部padding增加8px。时间状态提升到Global并传入TeamPanels；Context/API依赖现有日汇总，按覆盖日期统计，Agent仍按精确时间段；顶部tooltip说明粒度区别。Last7固定七天、Activity全时段数据保留；Activity点击仍可临时筛选日期并显示可清除chip。All从已有Context最早活动日开始，dateKeys支持超过一年。测试月叠加层与台词头像未改变。

先在LitIsLand/dashboard-unified-stats-20261112隔离修改，哈希保护同步并构建。隔离与项目各14项定向回归通过；真实App隔离profile验证四模式环图／时间组、六档真实加总、宽屏左右／窄屏换行、标题筛选与Refresh位置、悬停键盘、测试层开关、深色和减少动态，页面错误0。当前桌面测试入口lg-dashboard/tests/unified-statistics-desktop.mjs；旧两入口转调新版。预览.dsh-dev/ui-previews/dashboard-unified-stats-20261112/。回退.dsh-dev/backups/dashboard-unified-stats-20261112/rollback.py，--check通过。未修改真实用量／作品、调用模型、关闭日常App、提交或推送；刷新或重开App加载。

## 2026-11-12：六搭档、连续基线与可撤销月度测试层

搭档左组改为公主／青蛙／和摸伐，右组罗密欧／与／朱丽叶；原蓝色主公改名和摸伐。公主与“与”使用作者提供素材，经内置 imagegen 抠除背景，RGBA 校验通过；34px contain 呈现。气泡按实际头像中心和气泡宽度计算 left／tail offset，ResizeObserver 随缩放更新。原 active 两句台词保留；新增 conversations 逐场景数组支持 1/2/3/1/2/3、六 speaker，固定每轮角色绑定，每侧最多一个气泡。候选独立 companion-candidates.json，未自动启用；编辑格式 companion-lines-guide.txt。

Agent 用量五组共用连续水平基线，移除竖线，用间距分组；时间档位移至模式栏右侧，移除 Agent 下拉。默认开启 30d test data 前端叠加层，固定种子生成过去30天360条四角色样本，含输入输出细分、缓存、速度与时长；随所选档位过滤，可点击关闭并记忆选择。仅 Agent 用量卡叠加，真实数据库、模型费用和全局账本不写入随机值。开启时 KPI 含合成数据，按钮明确标记。withPreview 合并完整数据并保持真实输入不可变。

在 LitIsLand/dashboard-six-companions-20261112 隔离完成；源码哈希保护同步。构建与16项定向回归通过；真实App隔离profile检查六档总量、测试层开关恢复、连续基线、顶部控件、窄屏／深色／减少动态、六头像顺序及两气泡尖角对齐。新增入口 lg-dashboard/tests/six-companions-desktop.mjs，旧 stacked-bars-desktop.mjs 转调完整新版。预览 .dsh-dev/ui-previews/dashboard-six-companions-20261112/；回退 .dsh-dev/backups/dashboard-six-companions-20261112/rollback.py（--check）。没有调用文学模型、改作品或真实用量、关闭日常App、提交或推送。刷新或重开加载新版；台词目前需重新构建，不热读 JSON。

## 2026-11-12：Agent 用量五组时间柱图

Tokens 图改为 Summarizer（四角色总和）占左半，Lead／Analysis／Planning／Writing 等分右半。每组 Input 向上、Output 向下；保留 Bencho 原配色、约 7px 细柱、2.5px 圆角和逐段动效。总和决定后端桶容量，小图按宽度合并连续桶，时间范围与用量守恒；560px 以下总和通栏、子组两列。去除底部时间轴，悬停显示完整区间和细分，提示框限制在五组区域内。Agent 下拉筛选指标与底部构成，五组保留完整对照。近 7／14／30 天按滚动整天计算；当天仍从本地午夜起。

LitIsLand/dashboard-five-groups-20261112 隔离修改，哈希保护同步 10 文件；项目构建、15 项定向回归通过。桌面回归以隔离 profile 运行真实 App，检查六档完整总量、五组布局、输入输出方向、细柱、悬停边界／选中、窄屏、减少动态和深色。测试入口 lg-dashboard/tests/stacked-bars-desktop.mjs。预览 .dsh-dev/ui-previews/dashboard-five-groups-20261112/；备份及哈希保护回退脚本 .dsh-dev/backups/dashboard-five-groups-20261112/rollback.py（--check 仅检查）。没有修改作品／用量账本、模型调用、强制关闭日常 App、提交或推送。保存后完整重启加载日期口径和新界面。

## 2026-11-12：故事资料整卡展开与三等分入口

人物／情节／环境初始三等分，统计项等宽居中，移除底部“查看”按钮；整卡原生按钮可点。选中板块以全宽置顶，其余两个保持下方半宽入口；再次点卡头收起，恢复全部阅读范围。详情控件与卡头分开，操作搜索、分页和条目不触发收起。悬停／键盘聚焦使用共享 RAF 小幅弹性扩宽，系统／Claude 主题减少动态、隐藏页面和卸载均处理；使用现有依赖，未复制图片示例或新增图像素材。

先在 LitIsLand/story-card-accordion-20261112 隔离实现，哈希保护同步7个源码／测试文件并构建。隔离及项目各14项定向回归通过；本地真实组件检查375／768／1440宽度无溢出、三等分→全宽＋半宽、Enter／Space切换及焦点保持、详情操作、减少动态与卸载，预览控制台错误0。日常App已加载新版，实际411条资料的人物列表、情节71条、事件详情、环境4条及三入口切换／收起已验证。触屏沿用原生按钮点击与pan-y，未使用触屏硬件实测。没有改数据库、调用模型、提交或推送。

## 2026-11-12：Agent 时间细柱、七天图动效与搭档弹性外框

Agent正式柱图按时间分桶，Input向上／Output向下。柱宽上限148/21px、圆角2.5px、段间2px，使用Bencho Colour配色，Unrecorded保留灰色。移除Classic入口，以当天／滚动近24小时／近7、14、30个自然日／全部六档独立控制Agent卡；保留作品及Agent筛选，其他全局统计仍按原规则。窗口宽度决定桶容量，后端选择可读分钟／小时／天间隔。lg-agent-teams overview增加可选period、buckets与monitoring.timeline，先按完整记录聚合，不使用截断的300条明细；旧from/to调用兼容。缓存、缺失用量、归档排除与账本未改。

Last 7 Days仅增加首次生长、14ms逐列错峰、混色退后及弹簧描边／提示，原Tokens／Cost数值、高度计算、宽度、七天范围、主题橙与#6B8A6F保留。补网格线不拦截指针、隐藏提示在缩窗时复位，避免横向溢出。

四搭档仍共用透明圆角框，按当前可见气泡最大offsetHeight+8测量共享弹簧高度；隐藏回复不预占空间，退场完成后收回仅容纳头像和名字。休止650–1400ms留出收回时间。原台词、两组对话关系、气泡进退场、随机停留保持。

LitIsLand/dashboard-time-motion-20261112隔离构建及35项回归后哈希保护同步19文件；实际项目构建与同35项回归通过。实际App检查六档总量、上下基线、约7px细柱、响应式桶数、Agent选择、悬停／键盘、深色／减少动画和外框完整收放，页面错误0。隔离profile的原生Last7无用量，因此另外用实际usage组件＋合成数据（仅宿主图标替身）验证7组数值／比例、未知费用、橙绿、弹簧悬停、动态更新、窄屏、减少动画；未把合成数据写入账本。测试入口stacked-bars-desktop.mjs、usage-motion-desktop.mjs，后者夹具为usage-motion-fixture.jsx。

预览.dsh-dev/ui-previews/dashboard-time-motion-20261112/；源码与bundle备份及哈希保护回退脚本.dsh-dev/backups/dashboard-time-motion-20261112/rollback.py。日常desktop profile两个插件均链接项目源码，保存后重启加载。未调用模型、修改作品／实际用量、删除文件、提交推送或强制重启日常App。

## 2026-11-12：Bencho 柱图接入实际 Agent 输入／输出

作者确认细线上方Input、下方Output，同一Agent上下对齐。StackedBars直接消费现有pairedTokenBars，保留真实总量、现有构成估算／Unrecorded／缺失用量语义；不采样请求序列、不补造历史。上下仍独立尺度，侧边标注各自最大值；分段圆角、2px间隔、逐列过渡、悬停混色与弹簧虚线框保留，点击Agent显示两侧实线并联动详情。默认Stacked；Classic即时恢复原TokenPairBars，Context／Requests／Duration原图不变。Traffic等示例不进入正式界面；原源码与注释另存StackedBarsDemo.tsx作为不打包参考。

先在LitIsLand/agent-stacked-bars-20261112隔离构建／3项新布局回归及真实App验证，哈希核对后同步8文件；项目构建、11项相关回归、实际App验证通过。逐一比较8个总量与Classic一致，Input均在基线上、Output在下，同Agent x／宽一致，悬停／选择／键盘／空日期范围／390px／深色／减少动画正常，页面错误0。预览.dsh-dev/ui-previews/agent-stacked-bars-20261112/。备份及哈希保护回退脚本.dsh-dev/backups/agent-stacked-bars-20261112/rollback.py；新参考组件和依赖不自动删除。未调用模型、改作品或账本、提交推送或强制重启日常App，保存后重启加载。

## 2026-11-12：Bencho StackedBars 可回退演示

新增 lg-dashboard/src/components/StackedBars.tsx 与隔离CSS，保留作者提供的源注释和MIT版权（2026 Lorenzo Cabra，LICENSE-bencho）；根构建依赖固定framer-motion 14.12.0，仅新增motion-dom、motion-utils、tslib三项传递依赖，旧锁条目不变。ink/slab/font/edge直接映射DSH主题，几何变量保持组件内；容器宽度自适应、键盘查看、系统与Claude主题减少动画已接入。

Agent用量增加Current／Bencho demo切换，默认Current，原有TokenPairBars／AgentBars及用量数据未改。Demo为原始固定种子的Traffic示例（21天／周、每柱4段），明确标注非Agent真实用量；没有把Bounced映射成输出或失败请求，真实数据迁入需另作适配。

先在LitIsLand/stacked-bars-demo-20261112隔离实验，逐文件哈希保护同步10文件，项目构建通过。隔离及实际App验证柱段、悬停描边／提示／混色、Day／Week、键盘、390px、减少动画、返回原图与KPI不变，页面错误0；原用量8项回归通过。测试入口lg-dashboard/tests/stacked-bars-desktop.mjs；预览.dsh-dev/ui-previews/stacked-bars-demo-20261112/。npm普通安装被已有Cordis peer版本冲突阻断；最终使用--legacy-peer-deps，只增加4个锁文件依赖，未升级旧依赖。

完整回退备份与脚本在.dsh-dev/backups/stacked-bars-demo-20261112/rollback.py，--check已通过；执行前校验安装后文件哈希，若出现后续改动则拒绝覆盖。恢复原入口／清单／bundle，不删除新增未引用组件或依赖。界面直接点Current无需源码回退。没有模型调用、作品／用量账本修改、日常App强制重启、提交或推送；保存工作后重启加载。

## 2026-11-12：搭档共同停留缩短与 Dashboard 标题放大

两组搭档共同停留从10–17秒改为随机6–10秒，首句／回复间隔、共享透明框及原生进退场动画不改。Global／Novel 顶部标题统一18px、行高26px。中间留白仅建议按高度显示1–3条最近Agent活动，尚未添加新模块。

先在 LitIsLand/dashboard-timing-title-20261112 隔离修改，哈希核对后备份同步4文件并构建项目。隔离与实际项目各3项对话回归通过；真实App独立profile加载项目插件，验证两种标题在正常及390px宽度均为18px、顶部无横向溢出，页面错误0。预览 .dsh-dev/ui-previews/dashboard-timing-title-20261112/。未调用文学模型、修改作品数据、强制重启日常App或提交推送；保存后重启加载。

## 2026-11-12：故事资料界面对齐新版读取与字段

承接已有 lg.story-data.read.v1／1.1.0 数据结构，仅适配 lg-dashboard 前端。人物列表与详情补阶段／限定范围、候选或确认状态、叙事身份，默认排序明确为全书评级优先，未把阶段身份升级成全书评级。认知显示已登记主题，previous_record 按状态／认知／关系分别命名并保留跳转；相对时间用当前可见事件名称并提供锚点入口。情节内部增加“读者揭示”，接入既有 revelation，保持来源章节顺序、人物陈述与事实的区别；三板块和布局不改。

集中适配器补记录级形状检查，保留未知可选字段；相同查询跨页 data_revision 变化时返回第一页，时间视图以新版 data_revision 重置。概览读取失败清空旧统计，时间服务 warnings 可展开查看。没有新增数据库字段、迁移、自动归并／确认或 Runtime 改动。

先在 LitIsLand/dashboard-data-align-20261112 实验，哈希核对后备份同步13个前端／测试文件；实际项目重新构建。隔离和项目各158项相关Node回归通过。独立真实App加载实际项目插件，验证阶段范围／候选、认知和状态前序链接、相对时间锚点、时间提示、读者揭示8条分页、合成数据库实时追加修订后回到第一页、390px与深色，页面错误0。协议不完整由适配器单元回归覆盖；没有将测试环境无法拦截的响应注入写成桌面验收证据。

只读复核真实样例411条（前20/100章、12条阶段身份、40条读者揭示），三个读取响应及全部分页通过适配器；任务前后data_revision相同。预览 `.dsh-dev/ui-previews/dashboard-data-align-20261112/` 为合成资料，含实际样例的无原文读取回执。本轮未写实际作品、调用文学模型、删除文件、提交推送或强制重启日常App；源码链接已核对，保存工作后重启加载。测试入口为 lg-dashboard/tests/story-alignment-desktop.mjs，配合两个 prepare-* 合成夹具脚本。

## 2026-11-12：beta 日常用量与实验额度分离

作者明确要求 beta App 不受助手实验额度限制。lg-agent-teams 产品 bundle 使用 budgetMode=usage；新请求进入 interactive-usage 计量分区，没有总请求或每成员6次的限制，返回 limit/remaining=null。请求、Token、失败和候选仍记录，来源及作者控制规则保持。旧实验预算和关闭标记不修改、不清空、不重开。

旧 profile 会整段覆盖 config，所以新增 auto 兼容：未指定模式时，具有 profileContext 的安装宿主仅计量，裸程序挂载保持有限模式。实验脚本必须显式 limited 并设置独立 budgetId/requestLimit，尤其使用完整 profile 的实验。日常现有 author-100/requestLimit=100 配置不会再阻止人工测试；lg-execution 的 guardNative 已为 false，未改动其旧实验执行器。

先在 LitIsLand/audits/lg-beta-usage-20261112 隔离修改，相关25项回归通过后逐文件哈希核验同步6个文件；实际项目全部50项通过。实际已安装App CLI的隔离源码及项目源码两个独立profile，故意保留旧 requestLimit=1，均完成15次模拟请求并全部计量、工具错误0。另验证单个成员120次请求及重开后第121次可用，旧关闭实验行不变，有限实验仍按额度拒绝。无真实模型调用、无日常账本写入、无删除或提交推送。已链接项目源码，日常App保存后重启加载，未强制退出用户会话。

配置说明见 [LG Agent 插件](../dsh-plugins/lg-agent-teams/README.md)。后续不得用助手的一轮实验预算限制作者日常使用。

## 2026-11-12：搭档以左右两组互相对话，共用透明外框

作者澄清：主公＋青蛙是左组，罗密欧＋朱丽叶是右组，两组互相接话。组件改为单一共享计时器，firstSide选择首发组，每组最多一个气泡，总计最多两个；原台词、随机先后／延迟／共同停留和原生flight动画保留。四角色共用一个透明圆角外框，内部组无边框无底色。气泡位于组上方，箭头指向本组代表角色，代表随轮次轮换。

先在 LitIsLand/dashboard-group-dialogue-20261112 隔离修改，哈希核对后同步5文件；隔离与项目各5项针对性回归、构建通过。实际项目独立App确认同一问答跨组显示、首句1气泡后回复共2气泡、单个透明框／内部无框、箭头偏差<1px、390px／深色／减少动画恢复，页面错误0。预览 .dsh-dev/ui-previews/dashboard-group-dialogue-20261112。未改台词文件、作品或用量，未调用模型、强制重启日常App、提交或推送；保存后重启加载。

## 2026-11-12：双组独立搭档对话与头像箭头

作者直接编辑的 companion-lines.json 已先备份原文，再按其最新消息整理为有效JSON；逐条核对30条文本（14组有效问答＋1组空白占位），不改措辞。speaker 1/2表示首句／回复，不固定头像。每组独立随机选对话和首发侧，首句淡主题橙、回复淡 #6B8A6F，回复延迟0.8–2.2秒，两句共同停留10–17秒，再使用原有原生flight轨迹反向退场。下一轮短暂随机间隔；同组不立即重复同一对话。隐藏／减少动画时独立暂停并清理计时器。空白占位不播放。

两个圆角淡底框替代顶部单独横线，气泡和头像共用两列布局，尾尖固定居中，短句按文字宽度、长句自动换行。隐藏回复提前占据本轮文字高度，显示时不挤动头像；两组分别计时且可同时显示四个气泡。装饰搭档不发模型请求。

LitIsLand/dashboard-dialogues-20261112 隔离构建及5项专项回归后，哈希核对同步7个文件；项目21项相关回归及构建通过。独立真实App验证两组同时播放、不同先后侧、颜色与共存、回复无高度变化、尾尖中心与头像偏差<1px、圆角框、390px长句／深色／减少动画恢复，页面错误0。预览 .dsh-dev/ui-previews/dashboard-dialogues-20261112；窄屏图片对其中一条DOM文字使用最长原句作布局测试，不写入作品或统计。原台词备份在隔离目录 author-lines-original.txt。日常App未强制退出，保存后重启加载；未调用文学API、改作品／用量账本、提交或推送。

## 2026-11-12：样例资料核对与稳定 Dashboard 读取层

按作者要求重新梳理样例已经有资料的前20章，补原文支持的身份、时序与状态变化；未扩大到21—100章。390条变为411条：新增21条（12阶段身份、4事件、3状态、2认知），98条内容修订，232条仅重绑定已核对的关联版本且原内容不变。71事件、77显式时间关系，仍有2未定位事件与28条未知时间状态。所有411条都是候选，确认数0；没有补造绝对日期、全书评级、未知阵营或永久状态。

安娜的早期档案补姓名，后续引用提议统一到最早稳定ID；旧重复实体和原历史保留，Dashboard显示待核对。修正两条反向先后关系、授课与雨停工的反向因果，以及人物误解和世界事实混淆；衣着前序指向新补的同属性状态，不恢复此前批准移除的跨属性链接。卡尔误以为安娜死亡到认出她的认知链，事件前／后投影已验证。

lg-books新增版本化 story-overview、story-data、story-time 读取封套、JSON Schema 和独立快照导出／校验。Dashboard统一适配器拒绝不兼容或不完整响应；概览显示覆盖、候选／确认、未知项、来源与依赖、重复档案。数据库仍为权威，notes/story-data/CURRENT.json指向不可覆盖的快照；records、timeline和三板块ID索引可以离线重读，reviews保留批次、原因、回执与数据验证。结构和缓存键见 [资料接口说明](story-dashboard-data.md)。本轮不改Runtime、不新增Agent、不删除任何文件。

先在 LitIsLand/audits/story-curation-20261112 副本整理验证，逐文件SHA检查后应用16个源码／测试／文档文件，实际重新构建Dashboard。隔离与实际各165项Node回归全部通过。真实React组件＋真实Cordis作品路由在隔离浏览器加载实际项目与样例，验证20/100章、411候选、阶段身份依据／历史、安娜经历、事件前后、候选过滤、揭露待核对、刷新／重载、390px深色，页面错误0；仅4个宿主图标被替身化，并非完整日常Electron宿主验收。CLI离线读回411条，摘要校验通过。

一致性数据库备份在该LitIsLand目录actual-book-backup；实际核对100个documents、195个document_versions、391条原资料修订及101个正文目录文件均不变，总修订742。来源和关联过期数均0；这不等于语义完整或作者验收。来源原文和整理批次均留在忽略的Projects目录，没有上传。没有外部文学模型请求、提交、推送或重启日常App；保存编辑后重启加载新Backend及客户端。详细验证、批次和回执在样例 notes/story-data/reviews/sample-source-curation-20261112-v1/。

## 2026-11-12：紧凑气泡、固定窗口顶部与 Dashboard 导航

搭档区增加顶部横线，头像34px，气泡区域46px；短句按内容宽度收缩，长句受组宽约束。进入动画采用 dsh-claude-style 的 Message bubble animation「从输入框飞上来」原生预览17帧轨迹，退出反向播放，MIT许可已随包列入；使用主题时长，10–16秒随机停留，退出后立刻接下一句。系统／主题减少动画和不可见暂停保留。companion-lines.json 的 active 为作者原4句，suggested 新增16句待审，不自动启用。

Usage by book 的环图与图例统一主题橙、#6B8A6F及同系辅助色。Global／Novel 使用固定顶部与向下渐变，内容区独立滚动；顶部 data-window-drag 与 Electron drag区域、控件 no-drag 已设置，展开侧栏时移除旧顶部额外留白。Bookshelf 图标注册独立标记，插件内捕获该入口激活以清除上次作品视图；不修改宿主或主题源码。原 lg-brand 工作区作品链接继续使用精确路径匹配，实际侧栏点作品进Novel，点Bookshelf回Global。

先在 LitIsLand/dashboard-chrome-20261112 隔离构建与5项针对性回归，逐文件哈希校验后同步13个源码／测试／许可文件；实际项目18项回归和构建通过。独立真实App验证原生轨迹／反向退出／连续接话、短句宽度、区域高度、两级顶部滚动位置不变与drag/no-drag样式、侧栏往返、390px／深色／减少动画，页面错误0；未模拟原生鼠标拖动窗口。该profile的原生书籍用量为空，颜色修改由代码核对，未写入虚构统计。预览及脚本 .dsh-dev/ui-previews/dashboard-chrome-20261112。未调用文学模型、改作品或账本、强制重启日常App、提交或推送；保存编辑后重启加载。

## 2026-11-12：Dashboard 装饰搭档、预览数据和固定图表字号

左侧四角色小图新增默认开启的 Preview 开关，示例数据只在前端构造并仅用于四个小图；点击关闭恢复真实记录，不写入账本、不改变右侧实际用量。开关为当前组件临时状态，重新打开页面恢复预览。图表通过 SVG 缩放补偿维持标签12px，Tokens及其他模式均适用。

四个底部角色改为纯装饰搭档：主公（蓝）与青蛙（绿）、罗密欧（粉）与朱丽叶（黄）。两组固定在卡片底部，原图由内置 image_gen 分别去除背景，透明PNG保存在 lg-dashboard/src/assets/*-transparent.png，原文件保留；完整提示词和映射见该目录 companions.md。生成式处理可能微调纹理和轮廓。气泡使用作者给定台词，参考 Claude style 的尾部缩放展开与时长／缓动参数；预留区域避免布局跳动，每次6.5秒，间隔约22–30秒轮换。离开可视区域、窗口隐藏或系统／主题减少动态效果时暂停。头像禁止拖拽，角色行与搭档禁止选择，详情 Prompt 仍可复制。

LitIsLand/dashboard-companions-20261112 隔离后哈希核对同步11个源码、测试及资源文件并构建。隔离与项目各14项回归通过；实际App独立profile验证固定字号、Preview不影响统计、两组位置、气泡计时与不变高度、透明头像、390px／深色／两种减少动态效果，页面错误0。预览及验证脚本在 .dsh-dev/ui-previews/dashboard-companions-20261112。未调用文学API，不改作品或实际账本；日常App未强制退出，保存重启加载。未提交推送。

## 2026-11-12：书级故事资料三板块与渐进展开

书级首页移除 New Book Conversation／Library 行、作品选择及 Manage Book／创建表单；保留返回全局与刷新。Novel Dashboard 标题与全局同为20px／28px／500；卡片使用对应 DSH 原生图标，书级蓝色改为 #6B8A6F，原有全局配色和主题橙色保留。

故事资料首页收为人物／情节／环境三个独立入口。人物按有效重要程度排列，进入具体人物后查看简介、性格与侧写、认知、状态、经历、关系；人物经历保留事件前后查询。情节分为具体事件、章节梗概、伏笔与线索、节奏与情绪，并保留已有创作规划／要求。环境分世界设定、地点、情节场景、势力与物品。详情、原文依据、修订及关联资料逐层展开；资料和事件每页8条，章节进度仍每页10章且与左栏等高。

后端仅新增只读筛选 dimension／thread_kind／reader_visibility。揭露须有当前有效且未拒绝的 revelation（about_record 或 reveals 关联），暗示和缺失标记保留待核对；缺少明确“未揭露”字段，不把无记录当成未揭露。节奏目前沿用已有 analysis，暂无爽点／爆发／蓄积明确标签。时间关系保持部分顺序，不把来源章节当成故事时间，不自动串成完整情节弧。作者视图含候选且显式标注；正文截止范围贯穿详情／关联记录，排除候选后关联记录也保持此条件。

先在 LitIsLand/dashboard-sections-20261112 实现验证，逐文件哈希检查无并行冲突，备份后同步17个源码与测试文件，实际项目重新构建 bundle。隔离与项目各146项回归通过；独立已安装 App 加载实际项目源码，验证三个入口、人物六栏目／评级依据、情节8条分页、梗概／线索／节奏筛选、世界揭露依据与正文截止、原生图标、标题／鼠尾草绿、37章10/10/10/7分页、上下边缘0px、390px与深色模式。页面错误0，模型请求0。入口回归为 lg-dashboard/tests/book-layout-desktop.mjs，合成资料准备为 prepare-book-sections.mjs（只允许新 LitIsLand 测试目录）。

预览 `.dsh-dev/ui-previews/dashboard-sections-20261112/` 为合成书稿。日常插件源码链接已确认，未强制退出 App；保存编辑后重启加载。未修改作品／Library／数据库结构，未删除文件、提交或推送。下一阶段继续按作者指定模块细化，不自动扩大开发。

## 2026-11-12：全局 Agent 小图、候选头像与最近任务

四个正式角色行加入每日 Tokens 柱／请求数折线小图，独立归一化比例，悬停读取日期与数量；按可用宽度取所选区间末尾约3–14天。lg-agent-teams 按宿主本地日期对完整已筛选请求聚合，未受300条明细上限影响，含缓存一次计数，缺失用量不伪造。下方使用作者 Downloads/1–4.png 四张原图，暂名检索／审阅／润色／设定，仅候选展示未启用执行。Last 7 Days 使用主题橙色和 #6B8A6F，固定七天统计范围不变。Recent tasks 显示所选日期最近活动会话，运行中优先（含区间外仍在运行的会话），其余时间倒序，保留会话入口。

先在 LitIsLand/dashboard-roster-20261112 隔离实现，原文件哈希核对后同步12个源码／测试／图片文件并构建。隔离与项目各13项针对性回归通过；独立真实App验证四图／头像、宽屏等高及展开详情、390px、深色、主题配色和最近任务标题，页面错误0。预览 .dsh-dev/ui-previews/dashboard-roster-20261112 为隔离合成用量。原图未改像素，深色模式保留白底头像圆框。日常两插件源码链接已核对，未强制重启；保存编辑后重启生效。本轮模型请求0，不改作品、历史账本或预算，未提交推送。

## 2026-11-12：人物评级接入、章节卡对齐和主题色

lg-books 的只读展示投影接入 role_assignment，人物页与时间查询人物选择器按有效全书评级排序，同级参考关联数；可见已确认判断优先，候选明确标注。阶段性／时间未知身份保留范围，冲突不取最高级或最新写入覆盖。卡片可直接打开身份依据。样例书只读聚合仍为390条、0条人物身份记录，67事件中55条时间unknown；结构已支持，不代表资料已补填。本轮不调用模型、不改作品数据库。

Chapter Progress 每页10章，宽屏上下边缘跟随左栏，展开详情在卡片内部滚动，窄屏限制高度；图表及初始章节跳转使用同一分页大小。柱图、环图、进度条和图例的橙色统一为主题色，实测 #d97757。先在 LitIsLand/dashboard-layout-20261112 隔离验证，哈希检查无源码冲突后同步实际项目并重新构建。隔离141项回归通过（其中生成器测试补齐隔离脚本后单独复跑），实际项目完整141项通过；独立真实 App 的37章分页10/10/10/7、展开／左栏变高／深色时边缘偏差0px、评级与依据、既有时间视图及390px均通过。页面错误0，模型请求0。

预览及记录在 `.dsh-dev/ui-previews/dashboard-layout-20261112/`，均为合成书稿。实际项目入口已复验，日常 App 未强制重启；保存编辑后重启加载源码链接。未删除文件、提交或推送。后续整体视觉设计仍按作者逐项讨论推进。

## 2026-11-11：Standard 衍生 LG 四职责预设

按作者最新决定配置 lg、lg-analysis、lg-planning、lg-writing，均为 Standard 衍生的 Native 执行组合；三个成员目前只有限定上下文读取和对应提交，没有需要 PTC 的批处理证据。Creator 不接入，人物侧写 Minimal 后续再做。四份提示词新写在 lg-agent-teams/presets/prompts，未改 DSH AgentLoop，未删除旧 prompts/methods；新预设不附加旧方法草稿。

默认 activation=preset，普通 Standard 不再因工作目录为已登记作品而被文学插件接管。LG 主 Agent 新增 lg_team_source 读取已固定正文，可直接讨论/短改，也可按需派发成员，不强制流水线。成员 spawn 显式指定独立预设，任务记录 preset 和 prompt_hash。保留原生压缩、取消、回报与澄清，工具白名单绑定具体会话；所有成员制品仍是候选，无正式采纳能力。独立选中成员或未绑定作品的 LG 请求在提供商前拒绝，先选 LG 后选作品仍绑定预算；旧账本未改、未重置额度。

隔离与实际项目各45项测试通过；已安装App CLI的两个独立profile加载完整插件集，四个新预设均正常，三成员完成候选、工具错误0，每次15个模拟请求全部计量。真实模型请求0，不能作为文学效果提升证据。日常profile已链接项目源码，未强制重启或改全局默认；保存重启后在作品新会话选择「LG 主 Agent」。旧有内容会话遵守原生切换限制，历史制品仍可在Dashboard查看。

配置与提示词入口见 [插件说明](../dsh-plugins/lg-agent-teams/README.md)。同步前逐文件哈希检查并备份，仅同步13个插件文件及说明；实验与备份在 LitIsLand/audits/lg-presets-20261111。未动作品、Library、正式数据，未提交或推送。下一步应做同模型、同输入的 Standard/LG 对照，再判断是否有必要委派；没有自动启动新付费实验。

## 2026-11-11：目录卡片收为工具栏

Writing folder & library 改为标题和右侧 Books/Library 两个目录块及 Set folders 同行；只显示末级文件夹名，title保留完整路径。删除 Folder status 列表及全局顶部 Manage books 入口，空作品提示不再引用已移除入口。390px排为两行；设置窗口依旧预填完整路径，真实配置未改。隔离及项目构建、独立App单行高度/目录名/路径title/设置打开取消/无状态和管理入口/390px检查通过。预览 `.dsh-dev/ui-previews/folder-toolbar-20261111/`。无模型调用，日常App未重启。

## 2026-11-11：用量图例名称渐隐

图例名称拆为独立可收缩元素，百分比保持同一行不收缩。ResizeObserver仅在名称溢出时开启末尾12px渐隐，宽度恢复后移除mask；title保留全名。只改team-usage.jsx/team-panel.css。隔离与实际项目构建、独立App窄宽度渐隐/百分比同行/宽度恢复/390px验证通过，预览在 `.dsh-dev/ui-previews/agent-label-fade-20261111/`。零模型调用，日常App未重启。

## 2026-11-11：手动归档旧 Unrecorded 实验统计

作者要求大幅减少旧实验 Unrecorded 占比。新增独立 dashboard_archives 表，只在 TeamStore.overview 统计查询中排除明确归档ID；预算、请求快照、原始会话和任务不删除不重写。已在日常账本归档 author-100-20261111 中100条无context及outputChars的旧记录，最新7条保留。实际项目服务查询：7次请求、9913已知Tokens，四角色已知用量的unknownInput/unknownOutput均0；其中1次无usage的失败仍保留，不补造用量。原预算used=100/limit=100，仍不能继续使用。

先隔离回归再同步项目，存储/原生循环12项通过。归档前SQLite备份及结果位于 LitIsLand/audits/dashboard-archive-20261111；107条原始请求JSON与closures归档前后逐字一致，integrity_check=ok。可恢复归档，未删除会话或作品；无模型调用。日常App未重启，保存后重启加载新统计查询。

## 2026-11-11：Agent 图表精简与真实采集验证

图表采用英文轻量标签，移除柱顶数值、入/出字样和轴标题；保留数值刻度及独立双轴，解释放在 tooltip。删除监控卡底部常驻计量说明及采集明细入口，原始采集数据保留。构建、19项相关回归、独立实际App英文/无诊断区/等高/390px验证通过。

作者新授权跑四角色验证。独立预算 dashboard-capture-20261111 上限20：完整协作发出5次，分析第二次因 MALFORMED_RESPONSE 失败、没有自动继续三成员链路。补充预算 dashboard-capture-supplement-20261111 上限2，规划、创作各一次真实短请求（使用角色Prompt及产品llm计量hook，并非完整成员工作流）。合计7次、6次完整usage，已知输入8745/输出1168，共9913 Tokens；四角色均有输入/输出构成，不能据此声称完整协作通过。两预算已关闭，不重跑。

真实请求、来源、任务及会话映射合并到日常任务账本，原author-100账本100条逐字核对不变，合并前有SQLite备份，integrity_check=ok。新请求对应隔离作品，不改正式正文。新预览 `.dsh-dev/ui-previews/agent-clean-real-20261111/` 是仅本次真实数据（页面测试过滤），不是合成样例；日常全量仍包含旧100条缺采集历史，合计107条。日常App未退出，保存后重启加载。私有驱动与结果在本机 LitIsLand Python环境 audits/lg-agent-teams-20261111 下，凭据未输出，未提交推送。

## 2026-11-11：Agent 双柱用量与卡片对齐

宽屏两张文学 Agent 卡片等高，展开各角色及 Prompt 时保持上下边缘对齐；窄屏上下排列。Token 用量由每角色单柱改为输入、输出并排双柱，左轴为输入、右轴为输出；柱高和总数仍取 provider 记录，输出可独立辨识。移除独立输入/输出构成标签，构成直接显示在双柱与下方明细；加粗角色标签、加高角色色条，悬停虚线、选中实线，支持键盘。其他模式保留相同选中交互。

输入分段按同一请求的 dsh-context 上下文估算比例分配，输出分段按同一请求已采集的输出字符比例分配；颜色为可视化估算，不是提供商报告的分类 Token。未采集的已知实际用量保留灰色，缺实际 usage 不计入柱高；覆盖率按有实际用量的请求说明。四角色全区间聚合不受最近300条明细上限影响；旧宿主无构成时回退灰色，不改历史账本。

LitIsLand 隔离与项目相关回归48项通过、Dashboard 构建通过。实际项目源码独立 App 验证四角色展开对齐、双柱、悬停/选中/键盘、角色筛选、旧接口、空日期、390px与深色，页面错误为零；预览 `.dsh-dev/ui-previews/agent-paired-bars-20261111/` 为44条合成请求。未调用文学模型或改变真实额度、作品/Library；日常 App 未重启，保存后重启加载。未提交或推送。

## 2026-11-11：Agent A/B/C 文学效果小实验

两道校准题＋两道冻结新题、A/B/C各一次已运行；固定DSH DeepSeek账号与原生循环，A直接创作修订、B同会话分阶段、C三个成员交接。仅固定宿主调度，不包含主Agent自由路由。独立新额度96次实际用了41次：段落编号驱动缺陷试运行8次（保留且排除效果比较）＋有效对照33次，未重置旧100次账本，也未并入日常Dashboard。4次缺usage保留未知和预留；无自动重抽、HTTP重试或付费裁判。

有效对照A交付4/4，B与C各2/4；新题B两次均因工具JSON非法未交付，C一份JSON失败、一份交付。因此没有新题B/C成功配对，无法估计正文质量差异，不能宣称C优于B或将集群设为默认。助手匿名顺序审读发现状态/命令矛盾及分析认知归属错误；作者独立评阅尚未进行。下一步建议先验证结构化输出的失败恢复与语义核对，再作新题配对实验，尚未改产品策略。

报告及数值见 [A/B/C实验](../experiments/agent-teams-abc/REPORT.md)。私有原文、完整候选、揭组前评分、请求与账本在LitIsLand的 `audits/lg-agent-abc-20261111/`；`reports/README.md`为作者匿名评阅入口。4项离线原生循环/预算回归通过，冻结文件一致、SQLite完整、请求全部结算。仅实验代码及报告交付；未改正文、故事资料、Library或正式插件，未提交推送。剩余55次未用于新优化实验。

## 2026-11-11：故事时间与人物历程 1.1

本批扩展现有 lg-books／lg-context／lg-dashboard／lg-workbench／lg-agent-teams，不修改 DSH Runtime。冻结旧 1.0 契约并兼容读取；1.1 新增人物重要程度与叙事身份、时间轴范围／相对偏移、同时／重叠、同属性状态链及认知主题。正文阅读顺序、故事发生顺序、编辑修订时间分开。查询以偏序和事件前后为边界，保留未知、冲突及来源证据；人物上下文只注入已确认、来源有效且时间适用的本人认知。Teams 仅投影原先允许进入任务的资料，不借投影扩大信息范围。

先在 LitIsLand 隔离实现，隔离和实际项目各 149 项 Node 回归及 7 项 Python 离线回归通过，Dashboard／Workbench 构建通过。Python 测试覆盖提取脚本的新版本、坐标／偏移转换和矛盾输入拒绝，不发模型或网络请求。隔离及实际源码的浏览器验证使用真实 React 组件与 Cordis 资料／上下文接口、合成书稿，覆盖视图、候选筛选、证据、事件前后查询、390px 和深色，无页面错误；宿主图标为空替身，不冒充完整日常 App 验收。实际书级 CLI 完成备份和显式迁移，查询及 SQLite 完整性检查通过。同步前核对源码哈希；两个有并发更新的 client.js 从当前源码重新构建，没有覆盖其他源码改动。

样例书 390 条资料保留。作者明确批准修复衣着状态指向拘束状态的前序后，仅追加一条候选，原 390 条修订逐项一致，现为 391 条修订；正文及所有正文版本不变。契约元数据迁移到 1.1，不补造时间、人物身份或确认状态。候选视图有 67 个事件，其中 46 个未定位；正式视图无事件，需作者审阅候选。另两书只读兼容检查通过，未创建资料表。修复前与迁移前均已保留一致性备份。

当前查询限制 5000 条资料／500 个事件；状态上的 offset 仍返回不确定，前序不会自动关闭旧状态有效期。完整职责、边界与离线迁移命令见 [1.1 说明](story-time-v1.1.md)。私有验证、源码备份和数据库备份位于本机 LitIsLand 的 `audits/story-time-20261111/`，不上传作品内容。零模型调用、未删除文件、未提交或推送；日常 App 未强制重启，保存后重启加载。

## 2026-11-11：Agent 请求上下文采集补全

lg-agent-teams 复用固定 dsh-context 0.82.1 的估算纯函数，构建时打成独立 context-pricing.js；安装后无 sibling 插件依赖，已携带许可与 NOTICE。每次文学请求新增 system/schema/user/injected/skill/assistant/tool 上下文估算与项数、限长工具/Skill 名称，以及原生 Turn/Step；辅助请求不继承上一次步骤。工具名称单独到达时也被采集，不保存 Prompt 或回复原文。采集初始化在额度预留之前，避免初始化异常占用额度。

Actual 输入包含未缓存输入、缓存读与缓存写且只加一次；Output 使用 provider 实际值；缓存命中率只用已测请求的 cacheRead/对应输入，写入不算命中。分类值标 ≈，不强行对齐实际账单。历史缺快照不补造。所选时间/作品内仍固定四 Agent 聚合，新增上下文模式与折叠请求明细；明细最近300条且分页，全量汇总不受此限制。保留字符和流阶段视图。

先隔离再同步项目；两插件构建、44项相关回归、修改初始化顺序后的原生循环复验通过。实际项目源码在独立 App 验证上下文、覆盖率、回合/步骤、缓存读写、工具/Skill名称、角色筛选、历史缺失、390px与深色，页面错误为零。预览 `.dsh-dev/ui-previews/agent-context-capture-20261111/` 使用44条合成请求，其中4条有新快照，非真实账单。未调用文学模型、未改真实100次额度或作品/Library；日常App未重启，保存后重启加载。未提交或推送。

## 2026-11-11：故事资料标题、分层和分页整理

故事资料每页 8 条、一次展开一条；分析用已有摘要作具体标题，重复内容以稳定序号区分，原始标题和修订不改写。全部及非实体类按来源章节／场景／段落排列并分组；实体按人物、势力、地点、物品、概念分层，同类按范围内关联记录数排序。增加实体类别、正文／名称排序，切换筛选重置页码，未知来源置后。明确关联数量不等于文学重要性、正文顺序不等于故事时间；补充场景证据归属章节的只读定位。

v1 缺少重要等级、主配角身份和完整可比较的故事时间轴。现有字段可用于具体标题、稳定实体 ID、证据位置及部分 before 关系；未来字段需先升级契约，不能直接让模型在 v1 中添加。完整排序口径和 Agent 字段建议见 [资料使用说明](story-data-operations.md)。本次无数据库迁移、作品改写、模型请求或额度使用。

先在 LitIsLand/dashboard-materials-20261111 实验，再同步 lg-books 与 lg-dashboard。隔离及项目各 112 项相关 Node 回归通过；项目构建和独立真实 App 入口验证 8 条分页、标题、章节分组、实体排序、键盘／单条展开、历史、空筛选、页码重置、章节范围、390px 和深色，页面错误为零。使用合成书稿，不把合成数据解释成真实文学分析结果。预览及验证记录在 `.dsh-dev/ui-previews/story-data-layout-20261111/`；实际日常 App 未重启，保存编辑后重启加载源码链接。同步时发现 Team 模块及构建产物有并发更新，保留该源码，仅复制无冲突文件后在实际项目重新构建。未提交或推送。


## 2026-11-11：Agent 用量改为区间角色聚合

按作者纠正，右侧不再画逐请求趋势。team-usage.jsx 固定主/分析/规划/创作四柱，直接使用所选日期与作品的 roles 汇总（兼容旧接口），与 series、300条上限无关。Token模式输入+输出堆叠；输入构成展示Prompt/工具定义/用户消息/历史回答/工具结果/注入内容等字符数；输出构成展示回答/推理/工具参数字符数；另有请求状态及耗时构成。环图同单位比较四角色；点击柱子/环图/下拉选择角色更新指标与下方构成，保留四柱供比较。Prompt属于输入子集，不与全输入重复相加，也不按字符比例推算精确Token。缺计量显示未知或部分覆盖，不当作零用量。

仅改 lg-dashboard 前端，未改后端账本或额度，无模型调用。隔离7项/项目18项回归、构建通过。项目源码独立App验证四柱值、角色选择、全部模式、390px、空日期，以及移除monitoring模拟旧接口仍显示相同Token总量。预览 `.dsh-dev/ui-previews/agent-totals-20261111/` 使用此前隔离40条合成记录，非真实账单；脚本依赖LitIsLand测试profile。未退出日常App，重启后加载。


## 2026-11-11：主 Agent 固定进入左侧列表

客户端 agentCatalog 兼容旧宿主只返回三成员的目录，主 Agent 固定第一位且去重，优先展示真实职责；未取得 Prompt 时明确提示重启，不补造。隔离与项目两项列表回归及单插件构建通过，未退出日常 App。

## 2026-11-11：文学 Agent 头像与监控 Dashboard

本轮只增强 lg-dashboard/team-panel 与 lg-agent-teams 的本地计量，不修改 Prompt、执行策略或真实预算。四张 Downloads 原图用 imagegen 去背景，保留原文件；透明 PNG 已纳入 lg-dashboard/src/assets，并按 alpha 主体边界用 CSS 统一显示比例。主 Agent 现在与分析/规划/创作一起显示，可展开实际职责 Prompt。

模块宽屏按1:2，900px以下上下布局，监控内部520px以下环图/趋势换行，390px已验证。监控有角色Token/请求占比、流阶段耗时环图、输入/输出堆叠趋势与请求耗时线、角色筛选、每32请求翻页、单请求选择、缓存占比、输出速度及语句构成。语句构成按Unicode字符计数（工具定义含JSON结构），不是计费Token。流阶段观测含TTFT/推理/回答/工具参数/其他等待；不包含工具实际执行。历史缺数据标未分段/未采集，速度只取完整匹配的成功样本。全量汇总不受最近300条趋势返回上限影响，超限显示说明。

服务新增只含数字和请求路由/状态的monitoring，不持久化Prompt/回复原文。概览只读，保留既有roles响应及额度；UI降级兼容旧宿主。新增4项计量测试，加原生循环、预算、存储和注册共26项隔离/项目回归通过。实际项目源码在独立App验证头像、Prompt、1:2、筛选、逐请求、耗时未知、空日期、390px和深色。预览在 `.dsh-dev/ui-previews/agent-monitor-20261111/`，图表使用隔离合成40条记录，非真实账单。脚本依赖原LitIsLand测试profile。未改真实作品/Library/100次预算账本，未启动文学模型请求；本轮有4次imagegen素材编辑。未退出日常App，保存编辑并重启加载两插件的新版本。无提交/推送。


## 2026-11-11：三职责协作初版与日常 App 验证完成

已安装到日常 LiteraryGiant App（现共 24 个插件），并实际点击验证三职责 Prompt／方法草稿、角色用量和完整候选；样例书 390 条资料中的人物、认知与情节梗概可展开。主项目 34 项相关回归、侧栏 133 项针对性测试及构建通过。真实请求最终 100/100（隔离实验 93＋日常验证 7），无剩余额度；v2.1 一个三职责案例交付 640 汉字。协作机制可运行，文学质量优势尚未证明。

复用 DSH 原生 AgentLoop/startActivation 与自动成员回报；主 Agent 按需委派分析／规划／创作，成员只拿冻结章节及获准工具，产物保持候选。分析候选尚未自动写入 13 类故事资料，侧写扮演与正式采用不属于本版。Prompt 和可选方法草稿可审查，方法未注册成 DSH Skill。

日常安装使用应用自带 CLI、原 profile 和 DeepSeek 账号。93 次隔离账本一致性备份转入 daily profile，原实验额度关闭，预算 ID 未改变。实际新会话《第1章罗兰认知差异分析》完成一名分析成员委派、证据核验、自动回报及主 Agent 展示；新增 7 次含 1 次标题请求。最终角色请求为主 Agent 55、分析 20、规划 17、创作 8；两次早期失败缺 Token，用量图明示。100 次额度已耗尽，不得重置或继续调用。

实际点击发现旧 Tasks 面板假定 agentTeam 投影有 members，现按宿主 task-only 投影处理，成员仍走 subagentCatalog；隔离 133 项回归与构建通过，日常 App 重开后主从图可见。主 Agent 在最后报告中错报请求数并回避引文数量差异，保留原始输出；已补账本快照与报告约束，免费回归通过，未超额度重新验证模型行为。

主 Dashboard 两模块及候选全文可见；样例书故事资料中安娜档案和情节梗概已实际展开。未删除文件、提交或推送；作品正文与 Library 不变。私有安装备份、实验日志保留在 LitIsLand/audits/lg-agent-teams-20261111。详情见 [实验与交付状态](../experiments/agent-teams-v1/README.md)。

## 2026-11-11：书级数据契约、前 20 章候选与 Dashboard

先完成并冻结契约，再在 LitIsLand 隔离副本提取样例书前 20 章；13 类结构新增到现有 lg-books，lg-dashboard 使用原 Context 风格展示。实际样例书共 390 条 candidate，规划与作者要求为空，正文及全部旧表摘要不变。106 项相关 Node 回归、3 项离线费用／恢复测试、构建与真实 DSH 网页入口通过；分页、第 20 章来源、历史和 390px／深色均已验证。桌面 profile 两插件仍链接本仓库，重启日常 App 生效，本轮未重启它或打包 DMG。

34 份模型响应加一次网络失败；已知用量峰值估算 7.053543 CNY，失败预留 0.423012 CNY，总上界 7.476555 CNY，低于本轮授权 10 CNY，调用已结束。第 1/2/3/19 章有留痕的人工修正，不能声称自动稳定提取。实体重复、获知方式和侧写 basis 等问题仍待语义复核；跨章归并、完整角色投影、作者文学验收和 AgentTeams 插件未做。独立脚本用量未并入 DSH 会话用量图。

见 [契约](story-data-contract-v1.md)、[复现](story-data-operations.md)、[实验与限制](story-data-experiment-20261111.md)。原始档案在样例书 `.literarygiant/experiments/story-data-20261111/`；界面预览在 `.dsh-dev/ui-previews/story-data-20261111/`。代码未提交／推送，旧工作树和 LiteraryAgent 改动保留。

## 2026-11-08：Dashboard 与侧栏适配拆分、目录卡片收紧

workspace 的原生树仍由 DSH ui-workspace 管理；lg-brand 承接侧栏样式、作品名称点击和右键入口，通过可选 Cordis 注入调用 literaryDashboard.openBook(path)。lg-dashboard 客户端不再注册 workspace 监听、侧栏 CSS 或菜单，只提供页面与打开服务。旧 workspace-navigation.js 保留未被 Dashboard 打包的兼容转出；旧 CSS 仅保留迁移说明，未删除文件。侧栏外观仍适配 dsh-claude-style 的 DOM 标记；Dashboard 自有 lgd/lgs 类名，读取 DSH 公共主题变量，不承诺能抵御任何第三方全局 CSS。未改 DSH 或 Claude 插件源码。

「＋」从字体字符改为居中的12px SVG mask。Writing folder & library 改为两行目录，移除常驻解释和大错误框，索引与逐项错误合并到折叠目录状态，常驻显示待检查数量；根级加载错误仍直接展示。目录与数据内容未改。

隔离和项目两插件构建、13项注册/导航回归通过；项目源码独立 App 验证加号中心偏差0px、卡片收起高134px、诊断展开、书名跳转/折叠/键盘/新建会话/菜单。测试通过浏览器内临时响应加入两条明确标记 Synthetic 的诊断，未写磁盘配置或作品。证据 `.dsh-dev/ui-previews/sidebar-folder-20261108/`，脚本依赖 LitIsLand 原测试目录。未重启日常 App，零模型调用。


## 2026-11-08：侧栏作品入口与对话层级

lg-dashboard 新增 workspace-navigation.js 与 workspace-sidebar.css。已登记且有效作品按 workspace.path 精确匹配，点击名称／键盘 Enter、空格打开单书 Dashboard，并在折叠时展开；箭头保留原生折叠，非作品 workspace 保留原行为。复用 literaryDashboard 服务，不改 DSH 上游。LG 样式在 Claude 主题下将 workspace 设为淡色12px分组、常驻「＋」，对话13px缩进和空闲空心圆，保留原生菜单、状态及会话入口。由于宿主没有 workspace 标题点击扩展点，使用可清理的捕获监听与 DOM 标记适配；升级 workspace DOM 时需复验。

先在 LitIsLand 验证后同步项目。单插件构建、13项客户端/导航回归通过；项目源码启动的独立 App 验证书名跳转、重复点击不折叠、箭头、键盘、切换作品、新建对话、会话点击和右键菜单。截图在 `.dsh-dev/ui-previews/workspace-sidebar-20261108/`；其中桌面脚本原运行目录为 LitIsLand 的 bookshelf-loading-20261108，依赖其合成 profile。未退出或重载日常 App，保存编辑重启后加载。零模型调用。


## 2026-11-08：修正为两个独立目录

作者明确 Books 和 Library 要分别选择。已改为 booksDirectory / libraryDirectory 两项配置、两个原生选择按钮，可位于不同位置；直接加载所选文件夹，不自动追加或创建子目录。旧 rootDirectory 仅只读兼容，保存后清空旧字段；既有数据不移动、不删除。五项 Host 回归、客户端注册及桌面实际选择/仅更换 Library/共享检索验证通过，零模型调用。本次仅更新 lg-books 与 lg-dashboard 插件，不修改或重新打包桌面外壳。原 /Applications/LiteraryGiant.app 的插件宿主已重载，并在真实 UI 确认 Choose Books folder / Choose Library folder 两个独立选择器。保留作者当前路径预填，未替作者选择新目录。项目六项针对性回归通过。

## 2026-11-08：Dashboard 紧凑布局与拖动区域

按作者要求将摘要改为半屏三列四行（8项+4空位），右侧七天图/作品占比上下排列；932px面板宽度转单栏，640px转两列摘要并隐藏空位。Activity使用正方形格和主题橙色阶；API图高88px并移到三张调用卡之后，移除常驻技术说明，服务目录/统计说明改为折叠。全局和单书页顶端空白带、标题栏加入原生data-window-drag，交互控件保留no-drag。构建与客户端注册通过；独立项目App验证格子等宽高、指标基线、12格、低优先级API顺序、88px图高、390px容器布局和拖动区域计算样式/按钮no-drag，原日期独立性检查仍通过。未实际用系统鼠标拖动窗口，未退出日常App。预览在 `.dsh-dev/ui-previews/dashboard-compact-20261108/`；零模型调用。

## 2026-11-08：API 统计与 Dashboard 时间范围

顶部日期筛选控制 Tokens/API区间费用、作品占比和 API/Agent/Skill/Tool；Last 7 Days 固定到今天，不随日期或作品筛选变化。Activity 全局53周热力图独立于筛选，按历史向前翻页，跨页共享强度尺度，点击某天切换顶部范围。八项摘要统一数值和底部说明位置。API 卡按 provider/model 堆叠每日用量，提供占比、输入/输出、请求、估算费用、tok/s、TTFT和样本数。服务目录只返回ID/名称，不探测模型端点；自建路由未知价格显示 —。混合模型日请求不能拆分时显示 —；速度仅采集完整落在所选区间的单模型会话，不能把部分或混合会话累计时长归错模型。沿用 Context 覆盖范围，旧文学账本尚未合入。

隔离/项目构建与9项Dashboard回归通过；项目App入口验证日期独立性、热力图选择、速度切换、目录白名单、摘要对齐、390px和深色主题。另以明确标记的云端/vLLM合成记录验证图表；生产源码已恢复真实数据源。零模型调用，日常App未退出。预览及脚本在 `.dsh-dev/ui-previews/dashboard-analytics-20261108/`，synthetic前缀为合成图。

## 2026-11-08：Books / Library 创作目录加载

已将加载实现同步到原项目：lg-books 保存 rootDirectory，浅层发现 Books 下的 LG 格式作品，并通过原生 workspaceRegistry 去重登记；lg-library 使用同根 Library，保留原索引格式；lg-dashboard 首次选择目录，书架/单书加载、workspace 右键跳转、本书新对话和 Books/书名新建均已接入。未知目录只报错，不自动转换或移动。旧 projects 保留。启动和书架刷新重新发现作品，尚未加入磁盘实时监听。

DSH 对话仍在原 home 持久化，按书籍 workspace/cwd 关联；只复制 Books 不会携带完整聊天记录。本批未改变此存储机制。

桌面本地优先开关仅改 main.ts 的三处 needsWelcome 调用及 welcome-api.ts 的可选参数；账号与模型设置保留。隔离欢迎测试、桌面编译、项目八项针对性回归、Host/Client aggregate 检查通过；使用待更新 App + 原项目插件在无账号/密钥的新 profile 验证根目录加载、两本书、共享 Library 检索、本书新对话、workspace 菜单和新建书，重启恢复亦通过。零模型调用。预览见 .dsh-dev/ui-previews/bookshelf-loading-20261108/。

原 App 更新候选位于 LitIsLand 的 bookshelf-loading-20261108/app-update/LiteraryGiant.app；27,454 个归档条目比对仅 lib/main.js 有变化，保持原版本、名称、图标与 bundle id，已重建归档完整性并通过 ad-hoc 签名。作者确认保存后，已正常退出并更新同一个 /Applications/LiteraryGiant.app，原应用备份于 .dsh-dev/app-backups/20261108-164414/LiteraryGiant.app。更新后的签名复核通过；已重新打开，并从真实 UI 看到作者选择的根目录、Books / Library 状态和原登记作品。旧聊天仍在侧栏。本批未代作者选择或移动作品目录。

## 2026-11-08：侧栏背景和行间距修复

对比导入基线，DSH SidebarRoot.module.css 和 Claude sidebar.css 均未被 LG 改写。根因是 Claude 内按钮的 6px margin 被原生绘制背景的 panel-entry 包含，背景高34px而按钮高28px；旧 LG 规则只处理选中背景，漏掉几何及深色悬停。lg-brand 改为所有内按钮透明、行间距放到外层（普通6px/紧凑2px/折叠0），同步圆角、固定按钮顶部及文字避让。独立 App 实测四种明暗/密度模式、悬停、键盘焦点、实际折叠/展开、固定按钮边界通过。预览与前后尺寸记录在 `.dsh-dev/ui-previews/sidebar-geometry-20261108/`。日常 App 未重启。

## 2026-11-08：Dashboard 模板细节修正

按作者截图去除 Bookshelf overview 外框，将八项摘要改为 Context 风格的独立居中统计卡；对齐字号、间距，使用 DSH 原生分类图标。用量图从 dsh-context overviewUsage 派生，保留双轴蓝绿柱、每日标签与图例，适配所选日期范围。lg-brand 增加 Claude 侧栏兼容规则，消除选中外容器与内按钮背景叠加，未改上游主题。隔离合成用量图、项目入口、侧栏计算样式、单书与待审跳转、390px/90天布局和深色主题验证通过，五项针对性回归通过；零模型调用。预览在 `.dsh-dev/ui-previews/dashboard-polish-20261108/`，synthetic-usage.png 明确为合成图表数据。日常 App 未退出，下次重载源码链接生效。

## 2026-11-08：全局 Dashboard 首版

按作者确认布局新增全局页面：八项摘要、等宽每日趋势与作品占比、通栏作品进度、待审与运行任务双栏、Agent / Skill / Tool 三卡。小说控制台默认进入全局页面，保留单书入口和精确待审章节跳转。复用固定 dsh-context 聚合代码；日期筛选、搜索、排序与作品筛选可用。价格采用离线固定快照，未新增价格联网行为或模型调用。

当前数据范围为已登记作品和 DSH 已记录会话；旧文学执行账本、不可变历史作品归属、阶段编辑、新增采用历史、统一失败任务与工具失败/耗时尚未接入，界面已标注缺口。不能把该估算当成完整账单。未修改真实作品、Library、旧 Core，也未重启作者日常 App。日常源码链接下次重载生效。

隔离副本和项目的构建、三项适配回归、客户端注册检查，以及项目入口的日期切换、搜索、单书/待审跳转、390px 窄栏及深色主题通过。预览在 `.dsh-dev/ui-previews/global-dashboard-20261108/`。仅完成本次 UI 范围，不继续旧自动迁移目标。

## 2026-11-08：Dashboard 界面第一版

作者已清除旧全量自动目标。本次只按 dsh-context 的 UI 重做 lg-dashboard：紧凑卡片、双栏、字数与章节图表、可展开章节、次级作品管理。源码与客户端已同步，现有日常源码链接重载后生效。作品服务和采用规则不变；合成作品的项目入口验证了展开、搜索、筛选、柱形定位以及中英文、窄栏和深色主题。本批没有模型调用。截图在 `.dsh-dev/ui-previews/dashboard-20261108/`；视觉与模块职责继续由作者评议，不自动继续旧迁移目标。

## 当前交付（2026-11-07 收尾）

先看 [交付与体验](dsh-delivery-20261107.md)。日常 App 已经作者确认退出，补齐七个插件并重启验证，23 个插件全部运行。文学执行器使用 GLM-4.5-Air、原累计 ¥10 上限和迁入 LG home 的账本；新账本为后续费用唯一依据，勿继续使用 LitIsLand 的历史副本。旧章节候选冷启动采用与报告发布已通过。318 项回归、17 包 207 文件一致。本轮零新增付费调用。

本阶段按作者要求收尾，接下来由作者体验后共同梳理和细化。下面较早的阶段记录保留作历史，其中“日常 16 个链接”“待补装”已由上述结果取代。完整旧功能等价迁移尚未完成，不自动扩展新功能或继续付费实验。


## 2026-11-07：DSH 插件化体验环境

作者当前优先推进基于 DSH 的 LiteraryGiant：先体验并学习现有插件，再逐步接入自己的文学 core、Library 与执行策略。已编译并安装 `/Applications/LiteraryGiant.app`，使用作者指定头像、独立数据目录，五个指定插件已启用并在界面验证运行。

编辑台已接入作者保存当前正文和采用候选后的章节文件自动同步。正文先提交，冲突保留外部文件，文件错误可冷启动后重试原收据。修改历史版本先另存为候选。故事规划已接入章节结构和场景归属变更的文件同步，跨章移动分别记录两章的结果。规划历史支持冷启动后重试单章。开启原生预算时，只有该执行器已预留的那次文学请求免于重复登记。同名外部请求计入原生会话额度。整章工作流可冻结逐字规则，并对所选失败项直接改稿。最新一次真实样本保住了精确结尾，99 个汉字仍低于要求的 140。章节质量报告已迁入 lg-review，编辑台可查看整章统计、章末引文和作者处理历史。四份合成章与旧版六项指标及提示类别逐项一致。DSH 原生插件详情页现可修改文学专家配置，已通过桌面保存、冷启动及 Web 双页面写入冲突验证。已修复故事记忆和资料分析面板的执行请求丢失；预览、执行、取消、冷启动和作者采用均做了桌面验证。控制台已接入逐章待审正文清单及编辑台精确版本跳转。新版候选采用已接入作品既有监督策略、五类报告和具名冲突裁决；编辑台预览与实际提交均核对。采用后已接入章节分析发布，在「章节文件」可重试尚未完成的类别。编辑台可按本书监督策略补齐缺少或来源已变化的报告。五类候选报告均通过旧版验证。真实事件专家在合成章中识别出正式设定冲突，原章仍为版本 1。控制台新建作品默认启用五类监督，已有作品可查看类别或手动启用。冷启动、旧版策略兼容和启用前预览过的候选采用均已验证。逐场起草采用前可在工作流内审阅证据或署名裁决，提交时比对最新报告。从工作流进入编辑台后，返回会重新读取原作品和流程。本机缺少执行账本也能打开作品中已保存的流程。原生会话已能查询章节候选监督并提议单类报告，作者在「文学任务」中确认执行、查看引文和冲突、打开对应版本。故事规划可按已选方向起草整章。旧选择变更会拦住旧流程及候选采用。真实双样本的钥匙归属与字数符合要求，地点和叙事视角仍有偏差。整章构思、作者选择、候选、审阅和改稿现可由同一流程记录。旧 RunStore v2 的公开记录可由作者预览导入，再从工作流打开对应正文版本。用旧 Python 生成的合成候选验证了移开源目录后的冷启动和阅读；旧任务执行接续尚待迁移。跨章起草保存每章要求与顺序，并从最近已采用的章节引用结尾；旧来源变更会拦住依赖该版本的候选采用。全套回归为 314 项，17 个包的 206 个文件已核对。独立安装包在本机 .dsh-dev/plugin-packages/20261107-chapter-sequence。[迁移记录](dsh-plugin-migration.md)

控制台的「故事索引」可按需读取人物、人物关系、事件和事件连线。旧版生成的合成书稿已逐字段对照；章正文或候选材料改写后，旧索引条目会退出当前视图。显式重建 `story.json` 时保留原件。已接入当前章节人物弧光与事件报告，支持展开精确引文；设定变化标为待复核，来源变化后旧条目退出。纯方案证据的事件标为计划。无效报告会阻止覆盖原索引。该批回归为 249 项。[迁移与验收](dsh-plugin-migration.md)

章节文件已支持双向同步和旧导入恢复。已提交的旧导入只登记基线，未提交且经核对的改动沿用原操作来源保存。合成书稿实测分别新增 0 和 2 个版本，重复请求与冷启动均通过。隔离和项目各通过 238 项回归，17 个归档已在独立桌面重新安装。旧版外置故事索引仍待迁移。[迁移记录](dsh-plugin-migration.md)

此前的导出批次已离线安装 17 个文学插件包与六个基础链接。新增 lg-export，作者可将正文、设定集、人物、世界观、时间线和伏笔分别下载成 Markdown、TXT 或 Word，18 种组合已实测。上批修复的任务分派面板也已经过冷启动验证。日常 App 有 16 个项目链接，补装其余七个的命令见 [本机桌面验收](dsh-local-app.md)。

作者随后明确要求把 DSH 和五个学习插件纳入 LiteraryGiant 项目，逐步替换原先 Core，再迁移、改进文学逻辑。当前框架源码在本仓库 `dsh/`，五个插件源码在 `dsh-plugins/`；采用固定 commit 的源码快照，不含嵌套 `.git`，来源见 `dsh-plugins/sources.lock.json`。LitIsLand 保留为实验与验证副本，不再是项目源码入口。

本轮变更未提交或推送。现有文学后端与真实作品尚未接入新壳，`LiteraryAgent` 原有未提交工作保留。旧 Core 暂时用于迁移对照，不把“保留旧代码”解释为长期维持双主框架；逐项替换仍须保留作者授权、来源、版本和候选审阅语义。

- [App、固定插件版本与构建验证](dsh-local-app.md)
- [文学模块职责、现有接口与最小接入方案](dsh-module-map.md)
- [LG 自有插件示例](../dsh-plugins/README.md)
- [进行中的全量插件迁移与验证边界](dsh-plugin-migration.md)：作品服务、控制台、编辑台、Agent、执行器、Library 检索、故事记忆、文学上下文和故事规划已开始实现；并非整个旧文学产品迁移完成。模型测试获批累计上限 ¥10，累计预算预留 ¥7.446666；供应商用量按较高档价估算约 ¥0.908486，详见验证记录。

2026-11-07 当前已补原生新建作品、资料版本、规划生成与审阅、单场景起草，以及正文持久化审阅—选择问题—局部改稿。16 个文学与执行策略插件、11 个可执行专家角色，隔离和实际项目完整 216 项回归通过。真实模型仍出现格式及语义问题；反馈改稿已改用正文边界契约，在短合成文本修复了指定矛盾，仍有措辞重复。已补默认关闭的原生请求预算保护，并完成原生 DSH／DSH＋OPS／LG 短任务各三次对照，均精确修订成功；LG 请求输入与附加调用更少，但缓存及入口不同，不能推广成整体速度或质量优势。源码链接 OPS 的重复作用域依赖已用宿主 peer 声明修复并回归。桌面面板验收、跨章编排和完整监督仍待完成；文件工具对照见后续记录。费用见上文，测试宿主已停止。

本批另补记忆专家：从已采纳正文选区提取有精确证据的待审事实，确认仍由作者执行，来源变化阻止采用。真实模型正确提取两个指定事实，但分类口径不一致；重启与重复请求不再收费。完整证据见插件验证记录，Mac 锁屏已重新确认。

另补 Reference Agent 的五类分析卡，以及 lg-workflows 修订—审阅—作者选择问题—再修订流程。分析卡需作者批准才能检索，来源变化或撤回后失效；工作流固定范围和预算，重启不重复付费。十一份归档已在独立 DSH 验证；新工作流、作者偏好及任务工具策略桌面安装待完成；完全退出 App 后可使用应用自带 CLI，不必仅依赖 GUI。整卷分析与完整 Director 调度尚未完成。

作者偏好已迁移为 lg-author：个人默认、本书覆盖/继承、旧文件只读兼容、保存历史及 Agent 实际输入一体化。默认空偏好无额外输入，设置改变会拒绝旧预览；已有候选保留原偏好快照。合成真实调用与无密钥重启通过，完整记录见插件验证文档。

已补真实文件工具对照与默认关闭的 lg-tool-policy：三组各两轮均精确通过，新策略工具数由默认 OPS 的 30 个缩到 6 个，避免替换错误；单一短任务小样本不代表整体性能。累计 87 次账本尝试／86 次带用量请求，预算见上文。源码 CLI 启动器旧名称已修复，已安装 App 和 DMG 未改；详见迁移与开发入口。

已在 lg-review / 编辑台加入免费、版本绑定的正文规则检查；真实旧候选中的长度不足和残留禁词已复现，作品与预算不变。190 项回归通过；词表不能替代文学质量判断，规则暂未持久化，详见迁移记录。

另已迁移六类作品一致性规则并保存版本化报告／作者判断，198 项回归通过。现已建立隔离网页的无头浏览器验收：编辑台免费检查、报告、作者理由与确认、重启读取均点击通过；不再将 Mac 锁屏视为所有网页 UI 验收的阻碍。桌面 App 验收仍未完成，详见最新迁移记录。

修订影响查询已独立为 lg-impact，按文档或版本反查事实、方向、认知、版本、计划和审阅的直接引用。已完成网页点击和纯 Cordis 宿主查询，桌面安装待完成。[迁移与验收](dsh-plugin-migration.md)

lg-workflows 已接入同章 2–6 个已批准空场景的顺序起草。真实浏览器验证跨重启、采用、拒绝和前场引用。两次真实输出均短于目标，已在候选旁展示实际字数。详见[迁移记录](dsh-plugin-migration.md)。

lg-skills 已迁移原 15 项文学方法，验证了真实 DSH 会话斜杠调用、编辑台方法选择、专家输入／候选快照和原生分派参数。格式失败和费用保留在[验证记录](dsh-plugin-validation-20261107.json)。

以下为 2026-10-18 的交接记录；继续工作时以作者的新任务与上述更新为准。

## 接手目标

作者设备为 Mac Studio、M3 Ultra、96GB 内存，本地使用 Codex 开发；当前 Linux 服务器继续承载运行、Library 与模型。沿用两个公开仓库：`ZhiHaOuang/LiteraryGiant` 的 `main` 与 `ZhiHaOuang/LiteraryAgent` 的 `literary-agent`。父仓库提交固定产品子仓库版本。

作者明确选择：代码与脱敏交接文档上传 GitHub；作品、数据库和原始对话另做私有迁移包。基础依赖与服务器 GPU 依赖分开；不借交接进行产品重构、Core 升级或作品整理。

## 当前已知进度

产品版本号仍为 0.3.0。交接前父仓库 HEAD 为 `39a2e9ccd800404f0c43b6c6f608ee6c2a7ffcb3`，产品子仓库 HEAD 为 `3a8b6d8d8d12f5dda5e9662521f37970f8b0a262`；两者都不足以代表当时完整工作状态。子仓库有大量后续实现和测试未提交，本次一并保留。最终基线以 GitHub 上父仓库固定的子模块提交及私有包清单为准。

已实现内容：主 CLI/Extension 使用共享 Literary Backend；Codex/Native 适配；API-only；作者审批与候选/采纳分离；来源、版本、并发和正式方向裁决；会话/阶段恢复；工作流输入输出契约与若干领域上下文投影。Rust TUI 与独立 app_server 已由作者决定保留为兼容入口。

历史路线图记录了 2026-10-16 的 Python 982 项、Extension 单元 55 项/集成 14 项验收。这是历史记录；本次实际执行、跳过与限制单列于 `validation-20261018.json`。工程夹具验证不证明真实长篇文学质量。

本次新环境验收复现了两处同类测试等待问题：创作方向和叙事知识审批测试只等约 1 秒，真实 Native MCP 子进程启动时可能尚未就绪。最小修复仅把两处测试辅助方法改为单调时钟、最长 10 秒等待，保留审批种类、拒绝/接受、撤回与状态不变等原有断言；产品实现没有因这一修复改变。失败记录与修复后回归分别保留。

下一阶段按 `LiteraryAgent/docs/roadmap.md` 的完成边界推进：

1. 文学任务执行模型（R5）：局部润色轻量执行，复杂章节任务具有有界编排与作者可见决定。
2. 完整模型输入的信息可见性约束：世界事实、角色认知、读者知识、作者计划及故事时间/阅读顺序分别处理。
3. 来源变更后的依赖影响传播和重新复核；保留已有作者确认语义。
4. Runtime 的通用委派、预算与覆盖对齐，以及可拆批的产品依赖裁剪；不得默认删除 TUI、搜索、编辑、Shell 或调度机制。
5. 同模型盲评与连续长篇创作实验。真实收益尚待证明。

## 目录与私有状态

GitHub 保存代码、测试、配置模板、脱敏说明和原有占位文件。`Library` 大数据、`models` 权重、`runs`/日志、作品正文、数据库、凭据与会话原文不进入公开提交。

服务器仓库位置为 `/root/private_data/LiteraryGiant`。`Projects` 下已有作品，另有 `LiteraryAgent/Projects` 与根目录/子仓库的 `.literarygiant` 状态；迁移包保存其快照，不能将同名或旧路径的作品自动合并。SQLite 使用备份 API 导出并做完整性检查；不将 WAL/SHM 文件直接当作可移植数据库。

机器配置继续保留在服务器 `.vscode/settings.json`，Git 只保存示例。现有 Linux Runtime 是 `codex-cli 0.154.0`，pin 为 `6b9826e3aa83b1a5947db50f4332cb9c65f1b340`，清单位于 `/opt/conda/envs/LitIsLand/lg-runtime/rust-v0.154.0/runtime.json`。它与本地 Codex 开发工具各自独立。

## 历史审计证据迁移

2026-10-16 清理了约 16GB Cargo 编译缓存和 1.6GB npm 下载缓存，将其余约 14GB 审计资料归档为：

`/root/private_data/image-layer-migration-20261016/LitIsLand-audits.tar`

同目录有 `migration.json` 与 `SHA256SUMS`。旧路线图中 `/opt/conda/envs/LitIsLand/audits/...` 路径是历史位置，目录已经迁出，不是当前代码依赖。按需从归档取证，不把整个归档解压回镜像层，不将大型编译目录提交 Git。

## 私有迁移包

持久化交接目录：`/root/private_data/LiteraryGiant/handoff-private/20261018/`，位于当前项目内，由 `.gitignore` 排除。最终 `private-migration.tar.gz` 包含作品/状态快照、SQLite 一致性备份、可访问的 Codex 可见消息导出、机器路径清单及私有恢复说明。它不包含认证缓存、API 密钥、模型权重或 Library 语料。`MANIFEST.json` 记录导出范围、校验、排除项与最终提交；同目录 SHA-256 文件用于下载核对。

`conversations/codex/` 仅保留 17 份未归档的 VS Code 用户主会话，归档状态以 Codex 会话索引为准。先前按工作目录找到的 67 份还包含 38 份子 Agent 会话、9 份归档会话、2 份 CLI/exec 主会话及 1 份无法在索引中核实的日志；这些额外记录已从交接副本排除，服务器原始日志未修改。

Claude Code 与 Codex 分开：`conversations/claude-code/` 保存 1 份可读取会话的可见文字；另有 6 份目录记录无法读取，清单如实注明，未补全。没有可用的 Claude Code 归档索引，不将这些目录记录视为完整历史。本次网页聊天没有对应本地完整日志，仅保存交接摘要和可见用户原话摘录。历史供按需查阅，无需全部加载到新会话。

另外保留交接前的源码包、两个 Git bundle 和工作树补丁，以便恢复未提交基线。它们留在服务器，不随代码上传。

下载、隔离解压、核对和选择性恢复见 `local-development.md`。保留服务器原数据；不要将私有包直接覆盖到正在运行的目录，也不要用绝对旧路径注册 Mac 作品。

## 给下一位 Codex 的第一条消息

> 请先读取 AGENTS.md、README.md、docs/handoff.md、docs/conversation-context.md、docs/local-development.md，再读取 LiteraryAgent/AGENTS.md、docs/architecture.md 和 docs/roadmap.md。报告当前分支、父/子仓库提交、工作树状态和依赖检查结果。Mac 用于开发，服务器用于正式运行；Library/作品/凭据不在公开 GitHub 中。先确认我本次要做的任务，不自动推进所有路线图，不初始化或覆盖已有作品，不升级固定 Core。私有迁移包可在我指定的位置按需读取。

## 2026-10-22 产品增量交付

原43文件已提交为 `8b1db9e64dc962ad21fd57018d2bc74d79fd113c`（`lg-r5-bounded-20261022`）；认知证据校验为 `a33f4a58fe6ac37ab05a5d88a8c0889bbe434ac9`（`lg-narrative-evidence-20261022`）；获批的115文件连接器精简为 `5fcb8d786901b68d0cf6f54b2204ca424d04ce26`（`lg-extension-trim-20261022`）。包版本仍为0.3.0。三批均已通过既有作者SSH身份推送至产品 `review-delivery-20261022` 分支与对应标签；先前HTTPS选错账号的403已解决。父仓库同名交付分支固定最新产品提交，版本、bundle与复核方式见 [本批交付](delivery-20261022.md)。两仓原主线分支未改动。

R5选区与分歧章已用合成HTTP和真实产品入口复验；完整输入隔离、独立Kernel/Runtime发布、独立UI、真实文学质量尚未完成。旧Core基线、兼容入口、正式作品和凭据保持原边界。

认知批完整Python：1033项执行通过、43项条件跳过；实际项目87项重点回归通过，wheel中139项包输入逐字节核对。精简后实际前端57项单元、8项集成通过，1项Core集成跳过；类型检查与构建成功，三份生产产物与精简前一致。Mac固定Rust基线在完整`cargo metadata --locked`时失败，未改锁文件、未编译或删Rust源码。来源影响仍限于已登记直接依赖，未扩展到未知语义或自动撤销作者确认。

后续作者已批准5元，确认GLM-4.5-Air与GLM-4.6V；通过一次本机隐藏输入配置两个profile，默认Air／Native。产品最新为`627c5ffd2db5c54fd5995cc7e58ddfdd110bc8ba`（`lg-zhipu-first-round-20261022`），已推送产品交付分支。首轮16次对照加3次探测结束，12份可读候选、4份4.6V的LG Schema拒绝，目录价按记录估算约0.10元；实际现金和资源包抵扣待核。作者盲评／返修耗时未进行，不填成零。材料见 [实验与配置](quality-experiment-20261022.md)。真实请求覆盖R5领域服务／Native阶段，未验收真实模型下Extension作者交互、完整工具循环或长期写作。


## 后续有限精简交付

当前新交付分支为`codex/simplify-polish-20261022`，产品最终`5344030c4249e3a0f310fd72aa1d55bc61c9fe91`、标签`lg-polish-simplify-20261022`；父仓库固定此版本。新增整文件删除为零。CLI／worker共用参数规则，R5 polish以专用轻量契约减少请求开销，版本、来源与作者控制保留。隔离及实际各Python178通过／3固定Core条件跳过，实际Extension57项单元／1项真实连接及类型／构建通过。

本轮另获5元授权，8次原LG／轻量LG同模型润色结束；Air输入约降53.6%、目录价估算约降38.3%，Vision前后契约均失败。全部目录价估算约0.04元，保守预留约1.18元，现金／资源包扣减未知。轻量P1违反文风约束，作者盲评、返修量和耗时仍待评；没有文学质量优势或长期结论。版本、路径、完整证据和回退见[交付记录](delivery-20261022.md)。未部署服务器或桌面，不自动扩大后续模型调用。


2026-11-07 整章批次：已补 draft-chapter 及章节生成—审阅流程，复用现有 13 个功能插件；当前完整 171 项回归，13 归档同宿主安装验证通过。真实生成和人工改稿仍有不遵守要求，审阅发生漏报／误报，不宣布质量达标。已修复工作流漏传原始创作要求；保留旧失败报告。新候选未采用，无密钥重启恢复通过，测试宿主均已退出。累计预算见文档顶部；桌面面板、多场景与 Director 等迁移继续待办。


2026-11-07 原生分派批次：新增 lg-director，将 DSH 原生会话的文学任务提议接到既有专家，作者确认范围与完整输入后才执行，不另起路由模型或 Agent loop。十个插件 Host 入口把 connection 改为只用于 HTTP 的可选子作用域，修复 headless 中领域服务无法加载。隔离与实际完整 198 项回归；14 归档在网页／CLI 两个 profile 核对。真实原生提议和一次精确改稿候选成功，无密钥重启通过；先前无损 JSON 和参数 schema 缺陷的失败费用保留。模型将要求中的中文引号改为英文引号，未声称逐字复述成功。所有测试进程已退出。桌面新增四插件仍待安装与点击；完整 Director、长期工作流和其余功能继续迁移。


## 2026-11-10：单成员文学协作实验

新增独立 lg-literary-team 实验插件，复用固定 AgentTeams 与 DSH 主循环；只读选定章节并提交带证据的候选分析。宿主投递及免费实际 CLI 闭环通过，首次真实团队失败；已修复工具 JSON Schema 和等待轮询问题，真实读章定点验证通过，修复后完整真实团队尚未验收。当前上游缺少定向清退，未开放重分派、归档或嵌套委派。预算 19/20 次已结算关闭，不自动续用；桌面默认配置和正式作品未改。证据、限制及下一步见 [实验记录](../experiments/literary-team-v1/README.md)。


## 2026-11-10：Codex 与 DSH 主循环审计

下载 Codex main 固定源码 `6dfaca4`，完成模型请求、提示词、工具并发、等待、上下文与停止机制对照。保留 DSH core，新增默认不启用的 lg-agent-preflight，用宿主校验器在模型请求前拒绝指定工具的错误参数 Schema；隔离和项目各 7 项测试通过，实际项目 CLI 免费团队重放通过（14 次脚本响应、0 次真实请求）。确认当前文学实验 complete 提示词会压掉其他 system 指导，组合优化待单独对照。未证明推理／文学质量提升；上轮额度已关闭。详见 [审计与下一步](../experiments/codex-dsh-loop-audit/README.md)。
