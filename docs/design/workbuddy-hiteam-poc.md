# WorkBuddy × HiTeam POC 产品与技术方案

> 状态：v1 POC 方案
> 日期：2026-12-10
> 结论：选择 WorkBuddy 作为对话入口，HiTeam 作为任务与智能体执行系统。通过本地 MCP 服务和一张受控任务卡实现 "对话 -> 确认创建任务 -> 智能体执行 -> 回看状态"。POC 不修改 HiTeam 后端，DSH 继续作为 HiTeam 可用的执行运行时。

---

## 1. 选择结论

### 1.1 为什么选 WorkBuddy

本机环境已经同时具备 WorkBuddy 和 DSH。两者不是同一层的产品：

| 方案 | 产品角色 | POC 实现成本 | 用户价值 | 结论 |
| --- | --- | --- | --- | --- |
| WorkBuddy | 员工日常对话与工作入口 | 中：本地 MCP 服务 + MCP App 卡片 | 高：直接验证 "聊完就能推进工作" | 选为 POC 入口 |
| DSH | HiTeam 支持的智能体运行时 | 低：已有运行时接入 | 主要是替换执行器，不解决用户从哪里发起工作 | 用于 HiTeam 侧执行，不重复搭入口 |

选择 WorkBuddy 不是因为技术差异很小，而是因为**产品差异足够大，同时 WorkBuddy 已经提供了可实现的最小扩展点**：

- 支持 `workbuddy://` 深链。
- 支持自定义 MCP 配置。
- 支持基于 `_meta.ui.resourceUri` 的交互式 MCP App。
- 有稳定、已有的用户入口，不需要先教育用户安装 HiTeam 专用客户端。

本地方案按 WorkBuddy 5.12.3 和当前 MCP App 行为设计。WorkBuddy 升级后需要重新验证自定义 MCP 配置和卡片资源协议。

### 1.2 POC 一句话承诺

**用户在 WorkBuddy 里把一件事聊清楚后，可以确认创建对应的 HiTeam 任务；之后继续在 WorkBuddy 看进度摘要，需要完整协作和执行记录时回到 HiTeam。**

### 1.3 产品边界

WorkBuddy 负责：

- 理解自然语言和当前对话上下文。
- 帮用户把模糊讨论收敛成目标、第一步和交付物。
- 展示紧凑的任务预览卡和状态卡。
- 保留原始对话，让用户可以继续追问。

HiTeam 负责：

- 保存任务的事实状态、负责人、项目、讨论和执行历史。
- 分配智能体和运行时。
- 执行工作并记录每次运行。
- 提供完整任务页、运行日志和后续协作入口。

POC 中不把两个系统做成同一套数据模型，不做整段聊天双向同步，也不把完整 HiTeam 页面塞进 WorkBuddy。

---

## 2. POC 目标与成功标准

### 2.1 验证假设

1. 用户是否愿意在 WorkBuddy 对话中，把一次性问答升级成可跟踪任务。
2. 用户是否能理解 "WorkBuddy 发起、HiTeam 执行" 的分工，而不把两个产品看成重复工具。
3. 一张任务卡是否足以完成从对话上下文到 HiTeam 任务的交接。
4. 用户是否会因为状态能回到 WorkBuddy 查看，而更多使用 HiTeam 智能体。

### 2.2 成功标准

| 指标 | POC 目标 |
| --- | --- |
| 首次配置 | 熟悉开发的体验用户 10 分钟内完成 MCP 连接 |
| 主链路完成率 | 打开任务预览的用户中，至少 50% 完成创建 |
| 操作成本 | 从预览卡出现到任务创建，只需一次明确点击 |
| 创建准确性 | 10 次演示创建中，0 次静默误创建、0 次重复任务 |
| 状态可理解性 | 用户能区分 "任务状态" 和 "本次运行状态" |
| 回访 | 至少一半体验用户在一次创建后，再次从 WorkBuddy 查询任务状态 |
| 品牌认知 | 5 位体验用户中至少 4 位能说出 "WorkBuddy 发起，HiTeam 执行和留痕" |

指标只用于验证体验，不用于证明正式上线效果。POC 日志只记录事件名、任务 ID、代理耗时和结果分类，不记录聊天正文、PAT 或任务描述。

---

## 3. 用户体验设计

### 3.1 总体流程

```mermaid
sequenceDiagram
    participant U as 用户
    participant W as WorkBuddy
    participant B as HiTeam Bridge
    participant H as HiTeam

    U->>W: 描述一件需要推进的工作
    W->>B: 生成任务预览，不写入
    B->>H: 读取工作区、项目和智能体
    B-->>W: 返回任务预览数据
    W-->>U: 展示 HiTeam 任务卡
    U->>W: 点击 "创建任务"
    W->>B: 提交预览令牌
    B->>H: 创建任务并分配智能体
    H-->>B: 返回任务 ID 和链接
    B-->>W: 返回创建结果
    W-->>U: 卡片变为 "运行中" 或 "等待运行"
    U->>W: 追问任务进展
    W->>B: 查询任务和运行状态
    B->>H: 读取任务与运行记录
    B-->>W: 返回状态摘要
    W-->>U: 展示状态卡和 HiTeam 链接
```

设计上只有两个主动作：

1. **WorkBuddy 自动生成预览。** 这是只读操作，不创建任务，不要求用户先学会说某个命令。
2. **用户点击 "创建任务"。** 这是唯一会写入 HiTeam 的动作，必须由人触发。

### 3.2 触发原则

WorkBuddy 在以下情况生成任务预览：

- 对话中出现一项持续性的工作，而不是一次性问答复述。
- 工作需要有明确负责人、交付物、截止时间或后续跟踪。
- 用户说 "安排一下"、"跟进"、"整理成任务"、"交给智能体"、"下周给我"。
- 已有讨论足以生成一个可编辑的任务草案。

以下情况不生成任务卡：

- 用户只是在提问、解释概念、比较方案或要求头脑风暴。
- 用户明确说 "先不要创建"、"只在这里聊"。
- 缺少可描述的目标，不能形成有意义的任务标题。
- HiTeam 连接不可用，且无法给出明确的恢复路径。

WorkBuddy 可以主动建议创建，但不能替用户做写入决定。自然语言里说 "可以" 不足以视为创建确认；POC 要求由用户点击卡片按钮。

### 3.3 品牌与责任边界

两个品牌通过角色而不是大面积装饰保留：

- 卡片顶部显示 `WorkBuddy 发起 · HiTeam 执行`。
- 预览按钮写 "创建任务"，不写含糊的 "开始"。
- 创建结果卡始终提供 "查看 HiTeam"。
- WorkBuddy 继续承载对话；HiTeam 继续承载任务详情、运行记录和团队协作。
- 不在 WorkBuddy 中复制完整任务页，也不在 HiTeam 中复制整套对话。

用户应该形成一个稳定心智：**在 WorkBuddy 想清楚，在 HiTeam 接住并完成。**

---

## 4. 用户视角 Case

### 4.1 Case A：从一段业务讨论创建任务并让智能体执行

#### 场景

产品或客户成功负责人正在 WorkBuddy 里分析流失客户反馈。信息已经足够多，但还停留在对话中。

#### 用户在 WorkBuddy 输入

> 最近 20 个流失客户里，有 14 个提到新员工入职流程太复杂。帮我收敛成一件能推进的事，先给出第一步，再安排成长助手整理行动清单，下周一前给我。

#### WorkBuddy 回复

> 我建议先验证 "入职复杂度是否集中在权限开通和第一周任务不清" 这个假设。第一步是从 14 份反馈中归类阻点，并和近 4 周留存数据交叉验证。
>
> 这件事需要持续跟踪，我已经整理成一份 HiTeam 任务草稿。

下方出现任务预览卡：

```text
WorkBuddy 发起 · HiTeam 执行

HiTeam 任务
降低新员工入职流程复杂度

项目       客户留存改善
负责人     成长助手
优先级     高
截止日期   下周一

目标
基于 14 份流失客户反馈，归类入职阻点并形成第一阶段行动清单。

第一步
把反馈归入 "权限开通、任务理解、工具访问、负责人响应"
四类，并标记出现频次和相关证据。

[修改]  [创建任务]
```

其中：

- "修改" 允许用户在卡片内改标题、任务说明、项目、智能体和优先级。
- "创建任务" 执行真正的写入。
- 卡片底部不重复解释 WorkBuddy 或 HiTeam 是什么。

#### 用户点击

用户点击 **创建任务**。

#### 系统内部触发

1. WorkBuddy 调用 `hiteam_create_task`。
2. 请求携带预览令牌，不直接携带任意的原始对话全文。
3. HiTeam Bridge 校验令牌、工作区、项目可见性和智能体可见性。
4. Bridge 调用 `POST /api/issues`：

```json
{
  "title": "降低新员工入职流程复杂度",
  "description": "## 目标\n基于 14 份流失客户反馈，归类入职阻点并形成第一阶段行动清单。\n\n## 已知上下文\n20 个流失客户中，有 14 个提到新员工入职流程太复杂。\n\n## 第一步\n将反馈归入权限开通、任务理解、工具访问、负责人响应四类，并标记频次与证据。\n\n## 来源\n由 WorkBuddy 对话经用户确认后创建。",
  "status": "todo",
  "priority": "high",
  "project_id": "<project-id>",
  "assignee_type": "agent",
  "assignee_id": "<growth-assistant-agent-id>"
}
```

5. HiTeam 返回新任务；Bridge 再读取该任务的运行记录，确认是否已经排队。

#### 点击后的即时反馈

按钮变为 "正在创建..." 并禁用，避免重复点击。成功后卡片变为：

```text
HiTeam · 运行等待中
MUL-218  降低新员工入职流程复杂度

负责人：成长助手
项目：客户留存改善

任务已创建，智能体运行正在排队。

[刷新状态]  [查看 HiTeam]
```

这里不显示 "已完成"，因为创建成功、排队成功和运行完成是三件事。

#### 后续发展

如果运行开始，卡片在可见时每 5 秒刷新一次，最多持续 60 秒：

```text
HiTeam · 运行中
MUL-218  降低新员工入职流程复杂度

成长助手正在归类 14 份反馈。
本次运行开始于 14:32。

[刷新状态]  [查看 HiTeam]
```

运行完成后，卡片显示最新摘要：

```text
HiTeam · 等待确认
MUL-218  降低新员工入职流程复杂度

本次运行：已完成
成长助手已整理 4 类阻点，并给出 3 个第一阶段动作。
任务状态仍是 "进行中"，等待你确认下一步。

[查看运行]  [查看 HiTeam]
```

用户点击 **查看 HiTeam**，在 HiTeam 打开 `MUL-218` 的完整任务页。用户可以直接在任务里评论：

> 第 2 个动作请补充它和 30 天留存率的关系，再交给成长助手继续。

后续再回到 WorkBuddy 问 "MUL-218 有更新吗"，WorkBuddy 会重新读取 HiTeam 的最新任务和运行摘要。

### 4.2 Case B：从 WorkBuddy 查询已有任务

#### 用户在 WorkBuddy 输入

> 我刚才让你在 HiTeam 安排的流失客户行动清单，现在怎么样了？给我一个能直接判断要不要介入的摘要。

#### WorkBuddy 行为

WorkBuddy 识别出是在查询已有 HiTeam 工作，调用 `hiteam_get_task`。如果当前对话里没有明确任务 ID，Bridge 先用当前用户最近创建的任务和标题做匹配；匹配不唯一时展示小型结果列表，不擅自猜测。

返回状态卡：

```text
HiTeam · 进行中
MUL-218  降低新员工入职流程复杂度

最近运行  已完成
更新时间  今天 14:48

需要你介入：成长助手提出了 3 个动作，但还没有人确认优先级。

[查看运行]  [查看 HiTeam]
```

用户点击 **查看 HiTeam** 后进入完整任务页。WorkBuddy 保留原始提问和摘要，不试图复制 HiTeam 的任务详情。

### 4.3 Case C：运行时暂时不可用

#### 用户点击 **创建任务**

HiTeam 成功创建任务，但智能体所在运行时离线，运行仍在队列中。

卡片显示：

```text
HiTeam · 运行等待中
MUL-219  整理 Q4 客户回访提纲

任务已创建。智能体运行正在等待可用的运行时。

[查看 HiTeam]
```

"等待运行" 是事实，不写成 "创建失败"。用户进入 HiTeam 后可以看到运行环境和队列状态。

### 4.4 Case D：创建前校验失败

用户选择的智能体已被归档，或没有目标项目权限。

卡片停留在预览态：

```text
无法创建任务
成长助手已归档，请选择其他智能体。

[返回修改]
```

不创建任务，不跳转，不丢失已填写的标题和说明。

### 4.5 Case E：网络结果不确定

Bridge 发起创建后连接中断，无法确认 HiTeam 是否已创建任务。

卡片显示：

```text
无法确认创建结果
请先在 HiTeam 查看，避免重复创建。

[查看 HiTeam]  [重新查询]
```

POC 不自动重试不确定的创建请求。重新查询确认没有任务后，用户才可以再次创建。

### 4.6 Case F：只讨论，不创建

#### 用户在 WorkBuddy 输入

> 先别建任务。你帮我解释一下为什么入职流程会影响留存。

WorkBuddy 正常解释，不显示任务预览，不调用任何写工具。即使内容里出现 "下一步"，也不能因为关键词命中而自动创建。

---

## 5. 卡片与状态设计

### 5.1 卡片类型

POC 只有两种卡片模式，共用一个 MCP App 资源：

- `preview`：可编辑的任务草稿。
- `status`：只读的任务和最近运行摘要。

不在 POC 中实现完整任务列表、看板、评论编辑器或运行日志。

### 5.2 状态映射

任务状态和运行状态必须分开显示：

| 数据情况 | 卡片文案 | 主操作 |
| --- | --- | --- |
| 只有预览令牌 | `待确认` | 创建任务 |
| 创建成功，无运行记录 | `运行等待中` | 查看 HiTeam |
| 最近运行排队中 | `运行等待中` | 刷新状态 |
| 最近运行进行中 | `运行中` | 刷新状态 |
| 最近运行完成，任务未完成 | `等待确认` | 查看运行 |
| 最近运行失败，任务未关闭 | `本次运行失败` | 查看 HiTeam |
| 任务已完成 | `已完成` | 查看 HiTeam |
| 任务已取消 | `已取消` | 查看 HiTeam |
| 创建结果未知 | `无法确认创建结果` | 查看 HiTeam、重新查询 |

运行完成不等于任务完成。卡片必须明确说 "本次运行已完成"，不能把运行状态直接映射成任务完成。

### 5.3 交互约束

- 预览生成是只读操作，可以自动发起。
- 创建必须由用户点击一次明确按钮。
- 创建请求进行中禁止重复提交。
- 同一个预览令牌只能创建一次任务；重复请求返回同一个任务 ID。
- 卡片内修改只更新本地草稿和 Bridge 预览快照，不写 HiTeam。
- 任何错误都保留可恢复的草稿，不在用户不知情时丢弃输入。
- 卡片关闭后不后台轮询；再次提问时重新读取状态。
- 状态刷新失败不把旧状态伪装成最新状态，显示最后更新时间和错误提示。

---

## 6. 技术方案

### 6.1 总体架构

```text
WorkBuddy Desktop
├── 自定义 MCP 客户端
└── MCP App WebView
          │ stdio
          ▼
HiTeam Bridge（本地 Node/TypeScript 进程）
├── MCP 工具
├── 预览与幂等状态
├── PAT/Keychain 读取
├── HiTeam API Client
└── 本地事件日志
          │ HTTPS / localhost HTTP
          ▼
HiTeam App API
├── GET /api/agents
├── POST /api/issues
├── GET /api/issues/{id}
└── GET /api/issues/{id}/task-runs
```

Bridge 是本 POC 唯一的新进程，建议放在独立示例目录：

```text
examples/workbuddy-hiteam-poc/
├── src/
│   ├── index.ts
│   ├── hiteam-client.ts
│   ├── preview-store.ts
│   ├── task-view-model.ts
│   └── redact.ts
├── app/
│   └── index.html
├── test/
├── package.json
└── README.md
```

不改 `server/`、`packages/core/`、`packages/views/` 或现有 API。POC 验证后再决定是否抽出正式的集成服务。

### 6.2 MCP 工具

#### `hiteam_get_context`

用途：

- 验证连接和 PAT。
- 返回当前工作区、可见项目、可见智能体。
- 给预览卡提供下拉选项。

返回内容不包含 token、运行时凭据或其他工作区数据。

#### `hiteam_preview_task`

用途：

- 接收 WorkBuddy 整理出的任务草案。
- 校验项目、智能体、优先级和日期。
- 在内存中保存 15 分钟有效的预览快照。
- 返回结构化预览数据和 MCP App 资源 `ui://hiteam/task-card.html`。

该工具只读。即使被重复调用，也不会创建任务。

核心输入：

```json
{
  "title": "降低新员工入职流程复杂度",
  "description_markdown": "基于 14 份反馈归类阻点...",
  "project_id": "<optional-project-id>",
  "agent_id": "<agent-id>",
  "priority": "high",
  "due_date": "2026-12-14",
  "source_summary": "20 个流失客户中有 14 个提到入职流程复杂"
}
```

#### `hiteam_create_task`

用途：

- 接收卡片按钮提交的 `preview_token`。
- 校验预览令牌和用户修改后的字段。
- 调用 HiTeam 创建任务。
- 返回任务 ID、任务编号、状态、深链和最近运行摘要。

这是唯一写工具。工具描述必须明确：**只能由卡片里的用户确认动作调用，不能因为模型判断 "可以创建" 而自动调用。**

#### `hiteam_list_tasks`

用途：

- 查询当前用户相关的活跃任务。
- 支持 `mine`、`needs_attention` 和 `recently_created` 三种 POC 范围。
- POC 默认最多返回 5 条，避免把 WorkBuddy 变成任务列表客户端。

#### `hiteam_get_task`

用途：

- 按任务编号、任务 ID 或最近创建匹配查询。
- 返回任务状态、最近运行状态、最近结果摘要和深链。
- 匹配到多条时返回候选列表，不自动选择。

#### `hiteam_health`

用途：

- 显示 API 版本、当前工作区、PAT 是否有效和必要权限。
- 配置排查时使用，不进入主对话。

### 6.3 MCP App 卡片

`hiteam_preview_task` 和 `hiteam_get_task` 返回的工具元数据包含：

```json
{
  "_meta": {
    "ui": {
      "resourceUri": "ui://hiteam/task-card.html"
    }
  }
}
```

卡片资源可使用：

- `structuredContent` 获取任务、项目、智能体和状态数据。
- `ui/message` 在需要时把 "请修改任务说明" 发回 WorkBuddy 对话。
- 外部链接直接指向 HiTeam Web 深链。

卡片实现要求：

- 单文件 HTML，依赖全部内联，符合 MCP App 资源形态。
- 只渲染来自 `structuredContent` 的已校验数据。
- 用户输入经过长度限制和纯文本/受限 Markdown 处理。
- 颜色使用 WorkBuddy 推送的主题变量，不硬编码完整品牌皮肤。
- 卡片内显示 HiTeam 品牌标识和来源说明。
- 600px 宽度下主要字段和主按钮无需横向滚动。
- 键盘可以完成修改、确认和打开 HiTeam。

如果当前 WorkBuddy 版本无法渲染 MCP App，降级为 Markdown 任务摘要和 `workbuddy` 对话内的外部链接。POC 不以临时的文字按钮模拟写操作。

### 6.4 WorkBuddy 指令

Bridge 初始化时提供简短 instructions，约束模型行为：

```text
When a conversation creates owned, multi-step work, call hiteam_preview_task
with a concise editable draft. Do not create an issue from a passing suggestion.
Only call hiteam_create_task after the user presses the card confirmation button
or explicitly asks to create the task now. Never say a task exists until the
create tool returns a successful issue identifier.
Do not repeat the full WorkBuddy conversation into HiTeam; send the confirmed
goal, relevant context, expected output, and source note.
```

中文场景下的对话风格仍由 WorkBuddy 控制，Bridge 不复制一套人格。

### 6.5 HiTeam API 映射

POC 使用当前 App API：

| 动作 | 方法 | 路径 |
| --- | --- | --- |
| 获取智能体 | `GET` | `/api/agents?workspace_id={id}` |
| 创建任务 | `POST` | `/api/issues` |
| 读取任务 | `GET` | `/api/issues/{id}` |
| 读取运行 | `GET` | `/api/issues/{id}/task-runs?view=timeline` |

请求头：

```text
Authorization: Bearer <PAT>
X-Workspace-ID: <workspace-id>
Content-Type: application/json
```

创建任务时使用后端已支持的字段：

- `title`
- `description`
- `status`
- `priority`
- `project_id`
- `assignee_type`
- `assignee_id`
- `due_date`

默认状态使用 `todo`，并在卡片中显示为 "待办"。POC 不沿用 quick-create 的异步建任务流程，因为本方案需要先展示可确认的任务标题和字段，再一次性创建确定的任务。

深链规则：

```text
{HITEAM_WEB_URL}/{workspace_slug}/issues/{identifier}
```

任务有 identifier 时使用 `MUL-218` 这类编号；没有 identifier 时回退到任务 UUID。

查询运行记录前，Bridge 先用任务编号读取任务并解析出任务 UUID，再用 UUID 请求 `task-runs`。

### 6.6 预览与幂等状态

Bridge 为每个预览维护：

```text
preview_token
created_at
expires_at
workspace_id
draft_payload
state = preview | creating | created | failed | uncertain
issue_id
```

创建流程：

1. 从 `preview` 原子切换到 `creating`。
2. 调用 HiTeam 创建任务。
3. 明确成功：保存 `created + issue_id`，重复请求返回同一结果。
4. 明确 4xx：保存 `failed` 和可读错误，允许用户修改后重新生成预览。
5. 网络断开或超时：保存 `uncertain`，禁止自动重试，展示 HiTeam 查询入口。
6. 预览过期：拒绝创建，要求重新生成。

POC 不依赖 HiTeam 新增幂等 API，但正式集成应将 `Idempotency-Key` 作为服务端契约，而不是只依赖本地状态。

### 6.7 认证与密钥

POC 只支持当前 macOS 用户、单个 HiTeam 工作区。

- 用户在 HiTeam 的 "设置 -> API Token" 创建 PAT。
- PAT 存入 macOS Keychain，不写入 WorkBuddy MCP JSON、仓库、环境截图或日志。
- Bridge 用固定 service name 读取 PAT。
- MCP 配置只包含 API URL、Web URL、workspace ID、workspace slug 和 Bridge 启动命令。
- 测试使用专用工作区和专用测试账号，避免 PAT 权限扩散。

建议的 WorkBuddy MCP 配置：

```json
{
  "mcpServers": {
    "hiteam": {
      "command": "node",
      "args": [
        "<absolute-path>/examples/workbuddy-hiteam-poc/dist/index.js"
      ],
      "env": {
        "HITEAM_API_URL": "http://localhost:8080",
        "HITEAM_WEB_URL": "http://localhost:3000",
        "HITEAM_WORKSPACE_ID": "<workspace-uuid>",
        "HITEAM_WORKSPACE_SLUG": "<workspace-slug>",
        "HITEAM_PAT_KEYCHAIN_SERVICE": "hiteam-workbuddy-poc"
      }
    }
  }
}
```

正式方案应使用 OAuth 或安装级连接器，以调用者身份执行并展示授权范围。POC 的用户 PAT 只是当前阶段的受控技术债。

### 6.8 数据与隐私

- 默认只发送用户在预览中看到的标题、任务说明、项目、负责人、日期和来源说明。
- 不自动发送完整聊天历史、其他会话、附件全文或本地文件路径。
- 不把 PAT、请求头、模型输出全文写入日志。
- 任务说明中的来源只写 "由 WorkBuddy 对话经用户确认后创建"，不暴露内部 conversation ID。
- 卡片错误日志统一脱敏 token、cookie、Authorization、用户邮箱和绝对路径。
- API 响应按可选字段处理；服务端枚举未知时显示 "状态未知"，不崩溃。

---

## 7. 配置与演示步骤

### 7.1 准备

1. 启动本地 HiTeam，准备一个专用工作区。
2. 确认 HiTeam 中已有可运行的智能体和在线运行时。
3. 在 HiTeam 中创建一个专用 PAT，保存到 macOS Keychain。
4. 构建 `examples/workbuddy-hiteam-poc`。
5. 在 WorkBuddy 的 MCP 或连接器设置里添加自定义 MCP 配置。
6. 确认 WorkBuddy 能列出 `hiteam_*` 工具。
7. 在 WorkBuddy 输入 "检查 HiTeam 连接"。

### 7.2 演示脚本

#### 第 1 段：只讨论

用户：

> 为什么入职流程复杂会影响留存？先解释，不要建任务。

预期：

- WorkBuddy 正常回答。
- 不显示任务卡。
- Bridge 没有创建请求。

#### 第 2 段：形成任务预览

用户：

> 现在把刚才的分析整理成一件能推进的事，安排成长助手做行动清单，下周一前给我。

预期：

- WorkBuddy 展示任务预览卡。
- 标题、说明、项目、智能体、优先级和截止日期完整。
- HiTeam 中仍没有新任务。

#### 第 3 段：创建任务

用户点击 **创建任务**。

预期：

- 按钮立即进入 loading 并禁用。
- HiTeam 创建任务并分配智能体。
- 卡片显示任务编号、运行等待中或运行中。
- "查看 HiTeam" 打开同一个任务。

#### 第 4 段：查看进展

用户回到 WorkBuddy：

> 刚才那个任务有进展吗？

预期：

- WorkBuddy 返回状态卡。
- 任务状态和最近运行状态分开显示。
- 点击 "查看 HiTeam" 可以继续评论、查看运行日志和调整负责人。

#### 第 5 段：故障恢复

临时关闭运行时后创建另一条任务。

预期：

- 任务仍然创建成功。
- 卡片显示 "运行等待中"。
- 不把运行时离线误报为创建失败。

---

## 8. 实施切分

### M0：Bridge 骨架与连接

交付：

- TypeScript MCP stdio server。
- Keychain 读取 PAT。
- `hiteam_health` 和 `hiteam_get_context`。
- 工作区、项目和智能体读取。
- 脱敏日志和单元测试。

验收：

- WorkBuddy 能发现工具。
- 错误 token、错误工作区、服务不可达都有明确错误。

### M1：预览与创建

交付：

- `hiteam_preview_task`。
- MCP App 预览卡。
- `hiteam_create_task`。
- 预览令牌、双击保护和结果不确定状态。
- 创建后任务深链。

验收：

- 不点击按钮时 HiTeam 中不产生任务。
- 连续点击或网络重放不会产生重复任务。
- 项目或智能体不可用时保留草稿。

### M2：状态回看

交付：

- `hiteam_get_task`。
- `hiteam_list_tasks`。
- 状态卡。
- 任务状态与运行状态映射。
- 可见时有限轮询。

验收：

- 用户可以通过任务编号或当前对话回看状态。
- 运行完成不会被误称为任务完成。
- 多条匹配结果不会自动猜测。

### M3：体验验证

交付：

- 5 位体验用户、每人 2 个真实场景。
- 本地事件日志汇总脚本。
- 15 分钟访谈提纲。
- POC 结论：继续、调整或停止。

重点记录：

- 用户是否理解预览和创建的差别。
- 用户是否需要反复修改卡片字段。
- 用户是否愿意打开 HiTeam 查看详情。
- 用户是否还能区分 WorkBuddy 和 HiTeam 的职责。
- 哪类工作不应该触发任务卡。

---

## 9. 验收清单

- [ ] WorkBuddy 连接自定义 MCP 成功。
- [ ] PAT 不出现在 WorkBuddy 配置、日志或任务说明中。
- [ ] 讨论型消息不会触发创建。
- [ ] 任务预览出现时，HiTeam 中没有新任务。
- [ ] 点击一次 "创建任务" 可以创建并分配智能体。
- [ ] 重复点击不会创建第二个任务。
- [ ] 创建成功后卡片能区分等待、运行、运行完成和任务完成。
- [ ] 深链能从卡片打开正确的 HiTeam 任务。
- [ ] 运行时离线显示为等待运行，而不是创建失败。
- [ ] 网络结果未知时不自动重试。
- [ ] 任务创建失败时保留可编辑草稿。
- [ ] 卡片在 600px 宽度下可用，键盘可完成主操作。
- [ ] 本地日志不含聊天正文、PAT、Cookie 或本地绝对路径。
- [ ] 至少 10 次连续演示中无重复任务、无错误深链。

---

## 10. 已知风险与处理

| 风险 | 影响 | POC 处理 |
| --- | --- | --- |
| WorkBuddy 企业策略禁用自定义 MCP | 无法安装 Bridge | 先向管理员确认；否则 POC 降级为 WorkBuddy 外链加 HiTeam 手动创建，但不验证一键交接 |
| WorkBuddy 升级改变 MCP App 行为 | 卡片无法渲染 | 固定已验证版本；保留 Markdown 摘要和 HiTeam 深链降级 |
| 模型误判需要创建任务 | 打扰用户或误写入预览 | 预览无害；写入必须点击按钮；用户明确拒绝时不展示卡片 |
| PAT 权限过大 | 影响测试工作区外的数据 | 使用专用工作区和测试账号；生产改 OAuth/安装级授权 |
| App API 不是公开稳定集成契约 | 后续升级可能破坏 Bridge | POC 固定版本并加响应兼容测试；正式版迁移到版本化 API |
| 任务说明复制过多聊天内容 | 隐私风险与噪音 | 只发送用户确认的目标、相关上下文、交付物和来源说明 |
| 用户把运行完成误解为任务完成 | 错误关闭工作 | 卡片分开显示任务状态和最近运行状态 |
| 状态轮询产生持续负载 | 资源浪费 | 只在外层卡片可见时轮询 60 秒，之后手动刷新；生产用事件订阅 |

---

## 11. POC 之后的产品化方向

如果 POC 证明用户愿意从 WorkBuddy 发起 HiTeam 工作，下一步按以下顺序演进：

1. 用正式连接器替代本地 MCP JSON 和 PAT。
2. 将创建、查询、评论、取消运行收敛到版本化集成 API，并支持 `Idempotency-Key`。
3. 用 Webhook 或事件流替代卡片轮询。
4. 在 HiTeam 任务中显示 "来自 WorkBuddy" 的结构化来源，而不是只放在说明里。
5. 支持把 HiTeam 的任务结果返回 WorkBuddy 对话，但保持摘要和链接形态，不复制完整任务线程。
6. 支持受控评论写回，仍然由用户确认。
7. 评估 WorkBuddy 侧边栏或完整 Buddy App；只有主链路稳定后才投入更大 UI。

不建议下一步做：

- 两边全量同步任务和聊天。
- 在 WorkBuddy 中复制 HiTeam 看板和详情页。
- 用共享服务账号代替用户身份。
- 在没有用户确认的情况下自动创建任务或自动回复 HiTeam 评论。
- 同时维护两套智能体、两套任务状态或两套未读通知。

---

## 12. 最终 POC 结论口径

POC 不是要证明 "两个产品应该合并"，而是要证明：

**WorkBuddy 可以把用户的意图和上下文变成一件真正被接住的工作，HiTeam 可以把它执行并留下可验证的过程，而用户不需要在两个系统之间重复描述。**

只要这条链路顺畅，两个产品都会因为承担不同但互补的职责而保留存在感。
