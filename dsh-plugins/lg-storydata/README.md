# lg-storydata

**Story Data → Information Protocol** 从左到右是资料域、分类和连续阅读区。点按、悬停或用方向键选择分类，右栏会定位到对应字段。也可以直接在右栏上下滚动，分类会跟随当前阅读位置。聚焦阅读区后，Home 和 End 分别跳到首尾。目录、示例和对话滚到边界后，滚轮可以继续移动页面。

- **人物登记** 在六类目录中查看字段、数量、格式及选填规则。点击“变化示例”后用鼠标或方向键选择情节时点，查看受影响事项的当时取值。收起后恢复完整目录。示例在本地切换，不调模型、不登记作品。
- **创作参考** 的 28 个情节与环境主题按成员拆开，例如“事件先后与并行”包括事件、顺序和参照事件。参考示例复用人物字段的类型校验。点击分类右侧的“词项”可查看内置或已采纳的词表。早期保存在本机的文字示例仍可阅读。
- **Books 记录** 的情节与环境示例按 [Books 契约](../lg-books/src/story-data/contract.json) 展示字段、关联 ID、枚举及数量限制。示例均为虚构。扩展创作参考不会改写书内数据库。
- **Protocol Assistant** 在同一段聊天中解释已有协议、澄清意图和预览新增提议。草稿保留开始输入时的资料域和分类。对话保存在本机，Enter 发送，Shift+Enter 换行。

**Book Records** 优先选中可读的在写作品，归档书单独标记。切换作品会重置搜索、章节、筛选与页码。书架统计中的 Characters、Plots、Environment 按作品和分类分别统计有内容的 Main 档案 ID。同一人物登记十个字段，计一个人物档案和十条 Main 记录。

- **Words per Chapter** 按 Books 的当前正文顺序绘制，没有正文的章节保留在横轴。存在空章时，Avg. with text 只用有正文的章数计算，整本没有正文时显示横线。每页最多 12 章，全书共用纵轴刻度。章节已有正文时采用该正文，空章采用所属场景，未采纳版本不计入。选中柱子可查看版本、状态、待处理版本数及关联记录。Words、Main、Extracted 在同一页切换时保留选中章。后两项分别统计现行 Main 事项、提取记录的引用数，点击可定位到该章的对应条目。旧版接口未提供 Main 章号时保留 Words 和 Records。
- **Book Storage** 复用书架同一次测量的 `byBook`，列出文件数、非零分类、占比和字节数。没有测量结果时明确标记不可用。Storage Growth 只有一个观察位置时，Total 视图同时列出各书当前用量，点击书名可跳转到该书。
- **Book Status** 区分已写章节、被资料引用的章节、正文候选、正式事实、事实提案、待回收线索及未解决审读问题。Main 和提取记录的引用章数独立统计。摘要使用自身引文，结构化事项只使用该项关联的引文，场景归到所属章。同一项多次引用同一章只计一次，跨章条目可在多章出现。已失效链接仍计入引用，Source changed 提示需复核。引用数无法证明全章已核对或作者已确认。
- **Story Records** 每页 8 条。Main 在页内按档案归组，可按资料域、模块、字段和来源章筛选及搜索标题和字段值。当前依据显示来源章，变动后隐藏旧章号并提示复核。展开 Character fields 可查看本书使用过的字段和每项条数，点击已用字段可筛选。旧版人物字段在 Legacy character fields 中单独统计。未用字段为选填参考。Extracted 按类型、审核状态、来源章节筛选。默认搜索标题、显示名和摘要。输入关键词后勾选 Include fields and linked names 可同时搜别名、描述、已展示的枚举值和仍能按原版本核实的关联名称。命中详情会列出字段。原文引句、内部编号和作者批注不参与。多个词用空格分隔，须在同一条资料内找到。用英文双引号保留连续短语。来源章只筛出有关记录，跨章资料仍可能含其他章节的信息。Source version changed 表示引用版本与当前文档版本不一致，未检查引文内容和依赖链。Record Breakdown 中非零的数量可直接用于筛选。
- **Extracted → Source status → Shared paragraphs** 筛出与人物认知或能力共用段落的提取记录。只认明确的人物编号、同一文档版本和段号。选择来源章后，共用段落也须在这一章。连续独审且仍在登记的事项会查到旧版依据。点开记录可比较当时的依据，按共引或来源章筛选时，人物、认知、状态等也和事件、场景一样逐段对照。已选来源章时优先显示该章，其他章可展开。未筛选时，单人记录仍可按整条末次引用对照。跨章摘要和所有来源在 Full record 内展开，单看当章原引可选 Cited text · Ch.。来源筛选用于作者核对，标题等仍可能含有其他章节的信息。段号相同只表示值得核对。具体引文、时序、分项依据和审查异议仍在展开时核验。Main ID 筛选另按档案编号比较，两个筛选可以叠加。

### 从证据读回判断

| 页面上的标记 | 可以据此判断什么 | 还要核对什么 |
| --- | --- | --- |
| 候选 | 本书有这条提取，关系记录可按人物和章次逐条看 | 用词可能来自提取者。同伴一时失望，不等于伙伴关系解除 |
| 获知经过 · 推断 → 转述 | 审查结果支持同一项先有推断，后有转述 | 两处都须仍能定位。不能据此排除更早的线索 |
| 较早线索待核 | 至少一份初读提到了较早的位置 | 这只是待核段号。打开原文判断当时的主语、语气和获知方式 |
| 独审待核 | 当前仍有待核的独立发现 | 展开对应段，区分当时登记、后来更新和撤下。相同段号不保证两项谈论同一件事 |
| 已撤下 | 该版本停止使用某个旧判断 | 撤下理由和原依据可分别查看。人物可能已改变态度，也可能只是缺乏依据 |
| 对照上一版 | 同题的情节或环境摘要有上一个版本 | 比较正文依据和关联的增减。旧依据失效时只提示不可比，不回显失效内容 |

以上均为阅读提示。Main 更新、正文采纳和作者确认故事事实分别处理。若一个角色把传闻当真，需要保留谁在什么情境下相信它。环境规则仍需自己的依据。人物、情节和环境的交叉引用不改变各自的审查状态。

### 读取接口

通过 `POST /api/lg/storydata` 传入 `action`、登记的作品 `path` 和 `options`。书架动作无需指定作品。逐书视图不提供采纳或修改正文的操作。

| action | 返回格式 | 查询范围 |
| --- | --- | --- |
| `overview` | `lg.storydata.inventory.v1` | 可读书逐书统计。保留不可读书标记 |
| `chapters` | `lg.storydata.chapters.v1` | 默认只返回字数和章节标识、标题。传 `details: true` 追加状态、字数、版本、章节关联数及全书计数。详情可选 `includeUsage` 和 `includeSections` |
| `book` | `lg.storydata.inventory.v1` | `id`、`section`、`module`、`facet`、`chapter`、`freshness`、`query`、`offset`、`limit`（默认及上限 30）。`pageOnly: true` 省略重复统计和模块目录。`sourceDetails: true` 用于作者查看详细依据 |
| `study` | `lg.storydata.study.v1` | 当前书的研读统计，分别给出人物和事件数量 |
| `earlier` | `lg.storydata.earlier.v1` | 用 `chapter` 文档编号和 `number` 当前章序一起核对。读取在这一章有旧依据的认知或能力事项，`limit` 上限 8，续页取 `next` 作为 `offset` |
| `references` | `lg.storydata.references.v1` | 按 `id`、`section`（`plot` 或 `world`）、`revision` 核对摘要与同编号提取的关联 |
| `passageRecords` | `lg.storydata.passage.v1` | 以上三项加关联人物的 `person` 和 `passage.edition` 对应的 `edition`。截止位置由摘要原引决定 |
| `extractionPassages` | `lg.storydata.extraction-passages.v1` | 用 `id`、`revision` 比较截至该条提取最后一处引文的登记。逐段比较另用 `extractionComparisons` |
| `reviewPassages` | `lg.storydata.review-passages.v1` | 传人物 `id`、认知 `key`、现版 `revision`、审查返回的 `positions`。查看之前的独审另传 `atRevision`。查看更新或撤下时原样重送，并用返回的 `follow.ref` 作 `follow` |
| `retiredBeliefs` | `lg.storydata.retired-beliefs.v1` | 全书或用 `id` 与 `revision` 限定人物。每页至多 3 条，续页回传 `edition` 和 `offset` |
| `summaryChange` | `lg.storydata.summary-change.v1` | 用 `id`、`section` 和当前 `revision` 核对情节或环境摘要的前后两版。上一版原引失效时返回 `previousUnavailable` |
| `extracted` | `lg.storydata.extracted.v1` | `section`、`type`、`approval`、`chapter`（文档 ID）、`query`、`sourceStatus`（`changed`、`linked`、`unavailable` 或 `shared`）、`mainMatch`、`offset`。每页 8 条，只返回当前修订的显示字段，不返回引文和作者注记 |
| `extractionQuotes` | `lg.storydata.extraction-quotes.v1` | `id`、`revision` 和可选 `offset`。用 `chapter: {id, number}` 只取所选章节的引文，传章节文档编号和从 1 起的当前章序。每页最多 4 条，先核对整条记录，再按章节取原引 |
| `extractionComparisons` | `lg.storydata.extraction-comparisons.v1` | `id` 和 `revision` 指定当前事件或场景。仅对人物、认知、状态、侧写、角色和关系记录附加 `scope: "holder"`，按记录本身的主体比较。关系的另一端和认知的对象不能代替主体。位置和截止段由原引决定 |
| `mainQuotes` | `lg.storydata.main-quotes.v1` | Dashboard 和 Story Data 的作者详情按需读取。传已登记作品的 `path`，选项为 `id`、`section`、`module`、`revision`、可选的 `offset`。人物另须 `key`。每页最多 4 条原引 |
| `nameSources` | `lg.storydata.name-sources.v1` | Dashboard 和 Book Records 的同名核对。用已审人物的 `id`、`revision` 和认知事项 `key` 取同一称呼的各组提取位置，不返回原文 |
| `nameQuotes` | `lg.storydata.name-quotes.v1` | 作者主动展开时，按同一事项逐组对照已核验的短引。每页 4 条，翻页回传 `edition` 和 `offset`，逐页复核全部依据。同一段的不同短引分别保留。含称呼只表示字面出现，不确定人物身份。仅别名重合、缺少原引或来源变化时不显示单方结果。两种查询都不接受人名检索，不向模型提供，也不会合并或绑定人物 |

`reviewPassages.positions` 依次为独审发现涉及的 `[章序, 章内段号, 数量, 获知方式分歧数]`，每次最多 8 组。服务端重新核对当时的审查结果、书内版本和原引。事项中断后再使用相同的键，不能沿用旧的追踪结果。

当前人物认知可在 Dashboard 点章段号查看原句。能力、情节和环境摘要可展开“查看原句”，单书页用 Source text。只有经过独立审查并已提交的现行版本可查。按事项和当前正文逐条核对，只返回实际保存的引文。多段按书稿次序排列，同段的不同引文分别标注。技能依赖的原文有变时，默认整项查询拒绝返回。仅在技能名称仍有依据时，作者可点“查看仍有效的原句”（`scope` 为 `verified-members`）。只返回整套依据都有效的属性、单项用途或可从已审追加操作明确还原的用途组。一个段落可支持多个字段，已失效字段不会出现在原句标注中。此查询不加入模型工具、默认列表或规划上下文。

## 查询与协议核对

[Analysis 和 Plan 读取规则](../lg-agent-teams/README.md#分析和规划按需查档)说明何时可用 `lg_story_lookup`。后端的 `searchReviewed` 只供本地宿主使用，不增加通用 HTTP 动作。核对当前版时保留来源和异议，旧章不可依据今天的人物资料回推。查询不会登记、提议或采纳任何内容。

人物按需回看只比较一项当前认知或技能。已审的情节与环境独立事项可按唯一命中项对照上一版，保留本版、前版各自的引文位置。认知保留先前结论、态度和获知方式。技能的表现、熟练度、条件、限制与代价分别比较，清除旧值保留变更依据。出现两份同名主档、换对象、换主题、旧来源无效或缺失独审时，不越过断点。原始提取有同名称呼时，`identity_unresolved` 只允许比较同一条登记自身的变化，不合并其他记录。没有可比版本也不代表从未变化。

[Information Protocol 核对](PROTOCOL-AUDIT.md) 列出人物登记、创作示例、Books 记录的不同用途和建议。默认定义可用 `node dsh-plugins/lg-storydata/scripts/protocol-inventory.mjs` 离线复算。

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

内部方法 `continuationReferences` 仅供当前书尾的作者续接规划使用。它核对实际章位、稿件版本和引文，从已经提交的认知、能力、情节摘要、环境摘要、情节及环境独立事项中选取相关条目。来源过期、暂停、旧项待复核、仅计划或声称有的能力均不提供。能力只要有字段依据失效，规划时先略去该项，防止漏掉限制。人物重名和同名对象保留待辨标记。环境有署名与主张两处原引时分别定位。每次最多选 48 个有关模块，轮流从各模块取完整条目，公开参考不超过 4 KiB。该方法不开放为 HTTP 查询或模型工具，不写入档案。

## 书级协议

### 情节和环境的独立事项

| 项目 | 单独登记的值 | 更新边界 |
| --- | --- | --- |
| `plot` / `core@1.event-progress` | `fact.focus`、`stage`、`claim` | 进度只针对该动作，区分仅有意向、指令已下达、已发生、尚无定论。 |
| `world` / `core@1.rule-attribution` | `fact.action`、`holders`、可选 `qualification`、`voice`、`claim` 与条件必填的 `speaker` | 主张原句同时支持动作、主体和限定。人物说法另核署名，传闻保留来源性质。 |
| `plot` / `core@1.causality` | 原因、直接后果 | 可倒叙。先后、猜测、事后补救均不能直接作为原事件的因果证明。 |
| `plot` / `core@1.open-thread` | 问题、已知进展 | 待解、部分解决、已解决、已搁置或重新打开。待解不填结果。 |
| `plot` / `core@1.foreshadowing` | 前文线索、后文呼应 | 未见后文只记疑似铺垫。回收须另引靠后的段落，正文换序后重核。 |
| `world` / `core@1.rule-condition` | 原规则、前提、适用范围 | 保留时地、对象和消息来源。 |
| `world` / `core@1.rule-exception` | 当时适用的安排、具体例外 | 特许与一次偏离分开，不能把个例当成原规则废止。 |
| `world` / `core@1.rule-expiry` | 原规则、停止或恢复依据 | 假设的条件、局部失效、暂时中止、明确废止与恢复适用分开。 |

同一书内按 `id + module` 记录一项当前判断、独立审查和修订号。沿用已有事件、线索或规则时必须能唯一确定身份。也可从作者点名的章节和题名建立独立事项。不同事项各更新自己的版本。原有摘要、提取和正文不自动迁移。

六个新模块共用[事项词表](../lg-books/src/story-data/narrative-fields.js)。`fact.start` 为起点，`result` 为结果或依据，`stage` 为当前判断。待解和疑似铺垫不填 `result`，起点和判断共用原引。`voice` 表示来源，人物说法须有 `by` 与署名依据。环境项必须填 `scope`。起点 `anchor`、判断 `claim` 和署名 `speaker` 指本版 `evidence` 中从 1 起的序号，最多 8 条。独审成员重新定位引用的章段和原句。未决事项、伏笔与原规则的适用条件不能替换仍有效的起点，可在原段扩引。撤下旧引须说明原因。存储上限每项 800 字，六个新模块的 Agent 摘要限 120 字。档案修订次序不代表故事时间，已审 Main 不产生正式设定或正文采纳。

在 Dashboard 的 Plots 或 Environment 选 **Main · 已审**，在 Story Data 的 **Book Records → Story Records** 按模块筛选。全书视图能查原句、对照提取和上一版。按截止章阅读提取资料时隐藏今天的 Main。Information Protocol 的八组已审示例由登记契约维护，协议助手无法把新词直接变成获准写入的事实。详见[验证记录](../lg-agent-teams/NARRATIVE-ITEM-VERIFICATION.md)。

### 通用约定

- 同一本书内 `id` 持久标识一个档案。已有故事资料实体优先沿用原 ID，人物详情按 ID 读取。首版固定档案名和板块，同一档案可包含多个模块。当前条目的键是 `(id,module)`。
- 基础包 `core@1.summary` 提供一个最多 800 字符的摘要和指向其他档案的有向链接。上层分析负责比较现状，提议保留哪项变化。无变化可传空数组。插件识别相同文字、依据性质和关联，语义相近的改写仍需审查员筛选。
- `beat` 描述这次变化对应的情节点。修订号表示 Main 的更新次序。正文位置由来源定位，故事内的先后仍可使用既有事件与时序服务。
- 每个模块独立携带原文依据。使用文档 ID、当前版本 ID、版本原文 UTF-8 SHA-256、从 1 开始的非空行号和逐字引文。活动章节／场景的 draft、accepted、final 版本可作为依据。数据库内的引用随书移动。
- 来源改变时只读接口会标出 `stale`。审查期间 Main 版本或新证据变动会阻止提交。来源纠正可保留相同的摘要，重新绑定证据并生成修订。
- 同批独立事项可跨情节、环境分别投票。请将这类提议与通用摘要、人物操作分批提交。服务在单笔书级事务里检查版本、来源与关联，并一起推进各模块版本。相同提交重试返回原收据。History 保留每一版完整条目、审查理由和候选标识。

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

