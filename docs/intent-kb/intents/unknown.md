# `unknown`：无法判断 / 普通未支持 / 非业务输入

## 用户目的

`unknown` 不是用户真实业务目的，而是系统无法稳定判断用户想做什么，或用户请求属于当前版本暂不支持的普通能力。

该 intent 的核心作用是防止 LLM 硬猜。

`unknown` 不承载高危拒绝类请求。高危请求应路由到 `delete_record` 或 `critical_management_action`。

## 应识别为 `unknown`

### 闲聊或非业务动作

```text
今天天气不错
你觉得小王怎么样
帮我想想怎么提高私教续费
```

### 超出教练业务边界

```text
今天天气怎么样
我和女朋友吵架了怎么办
帮我写一篇朋友圈文案
这段代码怎么改
```

这类问题不应回答具体内容，不调用外部工具，不把系统伪装成通用聊天助手。

### 只有状态，没有训练记录内容

```text
小王今天状态一般
小王最近有点累
小王膝盖不舒服
```

不能误判成 `record_training`。

### 当前不支持的普通业务能力

```text
帮小王制定训练计划
小王还有几节课
记录小王体重
生成下周训练计划
提醒我明天联系小王
```

### 输入过于模糊

```text
小王那个弄一下
今天处理一下
帮我看下
把小王那节课改一下
```

如果存在 pending intent，未来状态机可续接上下文；当前单轮路由不能硬猜。

## 不应识别为 `unknown`

只要能稳定映射到已支持 intent，就不要归为 `unknown`：

```text
给小王安排今天下午3点的课 -> schedule_lesson
小王今天深蹲60kg 5组5次 -> record_training
今天有多少节课 -> query_schedule
小王最近怎么样 -> query_student_recent_status
把小王今天课改到明天3点 -> update_lesson
取消小王今天3点的课 -> cancel_lesson
删除小王训练记录 -> delete_record
给小王充10节课 -> critical_management_action
新增一个学员小王 -> critical_management_action
小王退款500 -> critical_management_action
```

注意：

```text
出现“改到、推迟、提前、挪到”等课程时间修改表达时，即使原课程定位不完整，也应先识别为 update_lesson，再通过 ask_clarification 追问原课程定位或缺失字段。
```

注意：

```text
delete_record 和 critical_management_action 虽然拒绝执行，但仍然是可识别高危 intent，不是 unknown。
```

## 字段结构

```json
{
  "reason": "string"
}
```

## 回答策略

### 1. 超出业务边界：直接说明暂不支持

适用：

```text
天气
情感咨询
泛知识
通用写作
生活建议
编程问题
财务/法律/医疗建议
```

回答原则：

```text
不回答具体问题。
不调用外部工具。
简短说明当前系统只处理教练业务操作。
给出可支持的操作方向。
```

### 2. 当前产品未支持但业务相关：说明暂不支持

适用：

```text
课时余额查询
训练计划生成
提醒
体测记录
```

高危管理动作不走这里，应走 `critical_management_action`。

### 3. 表达模糊但可能业务相关：追问澄清

适用：

```text
帮我看下小王
小王那个处理一下
今天弄一下
这个记录一下
```

示例：

```text
你想查询小王近期训练状态，还是查看他的课程安排？
```

## 输出示例

超出业务边界：

```json
{
  "intent": "unknown",
  "confidence": 0.9,
  "reason": "用户询问天气，超出教练业务操作范围。",
  "slots": {
    "reason": "超出当前业务边界"
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "reject",
  "risk_level": "low"
}
```

模糊但可能业务相关：

```json
{
  "intent": "unknown",
  "confidence": 0.72,
  "reason": "用户表达模糊，但可能与学员课程或近期状态有关。",
  "slots": {
    "reason": "业务意图不明确"
  },
  "missing_fields": [],
  "needs_clarification": true,
  "clarification_question": "你想查询小王近期训练状态，还是查看他的课程安排？",
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "ask_clarification",
  "risk_level": "low"
}
```

## 后端动作

```text
ask_clarification
reject
```

## 风险级别

通常：

```text
risk_level = low
```

如果输入包含删除、清空、课时权益、财务、学员主体、系统配置、标准库或批量破坏性动作，不应走 `unknown`。
