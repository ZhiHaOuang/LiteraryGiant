# DSH 通用基线与文学线索排序

本实验将 DSH 随 Web 包发布的 `standard` 固定为通用基线 G。S 在同样的 Standard 会话中注册一个 DSH 系统提示区段，说明如何按解释力筛选线索。两组使用 DSH 原生 AgentLoop、预设挂载机制与 DeepSeek 账号适配器。实验不依赖 Codex、Claude Code、转换服务或 LG 的结果提交协议。该策略只在指定的实验会话激活。

## 2026-11-27 首次结果

| BMDS 揭示前故事 | 数据集标注的关键线索 | G 排名 | S 排名 |
|---|---|---:|---:|
| Silver Blaze | 验明为眼科手术刀的特殊刀具 | 3 | 未入前三 |
| The Case of Mr. Geldard's Elopement | 花园里的管道 | 3 | 3 |
| The Knight’s Cross Signal Problem | 房间内带标记的木尺 | 1 | 1 |
| The Loss of Sammy Crockett | 撕碎的便条 | 未入前三 | 未入前三 |

按标注线索进入前三计，G 为 **3/4**、S 为 **2/4**；排第一均为 **1/4**。按逐题配对，G 一胜、三平。两组分别四次模型请求交回四份答案，工具调用均为零。G 累计输出 1,494 token，S 为 1,717。逐项查找候选原文，两组各有 **9/12** 个选中项至少包含一处完整匹配的英文短引。这个检查不核验中文解释的正确性。[逐题结果](results.json) · [评分程序](evaluate.py)

**为什么这次保留 G 作为总基线。** 《银斑驹》中 S 看到了刀，却因为它不能单独解释马的去向而降低优先级，还把被下药的 Hunter 当成死亡的驯马师。G 留下了刀，但“有血迹，说明这确实是一把凶器”同样超出了证据。木尺题两组均将标注卡排第一，对测量含义却各有未经证实的推测。失踪运动员题两组都提到了碎纸片，却都将其排在三个名额之外。把卡选对、事实读对、推断有据，应分别复核。四个故事没有衡量自由检索、长篇连续性或多人派发。暂不把 S 提升为默认策略。

## 方法与边界

- 既往开发题 AMH01 和保留题 CBSH01 均未使用。四个新故事各取七张真实原文候选卡，原文止于 BMDS 的揭示边界。研究者参考标注，人工确保每组含一张目标卡，另选六张有竞争性的片段，再以固定种子打乱顺序。这是“已召回候选后的排序”，抽样不代表开放检索中的真实命中率。每个故事只有一个评分目标，其他有文学价值的线索也可能合理。没有作者盲评。
- 每题各跑一次，G/S 和 S/G 交替。两组均由测试端直接提交同题；在 S 会话内挂载排序策略，不测主 Agent 是否会选用该方法。运行时核实了原生 coding persona 和相同的 32 个工具。为隔离资料，两组工具执行均限于题面，本轮无执行尝试。配对请求中，题面、原文、工具定义一致，系统文本多出的内容为排序说明，宿主附带的当前时间随运行变化。
- 模型均为 `deepseek-account/deepseek-flash`，推理关闭，每次最多 2,200 输出 token，供应商默认采样。共 8 次模型 POST，8 个 HTTP 200，用量按供应商回执；无重试或外部模型裁判。本轮 24 次上限已结算，日常产品不加载实验额度。
- Native 基线使用后台加载的 Web Standard preset。实验关闭 UI、网络监听、标题生成和遥测；依赖 Web UI 的 harness-dev-context 未激活。结论适用于这条独立的原生分析路径。未来有新的专项方法，仍可用 G 作为同题基准；本次结果只覆盖固定候选排序。

## 复核

从项目根目录运行。BMDS 目录应为含固定提交 `d2825fc8ad25657e0385de716ec92e934b54e597` 的 Git checkout。公开数据正文、原始模型答卷和逐请求记录保存在 LitIsLand，仓库中留实验实现与结果摘要。

```sh
KIT=experiments/dsh-analysis-ranking
LAB=$(mktemp -d)
python3 "$KIT/prepare.py" "$BMDS_REPO" "$LAB/inputs"
LG_RANK_INPUT_DIR="$LAB/inputs" .dsh-dev/node/bin/node --expose-internals "$KIT/run.mjs" offline "$LAB/offline"
```

离线模式用 DSH 原生预设与本地响应验证八个会话，不能给出质量分数。对已有真实运行使用 `python3 "$KIT/evaluate.py" "$LAB/inputs" "$LIVE_RUN"` 复核。真实模式会使用已有 DSH DeepSeek 账号与新的隔离输出目录。每次实验单独记录授权和题包版本。[冻结约定](protocol.json) · [原生排序策略](rank-policy.mjs) · [实验执行器](run.mjs)
