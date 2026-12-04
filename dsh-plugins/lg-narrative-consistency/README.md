# LG 叙事一致性审读

DSH 的可选预设，ID 为 `lg-narrative-consistency`。新建会话，在发出第一条消息前选择「LG 叙事一致性审读」，将需要判断的短文直接贴入。它沿用 DSH 原生模型循环，使用本包的 `prompt.txt`，输出给作者的简短文字。输入应当包括完成核对所需的上下文。该预设不注册文件、脚本、网络或委派工具。模型选项使用所在会话的设置。本次效果验证使用 DeepSeek Flash，思考关闭。

## 在单独的 Web profile 试用

将下面命令的当前目录切换到本包所在目录。使用已有 dsh 命令以及单独的 DSH_HOME。插件管理使用本地链接，试用期间保留插件目录。运行提供方使用的凭据应在这个单独环境中配置。

```sh
export DSH_HOME="$(mktemp -d)"
export DSH_AGENTS_HOME="$DSH_HOME/agents"
dsh web --dump-config
dsh plugin --profile web add --offline "link:$PWD"
dsh web
```

验证覆盖 DSH `0.2.2-rc.1`。原生宿主会给模型附带必要的工作目录等运行环境说明，需要将同一助手改作其他任务时新建并选择相应预设。提示词与插件没有修改全局默认模型、账号或预算。

## 从主会话分派

在单独的 DSH Web profile 中安装 `lg-narrative-consistency`，打开 Standard 预设的插件配置，找到 `delegation` 分组里的 `tool-subagent`。在该实例已有的 `config` 内添加下面一个字段；若已有名单，将这个 ID 追加进去，保留现有值。

```yaml
allowedAgentPresets:
  - lg-narrative-consistency
```

配置目标是 `provider: spawn`、`toolName: subagent` 的实例。没有配置默认 `agentPreset` 时，调用方省略选择就沿用父预设。不要在 `provider: fork` 的实例添加此名单，fork 按设计继承原会话，无法独立选择角色。

Standard 可以把以下参数交给原生 `subagent`：

```json
{
  "description": "核对渡船时刻",
  "agent_preset": "lg-narrative-consistency",
  "prompt": "末班渡船的告示写着六点开。小熊六点零五分离开茶棚，却赶上了船。检查叙事是否矛盾。"
}
```

spawn 创建独立会话。父端须随任务提供所需原文和必要证据。工具立即回报子任务名。子端作答结束后，DSH 把回答交给仍在线的父会话。额外模型调用来自父会话的分派和收回结果；短文也可以直接在审读预设会话中处理。


## 适用范围与验证

闭卷核对可以直接贴入段落。检索前文和整理证据由调用方完成。一个有效的输入同时交代作者要核对的变化、相关正文和观察时点。正式集、同题复测、公开基准及反例见 [验证报告](EVALUATION.md)。
