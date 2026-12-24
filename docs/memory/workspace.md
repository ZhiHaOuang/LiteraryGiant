# UI 工作台与阅读

[共享索引](../../MEMORY.md) · [DSH 本机入口](../dsh-local-app.md) · [插件目录](../../dsh-plugins/README.md)

## UI-01 创作工作台

**[进展][工作区]** 2026-12-17 · 工作台及 Main Loop 对话 · [lg-chat](../../dsh-plugins/lg-chat/README.md) · [情节进度](../../dsh-plugins/lg-chat/src/PlotTrail.jsx)

右侧保留原生对话，左侧显示 Current Plot、Agent 协作、情节进度和阶段待办。情节按大纲排序，章节分别展开。浏览某张卡不移动创作位置，普通待办不充当情节。运行状态来自真实任务及回执，决定绑定工作板版本，作者待办由作者处理。

12 月 10 日情节卡改动通过 57 项单测及桌面回归，覆盖大纲重排、多个情节展开。后续改动按 [PLAN-02](planning.md#plan-02-跨章规划验收) 另验。比较样式前先看 [ENG-01](engineering.md#eng-01-发布快照)。

## UI-02 资料展示

**[进展][工作区]** 2026-12-24 · Dashboard 与资料登记对话 · [资料控制台](../../dsh-plugins/lg-storydata/README.md) · [人物视图](../../dsh-plugins/lg-dashboard/src/character-main.jsx)

Dashboard 从书级接口读资料。人物关系图复用像素头像，区分直接与间接关系。当前属性显示依据章节，旧认知可回查。Information Protocol 维护字段，Book Records 按书或章节看用量。章节关联数只表示引用覆盖，更新语义以 [DATA-01](story-data.md#data-01-人物档案与独立事项) 为准。

[关系图交互](../../dsh-plugins/lg-dashboard/src/character-relations.jsx) · 悬停连线或头像即选中关系，移开后保留。点击名字或线仍选关系，点击头像按人物 ID 切换简介并移至图心。没有可匹配档案的名字只展示关系。切换时沿用书级关系索引，新旧档案读完后一起换人。焦点沿线显示，避免浏览器给 SVG 路径绘制矩形外框。连线与头像共用运动轨迹，斜线起点按固定像素偏移，避免换位时线头脱离头像。

从 Characters 进第一位人物时左上角不显示返回键，Esc 仍回列表。经关系图换人后，返回键显示上一位的像素头像和姓名。返回键与 Esc 按实际访问顺序逐人退回，恢复资料栏目、关系图页码与选中关系，沿用头像和连线换位动效。重复访问按次记录，点 Characters 直接回列表并清空路径。经情节或环境关联资料进入时保留原入口。只有同一书的资料和登记版本都没变时，返回才复用先前的档案。

12 月 24 日工作区构建、134 项 Dashboard 与 Story Data 测试、5 项插件检查、[人物回归](../../dsh-plugins/lg-dashboard/tests/character-dossier-desktop.mjs)及[书级回归](../../dsh-plugins/lg-dashboard/tests/book-layout-desktop.mjs)通过。实际 App 用隔离合成书验证首位无按钮、返回头像与原卡片一致、375 像素窄窗可显示六字姓名、触屏模拟、键盘、减少动态效果、连续前进和返回各 7 次、迟到响应、跨页换位、中断退出及登记更新后重新读取。未验证日常书库和实体触屏。

[DATA-02](story-data.md#data-02-认知更新验收) 回查 · 12 月 24 日用两章合成资料在隔离 App 切换人物后返回。当前档案显示新判断和依据章节，亲见与推断分项。旧判断经 `history` 读取，`entrySources` 按事项及版本核对到两份不同依据。Dashboard 没有新增历史入口。服务侧另见本机回归 `item-protocol.test.mjs`。

12 月 16 日资料控制台用 1,000 章、10,015 条记录的合成书测得章节统计 141 毫秒、按章筛选 31 毫秒。这组数据只描述合成书查询耗时。

## UI-03 阅读与审阅

**[进展][已提交]** 2026-12-17 · `1a76a83b` · [Reading Review](../../dsh-plugins/lg-reading-review/README.md) · [历史迁移](../local-development.md)

阅读入口为 `lg-reading-review`。支持章节版本、搜索、书签、位置跳转与批注。标点、重复字和 Lieflat 是本地静态建议。接受建议只进草稿，保存仍需预览确认。编辑后重跑检查，处理记录只保留在当前章节视图。涉及人物认知或长程因果的判断另行评估。

## UI-04 本地模型归类

**[实验][未采用]** 2026-12-10 · Main Agent Loop 对话，只读归类复验 · 单书 7 轮真实答复，45 个片段

26 个片段可直接按结构归类。另 19 个片段，关键词规则分对 16 个，14B 分对 12 个，合计分别为 42/45 和 38/45。保留规则优先。此实验只允许本地模型建议既有片段的类别，不能生成面向作者的新内容、判断批准状态或推进工作板。与 [LIB-02](library.md#lib-02-本地清洗) 的正文清洗任务分开。
