# LIB 数据与资料库

[共享索引](../../MEMORY.md) · [命令入口](../../pyproject.toml) · [存储说明](../storage_layout.md) · [冷存储](../library_cold_storage.md)

## LIB-01 数据流水线

**[进展][已提交]** 2026-12-17 · `1a76a83b` · 整理自入库、HardModel、SoftModel、InferModel 与抽象库对话，按现有入口核对

| 阶段 | 产物与接续检查 |
| --- | --- |
| Fetcher → HardModel | 入库后清洗章节。老对话的编号与路径曾变化，先核对来源、登记映射和实际输出，不能仅凭编号空洞判定漏书。 |
| [SoftModel](../../Jormungandr/softmodel/pipeline.py) | 提取章节语义。长章可拆为多个单元，按 `source_chapter_id` 与 `unit_order_in_chapter` 回溯原章。 |
| [InferModel](../../Jormungandr/infermodel/pipeline.py) | 从章节特征聚合情节。断点状态与最终输出可能不同，核对最终索引的 `inference_metadata` 和情节清单。 |
| [AbstractModel](../../Jormungandr/abstractmodel/bridge_cli.py) | Bridge 抽取、物化、应用复核分开执行。旧确定性抽取模块已退役，兼容范围见 [ENG-02](engineering.md#eng-02-工程基准与兼容)。 |

历史跑批数量、进程和设备空闲情况不能当作当前状态。旧优先列表还可能依赖旧编号和冷存储输入。配置模型不代表获准恢复数据或启动跑批。

## LIB-02 本地清洗

**[实验][已验证]** 2026-11-10 · [开发与复现](../local-development.md) · Apple Silicon 单书实验

原始 BF16 14B 权重经 vLLM Metal、MLX 在本机完成单书清洗，前 100 章导入新草稿书并验证重启可读。输出保留源文件和规则身份，副本仍需核对空章、编号和残留广告。此结果不覆盖服务器 GPU 全链路，也不支持默认让小模型改写 [UI-04 工作台内容](workspace.md#ui-04-本地模型归类)。

## LIB-03 抽象资料浏览与检索

**[进展][已提交]** 2026-11-25 · 抽象库与 Literary Reference 可视化对话 · [lg-library](../../dsh-plugins/lg-library/README.md)

只读浏览器可独立于作品打开，按模式、实例卡、来源情节与跨库关系追溯。首版桌面核对 5 部作品、54 个模式、96 个实例、80 条跨库关系，相关回归 39 项通过。数字只描述当批样本。

作品内检索依次查 AbstractLibrary、作品 ReferenceLibrary、BridgeIndex，保留来源校验。不要将这些跨书参考直接写成 [DATA-03 书级事实](story-data.md#data-03-提取与时间边界)，也不要为验证入口批量读取原始语料。
