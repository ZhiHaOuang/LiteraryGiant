# lg-storydata

**Story Data → Information Protocol** 从左到右是资料域、分类和连续阅读区。点按、悬停或用方向键选择分类，右栏会定位到对应字段。也可以直接在右栏上下滚动，分类会跟随当前阅读位置。聚焦阅读区后，Home 和 End 分别跳到首尾。目录、示例和对话滚到边界后，滚轮可以继续移动页面。

- **人物登记** 在六类目录中查看字段、数量、格式及选填规则。点击“变化示例”后用鼠标或方向键选择情节时点，查看受影响事项的当时取值。收起后恢复完整目录。示例在本地切换，不调模型、不登记作品。
- **创作参考** 的 28 个情节与环境主题按成员拆开，例如“事件先后与并行”包括事件、顺序和参照事件。参考示例复用人物字段的类型校验。点击分类右侧的“词项”可查看内置或已采纳的词表。早期保存在本机的文字示例仍可阅读。
- **Books 记录** 的情节与环境示例按 [Books 契约](../lg-books/src/story-data/contract.json) 展示字段、关联 ID、枚举及数量限制。示例均为虚构。扩展创作参考不会改写书内数据库。
- **Protocol Assistant** 在同一段聊天中解释已有协议、澄清意图和预览新增提议。草稿保留开始输入时的资料域和分类。对话保存在本机，Enter 发送，Shift+Enter 换行。

**Book Records** 优先选中可读的在写作品，归档书单独标记。切换作品会重置搜索、章节、筛选与页码。书架统计中的 Characters、Plots、Environment 按作品和分类分别统计有内容的 Main 档案 ID。同一人物登记十个字段，计一个人物档案和十条 Main 记录。

- **Words per Chapter** 按 Books 的当前正文顺序绘制，均值包含空章。每页最多 12 章，全书共用纵轴刻度。章节已有正文时采用该正文，空章采用所属场景，未采纳版本不计入。选中柱子可查看版本、状态、待处理版本数及关联记录。切换到 Records 可逐章对比引用数量并保留当前页和选中章节。点击关联记录可直接查看该章的提取资料。
- **Book Storage** 复用书架同一次测量的 `byBook`，列出文件数、非零分类、占比和字节数。没有测量结果时明确标记不可用。Storage Growth 只有一个观察位置时，Total 视图同时列出各书当前用量，点击书名可跳转到该书。
- **Book Status** 区分已写章节、被资料引用的章节、正文候选、正式事实、事实提案、待回收线索及未解决审读问题。正文或所属场景被当前提取记录引用，才算该章被引用。同一条记录多次引用同一章只计一次，跨章记录可在多章出现。有引用不能证明全章已提取或作者已确认。
- **Story Records** 每页 8 条。Main 在页内按档案归组，可按资料域、模块、字段筛选及搜索标题和字段值。展开 Character fields 可查看本书使用过的字段和每项条数，点击已用字段可筛选。旧版人物字段在 Legacy character fields 中单独统计。未用字段为选填参考。Extracted 按类型、审核状态、来源章节筛选，搜索标题和摘要，点开可查看具体属性。关联名称来自本书当前记录。Source version changed 表示引用版本与当前文档版本不一致，未检查引文内容和依赖链。Record Breakdown 中非零的数量可直接用于筛选。

### 读取接口

通过 `POST /api/lg/storydata` 传入 `action`、登记的作品 `path` 和 `options`。书架动作无需指定作品。逐书视图不提供采纳或修改正文的操作。

| action | 返回格式 | 查询范围 |
| --- | --- | --- |
| `overview` | `lg.storydata.inventory.v1` | 可读书逐书统计。保留不可读书标记 |
| `chapters` | `lg.storydata.chapters.v1` | 默认只返回字数和章节标识、标题。传 `details: true` 追加状态、字数、版本、章节关联数及全书计数 |
| `book` | `lg.storydata.inventory.v1` | `section`、`module`、`facet`、`query`、`offset`、`limit`（默认及上限 30）。`pageOnly: true` 省略重复统计和模块目录 |
| `extracted` | `lg.storydata.extracted.v1` | `type`、`approval`、`chapter`（文档 ID）、`query`、`offset`。每页 8 条，只返回当前修订的显示字段，不返回引文和作者注记 |

## 情节与环境的创作目录

目录中的用途、词项与示例供作者构思和审读时按需查阅。下表是 LG 对研究与创作实践的转化。判断一个细分项值不值得保留，可以看它能否改变一次具体的写作决定，或者帮助追查前后文之间的矛盾。中文示例为本项目编写。

| 视图与分类 | 创作或审读时要查什么 | 研究与实践依据 |
| --- | --- | --- |
| Plots · 行动与因果 | 比较目标、可选行动、直接结果和延迟后果。先后相邻的两件事可能只有时间关系。 | Trabasso 与 van den Broek 对故事材料的再分析发现，事件在因果链中的位置和连接数能解释回忆、概括与重要性判断的部分差异。[原论文](https://cs.uky.edu/~sgware/reading/papers/trabassovandenbroek1985causal.pdf) |
| Plots · 时序与节奏 | 分别核对事件先后、讲述顺序、展开篇幅和重复次数。两人先后回忆同一次失火，故事中仍只失火一次。 | Scheffel、Weixler 与 Werner 梳理了故事时间和讲述时间之间的顺序、时长和频率关系。[Time](https://home.uni-leipzig.de/detoro/wp-content/uploads/2023/02/Revision-of-Time-from-Sat-19.-April-2014-the-living-handbook-of-narratology.pdf) |
| Plots · 线索与揭示 | 分开追踪前文证据、读者所知和预想回收。修改揭示位置时，才能判断变化影响的是对结果的期待、对前因的好奇，还是对旧解释的修正。 | Brewer 与 Lichtenstein 研究了相同事件采用不同呈现顺序时产生的不同阅读感受。[研究报告](https://www.ideals.illinois.edu/items/17648/bitstreams/63415/data.pdf) |
| Plots · 篇章与线索推进 | 检查场景首尾改了什么，支线何时改变主线，本章兑现什么、下章接什么。章末可以留下待解问题，也可以给出阶段结局。 | 作家课程区分目标推进感与时间流逝。另有两项书面叙事实验发现，悬置结尾在部分比较中提高了对续篇的需求，愉悦感和悬念评分未见显著差异。[Writing Excuses](https://writingexcuses.com/writing-excuses-10-31-how-do-i-control-the-readers-sense-of-progress/) · [Schibler 等人的实验](https://researchconnect.suny.edu/en/publications/investigating-responses-to-narrative-cliffhangers-using-affective/) |
| Environment · 地点与通行、场景与感知 | 分清城镇与路线、人物所在的具体位置，以及这个人此刻听见或看见的东西。地点沿革和离场痕迹帮助核对再次到访的场景。 | Ryan 区分行动所在的局部空间、较广的背景及与情节有关的空间。开放大学的写作课让作者比较心境和处境如何改变对同一地点的感受。[Space](https://www-archiv.fdm.uni-hamburg.de/lhn/node/55.html) · [Start writing fiction](https://www.open.edu/openlearn/history-the-arts/creative-writing/start-writing-fiction/content-section-1.3/?printable=1) |
| Environment · 自然与物质条件、制度与日常 | 追踪人物用到的一项资源怎样取得、谁能通行、谁负责执行。天气、交易或习俗对当前选择有影响时，再补相应细节。 | Wrede 从交通、技术、贸易与公共生活推演世界设定的日常后果。[地理与资源](https://pcwrede.com/fantasy-worldbuilding-questions-physical-and-historical-features/) · [商业与公共生活](https://pcwrede.com/pcw-wp/fantasy-worldbuilding-questions-commerce-trade-and-public-life/) |
| Environment · 世界规则与边界 | 区分触发条件、能力上限、使用成本和有效期。可用于现实政策、虚构技术或超自然设定。 | Wrede 的魔法设计问题明确区分能力限制、代价和例外。将这组问题推广到其他规则是 LG 的设计选择。[Magic and Magicians](https://pcwrede.com/pcw-wp/fantasy-worldbuilding-questions-magic-and-magicians/) |

**与已有数据的关系。** 内置主题及示例取自[创作目录](src/plot-environment-protocol.js)。Plots 的「情节资料字段」和 Environment 的「环境资料字段」另从 Books 目录读取实际字段。以封渡为例，通行规则的适用条件可查世界设定记录，某次错过渡船的行动与后果可查事件记录，何时向读者交代原因可查揭示记录。氛围、节奏与因果解释属于审读判断。协议助手可以扩展创作目录；采纳作品资料仍走现有版本、来源和审查流程。

## 书架存储

- `POST /api/lg/storydata` 的 `storage` 动作返回 `lg.storydata.space.v1`。统计所有已登记书目录下普通文件的字节长度。跳过符号链接，嵌套书目录和硬链接只计一次。宿主集中保存的聊天在书目录之外，Conversations 统计书内的会话及其制品。统计口径为文件长度，文件系统压缩和块分配会影响系统显示的磁盘占用。
- Manuscript 计正文目录，Main dossiers 计 SQLite 中 Main 表和索引占用的页，Story archives 计提取记录表占用的页与书内资料快照。数据库其余空间归 Database。有待合并的 WAL 或 SQLite 缺少 dbstat 时，数据库整体归 Database。人物、情节和环境按已有专属文件目录归类。无法细分的文件保留在 Other files。
- 打开、刷新或收到书架变更时测量。每条趋势柱对应一次实际观察到的书架章节位置，横轴是各书章节数之和。同一位置保留最新体积，Delta 比较上一个观察位置；首个位置使用首次采样作基线。两次测量间跨过的位置留缺。每条序列返回最近 120 个观察位置。
- 专门的情节插件可提供 `literaryPlotSegments.count(bookPath)`，返回已划分的非负整数数量，未划分时返回 `null`。全部参与作品具有计数后才记录 Plots 序列；章节、场景和 Main 修订均不会自动成为情节。
- 采样历史保存在 DSH profile 内的 `lg-storydata/storage-history.sqlite3`，只含书架及进度指纹、位置和分类字节数。书架成员改变时使用对应书架的序列，部分作品不可读时标记不完整并跳过采样。无 profile 的独立宿主仅保留当前会话的历史。

人物结构化模块按 entries 中的条目数计，通用摘要和书级扩展摘要各计一条。提取记录按当前 head 的类型与审查状态另计。候选 Main 与历史修订不计入当前条目。协议词表示例不参与计数。

宿主主服务为 `literaryStoryData`。兼容服务 `literaryOutline`、既有 `/api/lg/outline`、`lg.outline.*` 数据格式和书内表名继续可用。宿主通过 Books 登记和事务读取作品。正文 SQLite 的编辑与版本管理仍由 Books 负责。


书级 Main 保存审查过的当前理解。人物、情节、环境使用同一套更新协议，分别用 `people`、`plot`、`world` 筛选。一个人物可以引用一个承诺所在的情节档案，Dashboard 可沿链接打开情节。摘要的依据性质用 `text` 或 `inference` 表示。所有 Main 模块的身份均为 `reviewed_summary`，作者确认事实和采纳正文仍走现有授权接口。

## 书级协议

- 同一本书内 `id` 持久标识一个档案。已有故事资料实体优先沿用原 ID，人物详情按 ID 读取。首版固定档案名和板块，同一档案可包含多个模块。当前条目的键是 `(id,module)`。
- 基础包 `core@1.summary` 提供一个最多 800 字符的摘要和指向其他档案的有向链接。上层分析负责比较现状，提议保留哪项变化。无变化可传空数组。插件识别相同文字、依据性质和关联，语义相近的改写仍需审查员筛选。
- `beat` 描述这次变化对应的情节点。修订号表示 Main 的更新次序。正文位置由来源定位，故事内的先后仍可使用既有事件与时序服务。
- 每个模块独立携带原文依据。使用文档 ID、当前版本 ID、版本原文 UTF-8 SHA-256、从 1 开始的非空行号和逐字引文。活动章节／场景的 draft、accepted、final 版本可作为依据。数据库内的引用随书移动。
- 来源改变时只读接口会标出 `stale`。审查期间 Main 版本或新证据变动会阻止提交。来源纠正可保留相同的摘要，重新绑定证据并生成修订。
- 每次更新可同时变更多个板块。服务在单笔书级事务里检查版本、来源与关联，并一起推进各模块版本。相同提交重试返回原收据。History 保留每一版完整条目、审查理由和候选标识。

## 人物登记 v2

Story Data、Dashboard 和 Agent Teams 共用 [登记协议](src/registration.js)。六类用于展示，作品内用人物 ID、`core@2.<类别 id>` 和稳定的事项 `key` 定位。字段 `facet` 决定结构，`many` 决定能否并列多项。选填成员可以省略，显式 `null` 表示未知。旧配置读取时保留本地增补的字段、类别和枚举，不自动重写已存协议或作品。

| 类别 | Main 中的一项 | 更新时的取舍 |
| --- | --- | --- |
| 简介 | 一个主称谓及别称、年龄、种族、外貌各自独立，每个身份一条 | 年龄未知时省略。转任时更新原身份的时间状态，再登记新身份 |
| 能力 | 一项技能，分开写表现、程度、用途和限制 | 实际用途可以单独补充。没有证据时不填条件和代价 |
| 性格 | 一种倾向和典型行为 | 单次举动留作观察，重复印证时只补证据 |
| 状态 | 每项目标、每个认知主题及其他当前处境 | 认知按持有人、对象和主题区分。改变判断时用新依据，旧判断留在原版本 |
| 经历 | 关键事件的一句话梗概和详述 | 可后补影响，情节原貌由事件保存 |
| 关系 | 对象、关系及本人的态度、适用情境与约束 | 关系身份和主观态度可分别更新 |

### 按事项提议

在原 [候选格式](src/contract.json) 的单个 change 中使用 `operations`。外层保留模块摘要、依据性质、关联、原文锚点及 `expected_revision`。下列示例只变更一项技能的程度和表现，保留已有用途及证据。

```json
{
  "operations": [
    {
      "op": "update", "key": "fire", "sources": [1],
      "structured": {"level": "熟练", "performance": "训练时能同时控制多指火苗。"}
    }
  ]
}
```

- `create` 同时填 `facet` 和 `structured`。例如 `{"op":"create","key":"age","facet":"age","structured":26,"sources":[1]}`。
- `update` 提交改变的属性或新的单值。`extend` 只补缺失属性或追加不重复的短标签。`suspend` 暂停技能或目标，保留掌握程度或目标内容，通过 `update` 加 `resume:true` 恢复。`retire` 结束当前事项，旧版仍可查。暂停和结束都需要 `reason`。
- `support` 只补证据，重复证据不产生修订。新增佐证经审查会推进模块版本，事项内容及其最后变更版本保持不变。
- 每个 `key` 每批只操作一次，`sources` 从 1 起指向该模块本次提交的 `evidence`。每项操作引用 1–8 条，新引文池最多 192 条，每模块最多 24 项。合并时重新编号、去重，有效属性沿用的旧依据不占新引文额度。旧整组 `entries` 输入仍限 8 条依据，不与 `operations` 混用，不能靠省略原有事项来结束它。
- 用 `field_sources` 将顶层属性映射到本项的引文编号。如 `{"op":"update","key":"fire","structured":{"level":"熟练","limit":null},"sources":[1,2],"field_sources":{"level":[1],"limit":[2]}}`。省略属性沿用旧值及其依据，清空可选属性须显式提交 `null`。旧值可通过历史版本回查。没有细分依据时按整项来源追溯，定向 Teams 对多属性、多引文另有约束。
- 同一模块内不同事项可以独立推进。通过审查后若仅有其他事项更新，服务可在最新版本重放已审操作。相同事项被改过、关联发生变化或经过整组替换均须重新比较。Teams 的任务范围须覆盖引用的旧依据和新依据。
- `registeredCharacter(path,{id})` 返回当前事项及 `entryProof` 章节索引，`changedAtRevision` 标出内容最后一次变更的模块版本。当前 Main 是作者视图，不改写时序候选。`history` 按模块查历史。`entrySources(path,{id,module,revision,key,member,offset,limit})` 可查单个顶层成员的引文，省略 `member` 查整项。提供任一分页参数返回 `{items,offset,limit,total}`，每页默认 30 条、最多 100 条。不分页时沿用数组返回，超过 100 条须分页。

协议助手使用 App 默认模型。每次发送结合草稿开始时选中的分类、该资料域的有效协议和近期对话，一次模型请求即可解释、追问或生成提议。人物可以新增类别、字段或枚举值；情节、环境的创作目录可以新增类别、主题或词项。模型生成提议后，由作者预览并点击 **Apply**。服务核对操作范围、提议与当前版本，将增量修订存入 App 配置目录的 `lg-storydata/registration.sqlite3`，作用于该配置下的协议。情节与环境的目录修订用于浏览和解释，Books 的作品资料字段由其自身协议定义。人物的新字段可登记到 Main，沿用原有来源和审查流程。本地 CLI 用 `registered-character ID` 读取新版人物，通过 `LG_STORYDATA_PROFILE` 选择同一配置目录。

## 兼容读取与维护人物 core v1

目录按作者查找资料的习惯分组。人物内在收身份、性格、目标、认知与能力，人物外在收当前处境、关系与关键经历。交付信件可记入情节，产生持续影响时可关联关键经历；信件仍由谁持有可查资源，收信人相信什么归认知。客观事实、角色判断、公开说法等沿用条目的信息性质。

人物 Main 内置八个独立版本的模块。稳定标识、40 个二级类别与起步词表见 [人物目录](src/character-core.json)。宿主用 `characterProtocol()` 取得同一目录、条目 Schema 和审查规则。专业题材继续用按书启用的扩展。

- 写入时使用 `core@1.identity/goals/personality/abilities/situation/knowledge/relationships/milestones` 中对应的模块，例如 `core@1.identity`。每个模块提交完整的 `entries`，每条含稳定 key、facet、value、tags、scope、nature、sources。文学标签用短词，命题、取舍及条件用短句。
- `sources` 的数字从 1 起，对应本模块的 evidence。正文锚点与可选故事内 `time` 分开。目标的跨度和进展、认知态度、关系对象与方向、经历的情节引用由服务校验。关系对象有本书 ID 时填写 target_id。两个经历的时序或因果用 event_id、event_relation、related_event_id 按起点至终点记录。
- 更新前按人物 ID 和模块读取旧版本，比较哪些条目仍有效。新证据仅重复同一含义时可零更新。清空模块提交空 entries，需给出文本、依据并经过独立审查。旧版本及其逐条引文通过 history 回查。
- `POST /api/lg/outline` 使用 `{"action":"character","path":"<已登记作品>","options":{"id":"<人物ID>"}}`。响应 `lg.outline.character.v1` 返回 id、book_id 和按展示顺序排列的 groups。每个 group 含 module、label、facets 与 item。无已审查模块时 item 为 null。已审查组提供条目、版本、来源新鲜度和 related。默认展示投影省略原文引文。旧摘要和按书扩展可从 main 的 other_modules 筛选读取。
- 此接口是作者当前资料视图。样例书的罗兰资料明确限定第一章；故事内其他时间或角色可见性的计算另由相应投影处理。

## 消费接口

DSH 提供 `literaryOutline` 服务，依赖 `literaryBooks`。作品登记和事务复用 Books。书内 SQLite 在首次写入时初始化 `lg_outline_*` 表。旧版资料继续通过原来的接口读取。首次启用的书，其 Main 为空。

1. 用 `main(path,{section,id,offset,limit})` 读取作者当前视图，取得待更新模块的 revision。单页默认 30 条，最多 100 条。
2. 用 `propose(path,proposal,actor)` 提交符合 [更新 Schema](src/contract.json) 的对象。新模块填 `expected_revision: 0`。同批可引用新建档案。服务返回不可变的候选 token，或 `no_change`。
3. 审查员用 `inspect(path,token)` 比较前后值和原文。`review_items` 列出本候选的编号及实际变更、沿用和清空的结构成员。用 `review(path,token,{items:[{ref:"r1",decision:"approved",reason:"与引文相符"}]},reviewer)` 一次交齐每个编号的决定和理由，可分别批准或退回。相互依赖的操作使用相同 `review_group`，必须同进同退。单事项及旧整组提议仍支持 `{decision,reason}`。宿主用两个不同的真实会话绑定提议人和审查人。
4. 混合结论返回 `partial:true` 和 `approved`、`rejected` 编号列表。`commit(path,token)` 只提交获准操作，全部退回则无法提交。原始提议和逐项判决留在 `inspect`，按模块溯源使用 `history(path,{id,module,offset,limit})`。结构或引文不合格的提议在审查前退回修正。
5. Novel Dashboard 的人物卡按当前 Story Data 协议分为人物内在与人物外在。每个栏目优先显示已审查的新版登记，缺少该模块时可查看对应的旧版资料。人物卡展示适用范围与候选状态。资料服务可通过 `entrySources` 按人物、模块、修订和条目标识查阅引文。情节与环境的已审查摘要位于各自板块末尾。

宿主或本地调用方可用 `enablePack(path,{id,version,modules})` 启用书级扩展，例如 `{"id":"example","version":1,"modules":{"note":["people"]}}`。之后该书的人物档案可选填 `example@1.note`。每本书固定包定义，`packs(path)` 可读取。首版扩展复用同一摘要结构，新的字段类型和包升级迁移可随实际内容 core 增加。

## 本地运行

在仓库根目录运行下列命令。BOOK 指向明确选定的 LG 作品目录。change.json 是调用方生成的候选，review.json 含审查决定与理由。命令共享插件使用的版本检查、来源检查和事务规则。写入者与审查者由本地操作者指定，接入 Agent 时应从受信任的任务绑定取得身份。

```sh
.dsh-dev/node/bin/node dsh-plugins/scripts/outline.mjs main "$BOOK" people
.dsh-dev/node/bin/node dsh-plugins/scripts/outline.mjs propose "$BOOK" "$ANALYST" < change.json
.dsh-dev/node/bin/node dsh-plugins/scripts/outline.mjs inspect "$BOOK" "$TOKEN"
.dsh-dev/node/bin/node dsh-plugins/scripts/outline.mjs review "$BOOK" "$TOKEN" "$REVIEWER" < review.json
.dsh-dev/node/bin/node dsh-plugins/scripts/outline.mjs commit "$BOOK" "$TOKEN"
.dsh-dev/node/bin/node dsh-plugins/scripts/outline.mjs history "$BOOK" "$PERSON_ID" core@1.summary
```

用以下命令在自动新建的合成书上运行完整示例。测试覆盖人物与情节联动、环境摘要、来源变更、并发候选和重启。

```sh
.dsh-dev/node/bin/node --test dsh-plugins/lg-storydata/tests/outline.test.mjs
```

桌面端在「插件 → 添加插件」启用指向本仓库 `dsh-plugins/lg-storydata` 目录的 `link:` 插件，按宿主提示加载。Dashboard 客户端使用本仓库已构建版本。LG 主会话已接入提议、独立审查和提交。详见 [Agent Teams 的 Main 操作说明](../lg-agent-teams/README.md)。本地 CLI 也可使用同一协议。

