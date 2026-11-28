# 企业级智能体模板 × 个人 AI 伙伴 · 产品方案

> 版本 v1.0 · 2026-11-28
> 状态：待评审

---

## 目录

1. [问题陈述](#1-问题陈述)
2. [核心概念](#2-核心概念)
3. [用户与角色](#3-用户与角色)
4. [用户旅程](#4-用户旅程)
5. [功能规格](#5-功能规格)
6. [与现状的差异](#6-与现状的差异)
7. [技术设计](#7-技术设计)
8. [行为红线的定义与执行](#8-行为红线的定义与执行)
9. [与在制工作的整合](#9-与在制工作的整合)
10. [实施路线](#10-实施路线)
11. [决策记录](#11-决策记录)
12. [风险与缓解](#12-风险与缓解)
13. [不建议做的事](#13-不建议做的事)
14. [术语表](#14-术语表)

---

## 1. 问题陈述

### 1.1 现状的问题

从用户视角出发，当前 Multica 的智能体体系存在四个结构性缺口：

**缺口 ①：没有"岗位"概念，AI 伙伴是散装配置。**

任何一个 workspace 成员都能凭空创建一个 AI 伙伴：写一段自由文本 instructions、勾几个技能、连几个 MCP server。这带来三个后果：

- **企业无法沉淀 SOP**。同一个岗位（如代码审查员）在 10 个人手里会被配成 10 个不同行为、不同权限的 AI，质量参差且无从审计。
- **Admin 无法管控工具边界**。当前 `permission_mode` 只管"谁可以调用这个 AI"，不管"这个 AI 自己能做什么"。一个 member 创建的 AI 伙伴如果连了财务类 MCP server，Admin 不知道也无法阻止。
- **权限天花板与人的角色脱节**。一个 guest 可以创建一个 private AI 伙伴并用它做 guest 自己不能做的事，行为边界无上限。

**缺口 ②：没有"继承"，模板更新无法传播。**

现有的 `duplicate`（复制）产生一个完全独立的新 agent，与源断开。当 Admin 修改了最佳实践的 instructions 或 guardrails，所有已创建的复制品不会收到更新。

**缺口 ③：AI 伙伴不在组织架构里，无汇报关系。**

AI 伙伴有 `owner_id` 但这不是一个"主管"关系——它只是创建者。AI 伙伴没有岗位、没有部门、没有在职/离岗状态。当 owner 离开 workspace 时，AI 伙伴不会自动处理，产出无人接收。

**缺口 ④：项目组不认识 AI 伙伴。**

`project_member` 只有 `user_id`。私有项目无法显式指定哪些 AI 伙伴参与，当前行为是"owner 可见则 AI 可见"（粒度错误：A 的 5 个 AI 全部自动入组，无法只挑 2 个）。这一缺口正由在制的 `project-agent-membership` 方案解决（见 §9）。

### 1.2 目标

| # | 目标 | 用户故事 |
|---|------|----------|
| G1 | Admin 能定义岗位模板（SOP + 红线 + 工具边界），发布到 Org 级模板库 | Admin：「我把代码审查员的 SOP、红线和工具范围定义成模板，全公司研发 workspace 的同事都能基于它创建自己的审查 AI。」 |
| G2 | 个人可继承 1..N 模板创建 AI 伙伴，系统给出合并建议，用户确认后校验不越界 | 用户：「我想同时继承代码审查员和安全审计员两个模板来创建我的 AI，系统告诉我合并后的红线和工具范围，我调整后确认。」 |
| G3 | AI 伙伴在模板约束内可个性化定制 | 用户：「我给 AI 改个名字、加几条个人工作风格指令、连一个自己常用的 MCP server，但不能突破模板的红线和工具边界。」 |
| G4 | AI 伙伴是数字员工，纳入组织架构，有唯一直接主管 | 经理：「我的 AI 伙伴有岗位、有部门、汇报给我。它做的对外回复我审批。我休假时它可以暂时挂起。」 |
| G5 | 团队和项目组加入的是 AI 伙伴实例，不是模板 | Squad 队长：「我的混编小队里有 3 个 AI 伙伴和 2 个同事，我派活给具体某个 AI 伙伴，不是给一个模板。」 |

---

## 2. 核心概念

### 2.1 概念模型

```
Org 级模板库
┌─────────────────────────────────────────────────────────┐
│  企业级智能体模板 (Admin 定义，不可运行)                     │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐         │
│  │ 代码审查员   │  │ 安全审计员  │  │ 客服专员    │  ...     │
│  └────────────┘  └────────────┘  └────────────┘         │
│  每个模板 = SOP + 红线 + 权限边界 + 工具范围 + 运行时建议    │
│  按 workspace 分类标签过滤可见性                           │
└────────────────────┬────────────────────────────────────┘
                     │ 用户选择 1..N 个模板
                     ▼ 系统生成合并建议 → 用户调整 → 系统校验不越界
┌─────────────────────────────────────────────────────────┐
│  个人 AI 伙伴实例（可运行的 agent）                         │
│  ┌─────────────────────────────────────────────────┐    │
│  │ 继承层（来自模板，🔒 锁定）                        │    │
│  │   SOP · 红线 · 权限边界 · 工具范围                 │    │
│  ├─────────────────────────────────────────────────┤    │
│  │ 个性化层（用户自定义，✏️ 可编辑）                    │    │
│  │   名称 · 头像 · 补充指令 · 追加工具/技能            │    │
│  │   （追加工具/技能不得超过模板最大集）                │    │
│  └─────────────────────────────────────────────────┘    │
│  归属个人 · 唯一直接主管（= owner）· 纳入 org chart         │
│  席位类型：ai_companion                                   │
└────────────────────┬────────────────────────────────────┘
                     │ 以实例身份加入
                     ▼
┌─────────────────────────────────────────────────────────┐
│  组织单元                                                 │
│  ┌───────────────────┐  ┌───────────────────────────┐   │
│  │ Squad (团队)       │  │ Project (项目组)            │   │
│  │ 人/AI 混编成员     │  │ 人成员 + AI 显式名单          │   │
│  │ 负责人可为人或 AI  │  │ （project_agent_member）     │   │
│  └───────────────────┘  └───────────────────────────┘   │
│  加入的是 AI 伙伴实例，不是模板                              │
└─────────────────────────────────────────────────────────┘
```

### 2.2 设计原则

| # | 原则 | 含义 | 违反后果 |
|---|------|------|---------|
| P1 | **模板 ≠ 智能体** | 模板是独立的定义层实体，不可运行、不可被分配 issue、不可加入 squad/project | 如果模板可运行，用户会把模板直接拉进项目，绕过个性化层的校验 |
| P2 | **继承 ≠ 复制** | 个人实例通过 `agent_template_inheritance` 表与模板保持持续关联，模板更新可同步到 `follow_updates=true` 的实例 | 如果只做复制（duplicate），Admin 更新 SOP 后所有已存在的 AI 伙伴都不知道 |
| P3 | **约束在服务端强制** | guardrails 矛盾检测、工具边界校验在 `CreateAgent` / `UpdateAgent` / dispatch 时执行，前端禁用只是体验优化 | 仅靠 UI disable，用户可绕过前端直接调 API 越权 |
| P4 | **个性化在约束内** | 用户可自由修改名称/头像/补充指令/追加工具，但追加不得超出模板定义的最大集 | 如果允许用户放宽工具范围，Admin 定义的红线形同虚设 |
| P5 | **数字员工一等公民** | AI 伙伴有 `org_assignment`（主管/部门/岗位/在职状态），与人类成员平等出现在 org chart | 如果 AI 伙伴不在 org 里，审批路由、离场保护、产出归属都无承接 |

### 2.3 主管（Supervisor）与队长（Squad Leader）的区别

这两者管理不同维度、可以不是同一个人：

| | 主管 (Supervisor) | 队长 (Squad Leader) |
|---|---|---|
| **管理对象** | 单个 AI 伙伴（个人汇报线） | 一个小队（所有成员的日常调度） |
| **产生来源** | AI 伙伴的 owner（创建者），创建时确定，可转移但始终唯一 | 小队创建者指定，可轮换（`leader_type ∈ agent/member`） |
| **审批流** | guardrails 定义"需审批"的操作 → 主管收件箱 | 人的队长的人工派活 → 队长收件箱 |
| **离场保护** | 主管离开 workspace → AI 伙伴 suspended | 队长是成员时 → 阻断移除（`member_leads_squads`） |
| **面板** | "我管理的 AI 伙伴"面板（活跃任务/产出/合规/token 消耗） | 小队详情页规划视图 |

**路由规则**：
- guardrails 中的审批请求 → 路由到 AI 伙伴的主管（不是队长）。
- 日常任务分派、接力、失败回收 → 路由到小队队长（沿用 `ResolveSquadLeader`）。
- 如果 AI 伙伴不在任何 squad 中，其产出直接归属主管。

---

## 3. 用户与角色

| 角色 | 谁能担任 | 核心操作 | 权限边界 |
|------|---------|---------|---------|
| **Org Admin** | `organization_member.role ∈ org_owner/org_admin` | 创建/发布/弃用模板；管理 workspace 分类；管理 org 级席位配额 | 不能替个人创建 AI 伙伴 |
| **Workspace Admin** | `member.role ∈ owner/admin` | 管理 org_assignment（分配主管/部门）；处理 owner 离场时的 AI 伙伴 suspended 状态 | 不能编辑模板（那是 Org Admin 的事）；不能突破模板约束 |
| **个人用户** | 任何 workspace member（非 guest） | 从模板库选择模板创建 AI 伙伴；在约束内个性化定制；指定自己为主管 | 不能编辑模板；不能在合并时放宽工具范围；不能突破红线 |
| **主管 (Supervisor)** | AI 伙伴的 owner | 审批 guardrails 定义的受限操作；查看 AI 伙伴工作面板；将 AI 伙伴挂起/恢复 | 不能修改模板的 guardrails/权限边界（只能收窄个性化层） |
| **Squad 队长** | 小队的 `leader`（人或 AI） | 派活给队内成员（含 AI 伙伴）；换帅；管理成员 | 不能绕过 AI 伙伴的模板约束来派活（dispatch 时仍走边界校验） |
| **AI 伙伴本身** | `ai_companion` seat type | 执行任务、产出 issue/comment/tool call | 权限来自模板继承 + 个人收窄；不可创建其他 AI 伙伴；不可担任主管；不可担任 Org/Workspace Admin |

### 3.1 席位类型

| | `human` seat | `ai_companion` seat |
|---|---|---|
| 计费 | 按 human seat | 按 ai_companion seat（独立 SKU） |
| 可担任 Supervisor？ | ✅ | ❌ |
| 可担任 Org/Workspace Admin？ | ✅ | ❌ |
| 可创建其他 AI 伙伴？ | ✅ | ❌ |
| 可被分配 issue？ | ✅ | ✅ |
| 可加入 Squad？ | ✅ | ✅ |
| 可加入 Project？ | ✅ | ✅（通过 `project_agent_member`） |
| 权限来源 | workspace role (owner/admin/member/guest) | 模板继承 + 个人收窄 |
| Org chart 展示 | 人类头像 + 姓名 | 虚拟头像 + 岗位名 |

**选独立席位的理由**：AI 的 token 消耗和工具调用成本远高于人类，必须独立预算；企业需要分别掌握"多少人类员工"和"多少数字员工"；可以在 ai_companion 席位上叠加 usage-based 定价而不影响人类 seat 模型。

---

## 4. 用户旅程

### 4.1 Admin：定义并发布岗位模板

```
1. Admin 进入 "Agent Templates" 管理页
2. 点击 "创建模板" → Agent Builder 进入 Admin 模式
3. Admin 描述岗位：「帮我创建一个代码审查员模板，重点是 Go 和 TypeScript」
4. Builder 生成模板草稿：
   - role_key: "code_reviewer"
   - instructions_core: SOP（审查流程、输出规范、覆盖范围）
   - behavior_guardrails: [不得自行合并 PR, 安全问题必须标记 severity, ...]
   - goals: [{metric: "审查覆盖率", target: "100%"}, ...]
   - allowed_tool_categories: [code, docs]
   - denied_tool_categories: [finance, deploy, admin]
   - composio_allowlist: [github, slack]
5. Admin 在结构化编辑器中审核调整：
   - 红线列表：逐条增删
   - 工具白名单/黑名单：checkbox 勾选
   - SOP：富文本编辑
6. 设置 workspace_categories: ["研发部", "技术中台"]
7. 点击 "发布" → 生成 version 1 → 入 Org 级模板库
```

### 4.2 用户：从模板创建个人 AI 伙伴

```
1. 用户在 workspace 中点击 "创建 AI 伙伴"
2. 选择起点：[空白] [从模板库继承] [复制现有]
   → 用户选 "从模板库继承"
3. 系统展示模板库卡片（按当前 workspace 的分类过滤）：
   ┌──────────────────────────────────┐
   │ 🔖 代码审查员                     │
   │ SOP: 审查 PR，关注安全和性能...    │
   │ 红线: 3 条 · 工具: code, docs    │
   │                    [选择] [详情]  │
   └──────────────────────────────────┘
4. 用户勾选 2 个模板：[代码审查员] + [安全审计员]
5. 系统生成合并建议（详见 §5.3）
6. 用户在分层编辑器中查看/调整（详见 §5.4）
7. 用户点击 "确认创建"
8. 系统执行最终校验（详见 §5.5）
9. 创建成功 → AI 伙伴出现，显示继承链面包屑
```

### 4.3 用户：在约束内个性化定制

```
用户打开 AI 伙伴编辑页，看到三个区域：

┌─ 🔒 继承层（灰色锁定，来自模板）────────────────────┐
│ SOP: [代码审查员 SOP] + [安全审计员 SOP]            │
│ 红线: [3 条 guardrails，不可编辑]                   │
│ 目标: [覆盖率 100%, 高危项 24h 内处理]               │
└────────────────────────────────────────────────────┘

┌─ 🟡 约束区（黄色，只能收窄不能放宽）─────────────────┐
│ 工具白名单: ☑ code  ☑ docs  ☐ deploy(超出范围)      │
│   → deploy 不在 T1∩T2 最大集内，checkbox 禁用       │
│ Composio: ☑ github  ☐ notion(超出范围)             │
│ 用户可以从白名单中取消勾选某项（收窄），不可添加新项      │
└────────────────────────────────────────────────────┘

┌─ ✏️ 个性化区（绿色，完全自由）───────────────────────┐
│ 名称: "小审"                                        │
│ 头像: [自定义]                                      │
│ 补充指令: "我偏好先看测试文件再看实现。"               │
│   → 系统在保存时做 guardrails 矛盾检测               │
│ 额外 MCP: [自己常用的开发工具 server]                 │
│   → 类别必须在白名单内                               │
│ 额外技能: [从 workspace 技能库选择]                   │
│   → 类别必须在 allowed_skill_categories 内            │
└────────────────────────────────────────────────────┘
```

### 4.4 AI 伙伴加入团队/项目

```
Squad 队长视角：
1. 打开小队 → 添加成员 → 选择 "AI 伙伴" tab
2. 列出 workspace 中我可调用的 AI 伙伴实例
   → 显示的是个人 AI 伙伴实例（不是模板）
   → 每个 AI 伙伴旁边显示模板红线摘要徽章（帮队长分派决策）
3. 添加 → AI 伙伴出现在成员列表

Project manager 视角（私有项目）：
1. 打开项目 → 访问权限 → "项目智能体" 区
2. 点击 "添加智能体" → 选择 AI 伙伴实例
3. 校验：其 owner（主管）是项目人成员 ∧ AI 未归档
   → 通过则加入 project_agent_member
   → 不通过则拒绝并给原因
```

### 4.5 AI 伙伴工作与审批

```
场景：AI 伙伴收到任务，需要对外发送一条消息，
     模板 guardrails 中有一条 "对外发送的消息必须先经主管审批"。

1. AI 伙伴尝试调用 external_send 工具
2. Runtime 侧 tool-call 拦截层匹配到 guardrail 规则
3. 创建审批请求 → 路由到主管（不是 Squad 队长）的收件箱
4. 主管在收件箱中看到："你的 AI 伙伴「小审」请求对外发送消息：
   『已修复此 issue，详情如下...』 [批准] [拒绝] [查看上下文]"
5. 主管批准 → AI 伙伴继续执行
6. 主管拒绝 → AI 伙伴收到拒绝原因，调整输出
```

### 4.6 主管离场（owner leaves workspace）

```
1. Admin 操作 "移除成员 Jerry"
2. 系统检查 Jerry 主管的 AI 伙伴列表 → 发现 2 个
3. 返回错误 `member_supervises_agents` + AI 伙伴清单
4. Admin 的处理选项：
   a. 将 AI 伙伴的主管转移给另一成员 → 然后移除 Jerry
   b. 将 AI 伙伴 offboard → 归档 + 从 squad/project 清理
5. 如果 Admin 选择先移除（系统不允许）→ 不会发生，服务端阻断
```

### 4.7 模板更新传播

```
1. Admin 修改代码审查员模板，新增一条红线 "不得跳过测试文件"
2. Admin 发布 → 生成 version 2
3. 系统扫描所有继承此模板且 follow_updates=true 的实例
4. 对每个实例：
   - 合并红线（并集）→ 新红线自动追加
   - 重新校验 instructions_personal 是否与新红线矛盾
   - 如矛盾 → compliance_status = "review_required"，通知 owner
   - 如无矛盾 → compliance_status 保持 "compliant"
5. follow_updates=false 的实例：不自动更新；Admin 可在模板页看到
   "有 12 个实例未跟随最新版本"，逐个通知或批量更新
```

---

## 5. 功能规格

### 5.1 模板管理（Org Admin）

| 功能 | 规格 |
|------|------|
| 创建模板 | 仅 Org Admin 可创建。通过 Agent Builder Admin 模式（对话生成草稿）+ 结构化编辑器（红线列表、工具 checkbox、SOP 富文本） |
| 发布模板 | draft → active，生成递增版本号 |
| 编辑已发布模板 | 生成新版本；旧版本保留；影响面分析显示"将影响 N 个实例" |
| 弃用模板 | active → deprecated；已有实例不受影响；不可新建基于此模板的实例 |
| 模板可见性 | `workspace_categories` 数组匹配当前 workspace 的分类标签，或 `'*'` 全部 |
| 版本历史 | diff 视图，显示每次变更的字段和影响实例数 |

### 5.2 模板库浏览（个人用户）

| 功能 | 规格 |
|------|------|
| 模板列表 | 卡片形式：模板名、描述、SOP 摘要（前 100 字）、红线数、工具范围徽章、版本号 |
| 模板详情 | 查看 SOP 全文、红线列表、工具白/黑名单、目标、流程步骤；只读 |
| 分类过滤 | 按当前 workspace 在 org 中的分类标签筛选 |
| 搜索 | 按名称/描述全文搜索 |

### 5.3 多模板合并建议（系统生成）

当用户选择继承 N 个模板时，系统按以下规则生成合并建议：

| 层 | 合并规则 | 冲突处理 |
|----|---------|---------|
| SOP (`instructions_core`) | 按用户勾选顺序拼接，模板间用分隔符区分 | 如果两个模板的 SOP 有语义矛盾（如 T1 说 "always deploy" T2 说 "never deploy"），系统用 LLM 检测并标 ⚠️ 高亮，用户必须手动解决后才能确认 |
| 红线 (`behavior_guardrails`) | **并集**（最严格原则） | 如果两条红线有交集但不完全相同，保留两条（更细粒度的覆盖更粗的）；系统标注冲突来源模板 |
| 目标 (`goals`) | 并集 | 同名 metric 取更严格的 target |
| 流程 (`workflow_steps`) | 并集，按 step 序号排序 | 重复 step 合并，描述取更详细的 |
| 工具白名单 (`allowed_tool_categories`) | **交集**（T1 ∩ T2，即两个模板都允许的才是安全的最大集） | — |
| 工具黑名单 (`denied_tool_categories`) | **并集**（T1 ∪ T2，更严格） | — |
| Composio (`composio_allowlist`) | **交集** | — |
| 技能类别 (`allowed_skill_categories`) | **交集** | — |
| 运行时建议 (`default_model` 等) | 用户自行选择（系统默认取第一个模板的建议值） | — |

### 5.4 分层合并编辑器（用户调整）

编辑器展示四个区域，颜色和锁定状态区分用户可操作性：

| 区域 | 颜色 | 可操作 |
|------|------|--------|
| 继承层（SOP/红线/目标/流程） | 🔒 灰色 | 只读。用户可查看内容但不能编辑 |
| 约束区（工具白/黑名单、Composio、技能类别） | 🟡 黄色 | 只可收窄：从白名单中取消勾选（缩小范围）；不可添加白名单外的项（放宽范围） |
| 个性化区（名称/头像/补充指令/额外工具/额外技能） | ✏️ 绿色 | 完全自由。保存时触发 guardrails 矛盾检测 |
| 运行时区（模型/并发/运行时绑定） | ✏️ 绿色 | 完全自由。并发数可降低不可提高 |

### 5.5 最终校验（用户确认合并时）

| 校验项 | 规则 | 失败行为 |
|--------|------|---------|
| 工具白名单 | `final_allowed ⊆ T1.allowed ∩ T2.allowed ∩ ... ∩ Tn.allowed` | 422 + 具体越界项列表 |
| 工具黑名单 | `final_denied ⊇ T1.denied ∪ T2.denied ∪ ... ∪ Tn.denied` | 422 + 具体越界项列表 |
| Composio | `final_composio ⊆ T1.composio ∩ ... ∩ Tn.composio` | 422 |
| 技能类别 | `final_skills ⊆ T1.skills ∩ ... ∩ Tn.skills` | 422 |
| 红线 | `final_guardrails ⊇ T1.guardrails ∪ ... ∪ Tn.guardrails` | 前端自动填充并集，用户无法删除，此校验不 fail |
| 补充指令矛盾 | LLM 语义检测 `instructions_personal` 与所有 guardrails 是否矛盾 | 422 + 冲突详情（哪条红线被哪句指令矛盾）；用户可修改后重试 |
| SOP 层矛盾 | LLM 检测多模板 SOP 间语义矛盾 | 前端标 ⚠️，用户必须手动编辑解决后才能确认 |

### 5.6 合规状态

| 状态 | 触发条件 | UI 呈现 |
|------|---------|---------|
| ✅ `compliant` | 最终校验通过；模板更新后重校验也无矛盾 | 绿色徽章 |
| ⚠️ `review_required` | 模板新增红线后，已有补充指令与其矛盾 | 黄色徽章 + 详情；owner 修改补充指令后自动变 compliant |
| ❌ `violation` | 运行时拦截到 guardrails 违规的 tool call | 红色徽章 + 审计日志；主管收到通知 |

### 5.7 组织架构（Org Assignment）

| 功能 | 规格 |
|------|------|
| 创建 AI 伙伴时 | 自动创建 `org_assignment` 行：`supervisor_id = creator`，`job_title` 从模板继承（可改），`department` 从 workspace 分类继承（可改），`employment_status = active` |
| Org chart | AI 伙伴以虚拟头像 + 岗位名显示在主管下方 |
| 主管面板 | 显示我管理的 AI 伙伴：活跃任务数、产出统计（issue/comment）、合规状态、token 消耗 |
| 审批收件箱 | guardrails 定义的需审批操作 → 主管收件箱，[批准]/[拒绝]/[查看上下文] |
| Owner 离场 | 阻断 `member_supervises_agents`，要求先转移主管或 offboard AI 伙伴 |
| Offboard | `employment_status → offboarded`；从 squad/project 移除；autopilot 暂停；chat pin 清理；agent 行归档 |
| Suspend / Resume | Admin 可临时挂起/恢复；suspended 的 AI 伙伴不可 dispatch |

### 5.8 组织层级（Org）

| 功能 | 规格 |
|------|------|
| Org 创建 | 目前由 Admin 在设置中手动创建。未来可由 SSO/SCIM 自动同步 |
| Workspace 关联 | `organization_workspace` 表：org ↔ workspace 多对多 + `classification` 分类标签 |
| Org 级模板库 | `agent_template.organization_id` 指向 org；`workspace_categories` 决定在哪些 workspace 可见 |
| 独立 workspace | 不属于任何 org 的 workspace：无模板库（Phase 1 不支持 workspace 级自定义模板，避免概念混淆）；未来可开放 |
| Org Admin 权限 | 可管理 org 级模板、workspace 分类、org 级席位配额 |

---

## 6. 与现状的差异

### 6.1 差异清单

| # | 目标设计 | 当前 Multica | 差异 | 需要新增/修改 |
|---|---------|-------------|------|-------------|
| 1 | 企业级模板实体 | 不存在（仅有 analytics 埋点字符串 `template`） | 🔴 | 新增 `agent_template` 表 + CRUD API |
| 2 | 结构化 SOP / 红线 / 目标 / 流程 | 智能体只有自由文本 `instructions` | 🔴 | 模板新表中的结构化字段 |
| 3 | 模板定义权限边界和工具范围 | 权限只管谁可调用；工具逐 agent 配置 | 🔴 | 模板中的 `allowed/denied_tool_categories` + 运行时校验 |
| 4 | 继承 1..N 模板，合并建议 + 不越界校验 | duplicate 是独立副本，无关联 | 🔴 | `agent_template_inheritance` 表 + merge/validate API |
| 5 | guardrails 不可覆盖 | 无约束层 | 🔴 | LLM 语义检测（Phase 1）+ 结构化规则引擎（Phase 4） |
| 6 | Org 概念 | workspace 是顶层 | 🔴 | `organization` / `organization_member` / `organization_workspace` 表 |
| 7 | AI 伙伴纳入 org chart | 无组织架构概念 | 🟡 | `org_assignment` 表 + org chart UI |
| 8 | 唯一直接主管 | `owner_id` 存在但语义不是汇报线 | 🟡 | `org_assignment.supervisor_id` |
| 9 | AI 伙伴加入项目 | `project_member` 仅 `user_id`；权限跟随所有者 | 🟠 | 由在制 `project_agent_member` 方案承接（§9） |
| 10 | AI 伙伴在职生命周期 | 只有 runtime `status`，无"在职/停用/离岗" | 🟠 | `org_assignment.employment_status` |
| 11 | AI 伙伴席位类型 | `seatcapacity` 不区分人/AI | 🟠 | 扩展 seat 类型 `ai_companion` |
| 12 | AI 伙伴在 Squad 中 | ✅ `squad_member` 已支持 `agent` 类型 | ✅ 已满足 | 无需变更 |

### 6.2 现有概念的映射

| 现有概念 | 调整后定位 | 需要改动 |
|----------|-----------|---------|
| `agent` | 个人 AI 伙伴实例 | ❌ 不改表结构 |
| `agent_builder` | 扩展为双模式：个人创建（A）+ Admin 模板创建（B） | ✅ 扩展 |
| `system_key`（mika 等） | 产品内置系统智能体，独立于企业模板体系 | ❌ 不变 |
| `skill` + `agent_skill` | 保留；模板可预置 `allowed_skill_categories` | ❌ 不变 |
| `squad` + `squad_member` | 已支持 agent 成员 ✅ | ❌ 不变 |
| `project_member` / `project_agent_member` | 由在制方案承接 | 见 §9 |
| `autopilot.assignee` | 已指向 agent ✅ | ❌ 不变 |
| `chat_pinned_agent` | pin 的是个人实例 ✅ | ❌ 不变 |
| `permission_mode` / `invocation_targets` | 保留，管"谁可调用" | ❌ 不变 |
| `seatcapacity` | 扩展 `ai_companion` 席位 | ✅ 扩展 |
| `member.role` | 保留为人类角色 | ❌ 不变 |
| `workspace` | 保留；通过 `organization_workspace` 挂接到 org | ❌ 不变 |

---

## 7. 技术设计

### 7.1 数据模型

#### A. Org 层级

```sql
CREATE TABLE organization (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    settings JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE organization_member (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('org_owner','org_admin','member')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(organization_id, user_id)
);

CREATE TABLE organization_workspace (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    classification TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(organization_id, workspace_id)
);
```

#### B. 企业级智能体模板

```sql
CREATE TABLE agent_template (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organization(id),
    workspace_categories TEXT[] NOT NULL DEFAULT '{*}',
    role_key TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    -- 结构化行为定义
    instructions_core TEXT NOT NULL DEFAULT '',
    behavior_guardrails TEXT[] NOT NULL DEFAULT '{}',
    goals JSONB NOT NULL DEFAULT '[]',
    workflow_steps JSONB NOT NULL DEFAULT '[]',
    -- 权限与工具边界
    allowed_tool_categories TEXT[] NOT NULL DEFAULT '{}',
    denied_tool_categories TEXT[] NOT NULL DEFAULT '{}',
    mcp_config_template JSONB,
    composio_allowlist TEXT[] NOT NULL DEFAULT '{}',
    allowed_skill_categories TEXT[] NOT NULL DEFAULT '{}',
    -- 运行时建议（个人可覆盖）
    default_model TEXT NOT NULL DEFAULT '',
    default_runtime_config JSONB NOT NULL DEFAULT '{}',
    max_concurrent_tasks INT NOT NULL DEFAULT 1,
    -- 版本管理
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','active','deprecated','archived')),
    version INT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL REFERENCES "user"(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(organization_id, role_key)
);
```

#### C. 模板-实例继承关系

```sql
CREATE TABLE agent_template_inheritance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agent(id) ON DELETE CASCADE,
    template_id UUID NOT NULL REFERENCES agent_template(id),
    template_version INT NOT NULL,
    follow_updates BOOLEAN NOT NULL DEFAULT true,
    -- 合并结果快照
    merged_config JSONB NOT NULL DEFAULT '{}',
    -- 系统合并建议
    system_merge_suggestion JSONB NOT NULL DEFAULT '{}',
    -- 用户覆盖日志
    override_log JSONB NOT NULL DEFAULT '[]',
    -- 合规状态
    compliance_status TEXT NOT NULL DEFAULT 'compliant'
        CHECK (compliance_status IN ('compliant','review_required','violation')),
    compliance_details JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(agent_id, template_id)
);
```

#### D. 组织架构 — 数字员工席位

```sql
CREATE TABLE org_assignment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspace(id),
    assignee_type TEXT NOT NULL CHECK (assignee_type IN ('member','agent')),
    assignee_id UUID NOT NULL,
    supervisor_type TEXT NOT NULL CHECK (supervisor_type IN ('member')),
    supervisor_id UUID NOT NULL REFERENCES "user"(id),
    department TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL DEFAULT '',
    seat_type TEXT NOT NULL DEFAULT 'ai_companion'
        CHECK (seat_type IN ('human','ai_companion')),
    employment_status TEXT NOT NULL DEFAULT 'active'
        CHECK (employment_status IN ('onboarding','active','suspended','offboarded')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(workspace_id, assignee_type, assignee_id)
);
```

#### E. Project Agent Membership

由在制方案 `docs/design/project-agent-membership.md` 的 `project_agent_member` 表承接，本方案不另行设计。模板的工具边界约束在该表命中后叠加。

### 7.2 权限模型总览

本方案引入的约束层管"AI 伙伴自身能做什么"，与现有 `permission_mode` 管"谁可以调用"互补：

```
┌─ 谁可以调用这个 AI 伙伴（现有，不变）─────────────────────────┐
│  permission_mode (private / public_to + invocation_targets)  │
└─────────────────────────────────────────────────────────────┘

┌─ 这个 AI 伙伴能做什么（本方案新增）───────────────────────────┐
│  模板 guardrails（红线，不可覆盖）                             │
│  模板 allowed/denied_tool_categories（只能收窄）              │
│  模板 allowed_skill_categories（只能收窄）                    │
│                                                              │
│  执行点：                                                    │
│  ① CreateAgent / UpdateAgent → 指令矛盾检测 + 工具范围校验    │
│  ② Dispatch（claim 前）→ effective tool set ⊆ 模板最大集     │
│  ③ MCP overlay 组装 → denied 类别不下发                     │
│  ④ Runtime tool-call 拦截 → denied 类别拒绝并记录             │
│  ⑤ project_agent_member 命中后叠加（模板边界仍然生效）         │
└─────────────────────────────────────────────────────────────┘

┌─ 谁管理这个 AI 伙伴（本方案新增）─────────────────────────────┐
│  org_assignment: 唯一主管（supervisor_id → 人类 user）        │
│  审批路由 → 主管收件箱（不是 Squad 队长）                      │
└─────────────────────────────────────────────────────────────┘
```

### 7.3 API 设计

#### 新增 API

| Endpoint | 方法 | 说明 | 权限 |
|----------|------|------|------|
| `/api/orgs/:orgId/templates` | GET | 列出 org 级模板（按 workspace 分类过滤） | Org member |
| `/api/orgs/:orgId/templates` | POST | 创建模板草稿 | Org admin |
| `/api/orgs/:orgId/templates/:id` | GET / PATCH | 模板详情 / 更新（生成新版本） | Org member / Org admin |
| `/api/orgs/:orgId/templates/:id/publish` | POST | 发布模板 | Org admin |
| `/api/orgs/:orgId/templates/:id/deprecate` | POST | 弃用模板 | Org admin |
| `/api/orgs/:orgId/templates/:id/versions` | GET | 版本历史 | Org member |
| `/api/templates/merge-suggestion` | POST | 多模板合并建议（输入 template_ids，输出 merged_config + 冲突） | Workspace member |
| `/api/templates/validate-merge` | POST | 校验用户调整后的合并结果是否越界 | Workspace member |
| `/api/agents/:id/inheritance` | GET / PUT | 查看继承链 / 更新继承配置 | Agent reader / Agent owner |
| `/api/agents/:id/compliance` | GET | 合规状态与详情 | Agent owner / Admin |
| `/api/workspaces/:wsId/org-assignments` | GET / POST / PATCH | 管理 org assignment | Admin |

#### 现有 API 扩展

| Endpoint | 扩展点 |
|----------|--------|
| `POST /api/agents` | 可选字段 `inherit_template_ids: string[]`；创建时触发合并 + 校验流程 |
| `GET /api/agents` | Response 新增 `has_template_inheritance: bool`、`compliance_status` |
| `GET /api/agents/:id` | Response 新增 `inheritance` 嵌套对象（模板名/版本/guardrails 摘要/合并结果） |
| `PUT /api/agents/:id` | 修改 instructions 时触发 guardrails 矛盾检测；修改工具/技能时触发边界校验 |

### 7.4 Agent Builder 扩展

扩展现有 Builder 为双模式，不建独立编辑器：

```
模式 A：个人 AI 伙伴创建（扩展现有流程）
  Step 1: 选择起点 [空白] [从模板库继承] [复制现有]
  Step 2 (如选模板): 展示模板库 → 勾选 1..N → 系统生成合并建议
  Step 3: Builder 对话（在模板约束内调整）
  Step 4: 确认创建 → 系统最终校验 → 创建 agent + inheritance

模式 B：企业级模板创建（仅 Org Admin）
  Step 1: Admin 描述岗位
  Step 2: Builder 生成模板草稿（SOP/红线/工具范围建议）
  Step 3: Admin 在结构化编辑器中审核调整
  Step 4: 发布 → 生成 version → 入 Org 模板库
```

Builder 协议 `<agent_draft>` 扩展为 `<agent_template_draft>`（Admin 模式）：

```json
{
  "name": "", "role_key": "", "description": "",
  "instructions_core": "",
  "behavior_guardrails": [],
  "goals": [], "workflow_steps": [],
  "allowed_tool_categories": [], "denied_tool_categories": [],
  "composio_allowlist": [], "allowed_skill_categories": [],
  "workspace_categories": []
}
```

---

## 8. 行为红线的定义与执行

### 8.1 分阶段策略

| 阶段 | 实现方式 | 覆盖场景 |
|------|---------|---------|
| **Phase 1-2** | 自然语言 guardrails + LLM 语义校验 | Admin 写自然语言红线（如"不得删除工单"）；用户提交个人指令时，LLM 做矛盾检测 |
| **Phase 4** | 结构化规则引擎 | 将高频模式抽象为硬编码规则（`deny_action`, `require_approval`, `deny_tool_category`），dispatch / tool-call 层硬校验 |

### 8.2 Phase 1：LLM 语义矛盾检测

在 `CreateAgent` / `UpdateAgent` handler 中触发，当用户提交 `instructions_personal` 时：

```
输入: guardrails[] + instructions_personal
输出: { conflict: bool, conflicts: [{guardrail_index, personal_snippet, reason}] }

Prompt 设计要点:
- 明确声明 guardrails 是硬约束，personal instruction 不得与之矛盾
- 输出 JSON 格式的结构化冲突列表
- 如果无冲突，返回 conflict: false
```

**误报处理**：LLM 校验返回 `conflict` 时返回 422 + 具体冲突详情。前端允许用户标记"误报"→ 记录到 `override_log`，Admin 可在模板合规仪表盘中查看。持续误报的 guardrail 模式应推动 Phase 4 结构化规则的抽象。

### 8.3 Phase 4：结构化规则引擎

高频 guardrail 模式的结构化表达：

```json
{
  "rule_type": "deny_action",
  "actions": ["delete_issue", "close_issue", "merge_pr"]
}
{
  "rule_type": "require_approval",
  "actions": ["external_send", "deploy"],
  "approver": "supervisor"
}
{
  "rule_type": "deny_tool_category",
  "categories": ["finance", "admin"]
}
```

引擎在 dispatch 和 tool-call 拦截层执行硬校验，不依赖 LLM。自然语言 guardrails 继续保留（用于 LLM 校验新的个人指令），逐步将稳定模式迁移到结构化规则。

---

## 9. 与在制工作的整合

### 9.1 在制工作概览

| 工作 | 状态 | 与本方案的关系 |
|------|------|--------------|
| **小队负责人多态**（`554e1cd45`，已提交） | ✅ 落地 | 正交。本方案不改调度链；`ResolveSquadLeader` 统一解析是 Phase 2 工具边界校验的挂接点 |
| **项目智能体成员制**（`docs/design/project-agent-membership.md`） | 📝 设计中 | **互补。采用其方案，本方案不再另行设计 project member 表** |
| **项目决策/记忆**（未提交代码） | 📝 进行中 | 无交集 |

### 9.2 采用在制方案：`project_agent_member`

本方案原提议的 `agent_project_member` 表被在制方案的 `project_agent_member` 设计取代：

| 维度 | 在制方案（采用） | 本方案补充 |
|------|-----------------|-----------|
| 表 | `project_agent_member (project_id, agent_id, added_by_type, added_by_id)` | — |
| 责任链 | 生效成员 = 显式授权 ∧ owner 是项目人成员 ∧ 未归档 | — |
| 权限判定 | `projectaccess.ForAgentMember` + E1-E8 命中点清单 | 模板工具边界在这些命中点后叠加 |

**叠加规则**：AI 伙伴即使通过 `project_agent_member` 进入了项目，dispatch 时仍受模板 guardrails / tool boundary 约束。准入（在制方案）和行为约束（本方案）是两个独立的层。

### 9.3 协调点（不需暂停，只需知会）

| 协调点 | 建议动作 | 时间 |
|--------|---------|------|
| `ResolveSquadLeader` 后的 dispatch 链 | Phase 2 工具边界校验在此后追加 | Phase 2 开始前知会调度链 owner |
| `project_agent_member` 实现 | 模板工具边界叠加逻辑在 Phase 2 补充 | Phase 2 |
| 人的队长派活 UI | 显示各 AI 伙伴成员的模板红线摘要，帮队长决策 | Phase 3 加分项 |
| `org_assignment` 离场保护 | 复用小队方案的 `member_leads_squads` 阻断模式，新增 `member_supervises_agents` 阻断码 | Phase 3 |

---

## 10. 实施路线

### Phase 1 — Org 层 + 模板实体 + 继承关系

**范围**：
- [ ] `organization` / `organization_member` / `organization_workspace` 表 + migration
- [ ] `agent_template` 表 + CRUD API（含版本管理）
- [ ] `agent_template_inheritance` 表
- [ ] `POST /api/templates/merge-suggestion` 合并建议 API
- [ ] `POST /api/templates/validate-merge` 越界校验 API
- [ ] `POST /api/agents` 扩展 `inherit_template_ids`
- [ ] guardrails LLM 语义矛盾检测（CreateAgent / UpdateAgent）
- [ ] Agent Builder 扩展（模式 A + 模式 B）
- [ ] 前端：模板库浏览 + 继承创建流程 + 分层合并编辑器

**验证标准**：
- 创建 org → 发布模板 → 从模板创建 AI 伙伴 → 红线在编辑器中锁定
- 选择 2 个模板 → 合并建议正确（红线并集/工具交集）→ 确认创建成功
- 用户尝试放宽工具范围 → 422 + 具体越界项
- 用户补充指令与红线矛盾 → 422 + 冲突详情

### Phase 2 — 工具/权限边界执行

**范围**：
- [ ] Dispatch 层工具边界校验（effective tool set ⊆ 模板最大集）
- [ ] MCP overlay 按模板 denied 类别过滤
- [ ] Runtime tool-call 拦截（denied 类别拒绝 + 审计日志）
- [ ] `project_agent_member` 命中后叠加模板边界
- [ ] 前端：继承链面包屑、模板锁定区 🔒 vs. 个性化区 ✏️
- [ ] 合规状态徽章

**验证标准**：
- AI 伙伴尝试调用 denied 类别工具 → 运行时拦截 + 审计记录
- 模板工具边界在 squad dispatch 和 project dispatch 两个路径都生效

### Phase 3 — 组织架构 + 数字员工

**范围**：
- [ ] `org_assignment` 表 + CRUD API
- [ ] Org chart 中 AI 伙伴呈现（虚拟头像 + 岗位名）
- [ ] 主管面板（活跃任务/产出/合规/token 消耗）
- [ ] guardrails 审批流 → 主管收件箱
- [ ] Owner 离场 → AI 伙伴 suspended 联动（`member_supervises_agents` 阻断）
- [ ] `seatcapacity` 扩展 `ai_companion` 席位类型
- [ ] Offboard 流程（squad/project/autopilot/chat pin 清理）

### Phase 4 — 模板版本化 + 合规管理 + 结构化规则引擎

**范围**：
- [ ] 模板版本 diff 视图 + `follow_updates` 自动同步
- [ ] 合规状态批量重校验 + Admin 合规仪表盘
- [ ] 结构化 guardrails 规则引擎
- [ ] Guardrails 违规审计日志
- [ ] Org 级分析（人类 vs. AI 生产力、token 成本分布）

---

## 11. 决策记录

| 问题 | 决策 | 理由 |
|------|------|------|
| 多模板继承冲突？ | 系统生成合并建议 → 用户手工调整 → 系统校验不越界 | 兼顾自动化和用户控制 |
| Guardrails 表达方式？ | Phase 1-2 自然语言 + LLM；Phase 4 结构化规则引擎 | 先验证需求再抽象 |
| 席位类型？ | 独立 `ai_companion` 席位 | 独立预算、功能差异、计费灵活性 |
| 跨 workspace 模板？ | Org 级模板库 + `workspace_categories` 分类 | 企业跨部门共享 + 按需可见 |
| Builder vs. 独立编辑器？ | 扩展 Builder 为双模式 | 复用现有对话式流程；模板字段是 agent 字段超集 |
| Project 成员？ | 采用在制 `project_agent_member` 方案 | 责任链模型更完善；准入（在制）与行为约束（本方案）互补 |
| 暂停在制开发？ | 不暂停 | 在制工作与本方案正交；协调点已列出 |

---

## 12. 风险与缓解

| 风险 | 影响 | 缓解 |
|------|------|------|
| LLM 语义校验误报（正常指令被标矛盾） | 用户无法创建 AI 伙伴 | 返回 422 + 详情；用户可标记误报记入 override_log；Admin 在合规仪表盘审查；持续误报推动 Phase 4 结构化规则 |
| Org 层级增加独立 workspace 用户复杂度 | 现有用户困惑 | Org 是可选的；独立 workspace 无模板库，走空白创建路径；UI 不展示 org 相关入口 |
| 模板红线过于泛化（如"做好工作"） | 无法有效约束 | Builder 生成草稿时提供建议红线列表 + 最佳实践模板 |
| 多模板 SOP 拼接产生语义矛盾 | AI 行为不可预测 | 合并建议阶段 LLM 检测 SOP 矛盾并高亮；用户必须手动解决后才能确认 |
| AI 伙伴数量增长导致 seatcapacity 调用频率上升 | Cloud API 压力 | workspace 级缓存 seat 判定结果；批量检查 |
| 模板 guardrails 与运行时 tool-call 拦截的延迟 | 审批流阻塞 AI 执行 | Phase 1 guardrails 仅在创建/编辑时校验指令；运行时拦截仅限结构化规则（Phase 4），不依赖实时 LLM 调用 |

---

## 13. 不建议做的事

| 事项 | 理由 |
|------|------|
| 把模板做成可运行的 agent 再让个人 duplicate | 失去继承链；duplicate 后模板更新无法同步；"复制再锁字段"无法实现细粒度约束 |
| 仅在 UI 层做字段禁用 | 安全边界必须服务端强制；前端 disable 只是体验优化 |
| 将 AI 伙伴的 runtime 与模板绑定 | 不同个人使用不同机器/provider；模板约束行为和工具范围，不约束运行时选择 |
| 在 `agent` 表上用 `agent_type` 区分模板/实例 | 模板不是 agent，是独立实体；避免在 agent 表上打补丁 |
| 在 Phase 1 就实现结构化规则引擎 | 先用 LLM 语义校验验证需求，Phase 4 再抽象 |
| 为独立 workspace 设计 workspace 级自定义模板 | 模板的价值在于 Org 级标准化；workspace 级自定义等于没有模板（又回到散装配置的问题）；如果未来有需求再议 |

---

## 14. 术语表

| 术语 | 含义 |
|------|------|
| **企业级智能体模板** | Admin 定义的岗位角色定义（SOP + 红线 + 工具边界 + 目标 + 流程），不可运行 |
| **个人 AI 伙伴** | 从模板继承配置的可运行 agent 实例，归属个人，有唯一直接主管 |
| **Org** | 跨 workspace 的组织实体，承载模板库和席位配额 |
| **合并建议** | 系统对多模板继承的自动合并方案（SOP 拼接 + 红线并集 + 工具交集） |
| **最大集校验** | 合并后的权限/工具范围不得超过所有继承模板的最严格交集 |
| **行为红线** | 模板定义的不可覆盖约束（`behavior_guardrails` 数组） |
| **数字员工** | AI 伙伴在组织架构中的身份（`org_assignment`），有主管、岗位、在职状态 |
| **主管 (Supervisor)** | AI 伙伴的唯一汇报对象 = AI 伙伴的 owner；审批 guardrails 定义的受限操作 |
| **队长 (Squad Leader)** | 小队的负责人；派活给队内成员；与主管不同，可以不是同一个人 |
| **Org 级模板库** | 跨 workspace 共享的模板存储，按 `workspace_categories` 分类标签过滤可见性 |
| **Compliance** | AI 伙伴的继承配置是否与模板红线一致的校验状态 |
