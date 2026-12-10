# WorkBuddy × HiTeam POC 技术设计

> 状态：v1 技术设计
> 日期：2026-12-10
> 关联产品方案：[workbuddy-hiteam-poc.md](./workbuddy-hiteam-poc.md)
> 结论：POC 作为独立示例包实现，不修改 HiTeam 现有产品代码。新增一个本地 MCP 服务、一个 MCP App 任务卡和测试夹具。推荐 POC 总增量约 **3,800-4,300 行**，其中实现代码约 **2,400-2,700 行**，测试与夹具约 **1,100-1,400 行**。

---

## 1. 设计范围

### 1.1 要实现的能力

1. WorkBuddy 通过本地 MCP 服务发现 HiTeam 工具。
2. 对话形成任务草案后，由 WorkBuddy 调用只读预览工具。
3. WorkBuddy 渲染一张可编辑的 HiTeam 任务卡。
4. 用户点击 "创建任务" 后，卡片通过 MCP App 桥调用写工具。
5. 本地 Bridge 以当前用户 PAT 调用 HiTeam App API，创建任务并分配智能体。
6. 卡片展示等待运行、运行中、本次运行完成、本次运行失败和任务状态。
7. 用户可从卡片打开对应的 HiTeam 任务页。
8. 用户可再次询问 WorkBuddy，Bridge 按任务编号或搜索词读取最新状态。

### 1.2 不实现的能力

- 双向同步 WorkBuddy 对话和 HiTeam 评论。
- 自动回复 HiTeam 评论或自动继续运行。
- WorkBuddy 内嵌完整 HiTeam 页面、看板或任务详情。
- 创建项目、编辑智能体或管理运行时。
- 后台常驻通知和跨端推送。
- 正式 OAuth、组织级安装或 WorkBuddy 连接器市场发布。
- HiTeam 后端新增公开发布、来源字段或事件订阅。

POC 使用现有 HiTeam App API。App API 不是正式的第三方稳定集成契约，因此 Bridge 必须做严格的响应兼容和错误隔离。

---

## 2. 现有约束与设计依据

### 2.1 仓库约束

- 根工作区只包含 `apps/*` 和 `packages/*`，`examples/` 目前不参与 `pnpm` workspace、Turbo 或根级 CI 聚合。
- POC 需要 MCP SDK、MCP App 桥和独立构建产物，这些依赖不应进入 HiTeam Web/Desktop 的生产依赖图。
- HiTeam 现有任务创建、智能体列表、任务查询和运行记录读取都已存在，不需要数据库或业务后端改造。
- 现有 `POST /api/issues` 创建任务时返回任务对象，不直接返回新运行 ID。Bridge 需要在创建后读取 `task-runs`。
- 现有运行状态包含 `queued`、`dispatched`、`waiting_local_directory`、`deferred`、`running`、`completed`、`failed`、`cancelled`。
- 任务完成与运行完成是两个状态。POC 必须分别展示。

### 2.2 WorkBuddy 约束

本地方案基于 WorkBuddy 5.12.3：

- 支持自定义 MCP JSON。
- 支持 MCP App 资源。
- 宿主侧已实现 `ui/initialize`、`ui/notifications/initialized`、`ui/notifications/tool-input`、`ui/notifications/tool-result`、`tools/call`、`ui/open-link` 和 `ui/message`。
- 宿主当前 MCP Apps 协议版本为 `2026-01-26`。

这些是本机版本行为，不应视为永久公开契约。技术设计会把 WorkBuddy 协议封装在单一适配器中，升级时只改一个模块。

### 2.3 包的位置

建议新增独立子项目：

```text
examples/workbuddy-hiteam-poc/
```

POC 阶段**不加入根 `pnpm-workspace.yaml`**：

- 不污染根依赖、Turbo 图和现有锁定文件。
- WorkBuddy/MCP 依赖与产品运行时隔离。
- 示例包可以使用自己的 `package.json` 和 `pnpm-lock.yaml`。
- 通过 `pnpm -C examples/workbuddy-hiteam-poc ...` 运行。

正式产品化时再决定是否升级为 `packages/` 或 `tools/` 下的受管 workspace。

---

## 3. 总体架构

```text
┌──────────────────────────────────────────────────────────────┐
│ WorkBuddy Desktop                                            │
│                                                              │
│  对话模型 ──工具调用──► MCP client                           │
│      │                        │                              │
│      │                        │ stdio                        │
│      ▼                        ▼                              │
│  HiTeam 任务卡 WebView ◄── MCP App bridge                    │
└──────────────────────────────────────────────────────────────┘
                               │
                               │ tools/call
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ hiteam-workbuddy-poc                                         │
│                                                              │
│  MCP server                                                  │
│  ├── tool registry / instructions                            │
│  ├── card result builder                                     │
│  └── error normalizer                                        │
│                                                              │
│  Domain                                                     │
│  ├── preview store + idempotency                            │
│  ├── description builder                                    │
│  ├── task status view model                                 │
│  └── deep-link builder                                      │
│                                                              │
│  Infrastructure                                             │
│  ├── HiTeam HTTP client                                     │
│  ├── response schemas                                       │
│  ├── Keychain PAT reader                                     │
│  ├── redaction                                               │
│  └── local JSONL event log                                  │
└──────────────────────────────────────────────────────────────┘
                               │
                               │ HTTP + PAT
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ HiTeam App API                                               │
│  GET  /api/config                                            │
│  GET  /api/workspaces                                        │
│  GET  /api/projects                                          │
│  GET  /api/projects/search                                   │
│  GET  /api/agents                                            │
│  POST /api/issues                                            │
│  GET  /api/issues/{id-or-identifier}                         │
│  GET  /api/issues/search                                     │
│  GET  /api/issues/{uuid}/task-runs?view=timeline             │
└──────────────────────────────────────────────────────────────┘
```

### 3.1 进程模型

- WorkBuddy 启动 Bridge 子进程，通过 stdio 传输 MCP。
- Bridge 是单用户、单工作区的短生命周期本地服务。
- MCP App 卡片运行在 WorkBuddy 的 sandbox iframe/WebView 中。
- 卡片不直接访问网络，不持有 PAT；所有 HiTeam 调用都通过 `tools/call` 回 Bridge。
- Bridge 退出后预览令牌失效。已创建任务仍在 HiTeam 中，可重新查询。

### 3.2 数据所有权

| 数据 | 权威来源 | 说明 |
| --- | --- | --- |
| 对话上下文 | WorkBuddy | Bridge 只接收用户确认过的摘要 |
| 任务、负责人、项目、状态 | HiTeam | Bridge 不持久化副本 |
| 运行状态与结果 | HiTeam | 卡片按需读取 |
| 预览草稿 | Bridge 内存 | TTL 15 分钟，最多 50 条 |
| 创建幂等映射 | Bridge 内存 | 进程内防止双击和重放 |
| 本地事件日志 | Bridge 本地文件 | 只记录匿名事件和耗时 |

---

## 4. 建议文件结构

```text
examples/workbuddy-hiteam-poc/
├── README.md
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── .env.example
├── scripts/
│   └── build.mjs
├── src/
│   ├── index.ts
│   ├── config.ts
│   ├── keychain.ts
│   ├── hiteam-client.ts
│   ├── schemas.ts
│   ├── errors.ts
│   ├── preview-store.ts
│   ├── task-view-model.ts
│   ├── description.ts
│   ├── deep-link.ts
│   ├── redact.ts
│   ├── event-log.ts
│   └── tools/
│       ├── get-context.ts
│       ├── preview-task.ts
│       ├── create-task.ts
│       ├── list-tasks.ts
│       ├── get-task.ts
│       └── health.ts
├── app/
│   ├── index.html
│   ├── app.css
│   ├── bridge.ts
│   ├── main.ts
│   ├── render-preview.ts
│   ├── render-status.ts
│   └── validators.ts
└── test/
    ├── config.test.ts
    ├── hiteam-client.test.ts
    ├── preview-store.test.ts
    ├── task-view-model.test.ts
    ├── description.test.ts
    ├── tool-contract.test.ts
    ├── bridge.test.ts
    ├── card-state.test.ts
    └── fixtures/
        ├── issue.json
        ├── task-runs.json
        └── agents-projects.json
```

建议单文件控制在 250-450 行。卡片 UI 不引入 React 或前端框架，避免为一个任务卡增加构建体积和运行复杂度。

---

## 5. 配置设计

### 5.1 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `HITEAM_API_URL` | 是 | HiTeam 后端地址，例如 `http://localhost:8080` |
| `HITEAM_WEB_URL` | 是 | HiTeam Web 地址，例如 `http://localhost:3000` |
| `HITEAM_WORKSPACE_ID` | 是 | POC 固定工作区 UUID |
| `HITEAM_WORKSPACE_SLUG` | 是 | 用于生成任务深链 |
| `HITEAM_PAT_KEYCHAIN_SERVICE` | 是 | macOS Keychain service name |
| `HITEAM_EVENT_LOG` | 否 | 本地事件日志路径 |
| `HITEAM_REQUEST_TIMEOUT_MS` | 否 | 默认 10 秒 |

启动时全部校验。缺失配置直接让 MCP 启动失败，并输出不含 secret 的单行诊断。

### 5.2 PAT 读取

`keychain.ts` 只负责读取 macOS Keychain：

```text
service = HITEAM_PAT_KEYCHAIN_SERVICE
account = HITEAM_WORKSPACE_ID
```

读取接口：

```ts
interface SecretReader {
  readPat(): Promise<string>;
}
```

测试注入内存实现，不在默认测试里访问真实 Keychain。

### 5.3 WorkBuddy 配置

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

不允许把 PAT 放进该 JSON。

---

## 6. 核心数据契约

### 6.1 MCP 工具名称

| 工具 | 类型 | 作用 |
| --- | --- | --- |
| `hiteam_health` | 只读 | 检查配置、API 和 PAT |
| `hiteam_get_context` | 只读 | 返回工作区、项目和可见智能体 |
| `hiteam_preview_task` | 只读 | 生成任务预览和卡片资源 |
| `hiteam_create_task` | 写入 | 根据预览令牌创建任务 |
| `hiteam_list_tasks` | 只读 | 查询少量相关任务 |
| `hiteam_get_task` | 只读 | 查询指定任务和最近运行 |

### 6.2 共享任务草稿

```ts
interface TaskDraft {
  title: string;
  descriptionMarkdown: string;
  projectId: string | null;
  agentId: string;
  priority: "urgent" | "high" | "medium" | "low" | "none";
  dueDate: string | null;
  sourceSummary: string;
}
```

约束：

- `title` 1-200 字符。
- `descriptionMarkdown` 最多 8,000 字符。
- `sourceSummary` 最多 1,000 字符，只进入来源说明，不进入标题。
- `dueDate` 仅接受 `YYYY-MM-DD`。
- `projectId` 和 `agentId` 必须是当前工作区查询结果中的 ID。
- `priority` 不允许模型传入自由字符串。

### 6.3 预览记录

```ts
type PreviewState =
  | "preview"
  | "creating"
  | "created"
  | "failed"
  | "uncertain";

interface PreviewRecord {
  token: string;
  createdAt: string;
  expiresAt: string;
  workspaceId: string;
  draft: TaskDraft;
  state: PreviewState;
  issueId?: string;
  issueIdentifier?: string;
  lastError?: PublicToolError;
}
```

### 6.4 卡片载荷

```ts
type TaskCardPayload =
  | {
      kind: "preview";
      previewToken: string;
      expiresAt: string;
      draft: TaskDraft;
      project: Option | null;
      agent: Option;
      projects: Option[];
      agents: Option[];
    }
  | {
      kind: "status";
      issue: IssueSummary;
      latestRun: RunSummary | null;
      link: string;
      updatedAt: string;
    }
  | {
      kind: "error";
      code: string;
      message: string;
      recoverable: boolean;
      link?: string;
    };

interface Option {
  id: string;
  name: string;
  available?: boolean;
}
```

`structuredContent` 只携带上述白名单字段，不透传完整 API 响应。

### 6.5 工具结果外壳

```ts
interface ToolResult<T> {
  ok: boolean;
  data?: T;
  error?: PublicToolError;
}

interface PublicToolError {
  code:
    | "config_invalid"
    | "auth_invalid"
    | "workspace_forbidden"
    | "project_not_found"
    | "agent_not_found"
    | "agent_archived"
    | "preview_expired"
    | "preview_already_creating"
    | "create_rejected"
    | "create_uncertain"
    | "server_error"
    | "malformed_response";
  message: string;
  recoverable: boolean;
  link?: string;
}
```

预期业务错误返回 `ok: false` 的普通工具结果，让卡片可以更新。协议错误、进程崩溃和不可恢复异常交给 MCP 的 `isError`。

---

## 7. HiTeam API Client 设计

### 7.1 基础请求

```ts
class HiTeamClient {
  constructor(config: ClientConfig, secrets: SecretReader);

  getConfig(): Promise<HiTeamConfig>;
  listProjects(): Promise<ProjectOption[]>;
  listAgents(): Promise<AgentOption[]>;
  createIssue(input: CreateIssueWire): Promise<IssueWire>;
  getIssue(identifierOrId: string): Promise<IssueWire>;
  searchIssues(query: string, limit: number): Promise<IssueWire[]>;
  listTaskRuns(issueId: string): Promise<AgentTaskWire[]>;
}
```

所有请求：

```text
Authorization: Bearer <PAT>
X-Workspace-ID: <workspace-id>
Accept: application/json
Content-Type: application/json
```

### 7.2 超时与取消

- 普通读请求 10 秒超时。
- 创建任务 15 秒超时。
- 使用 `AbortSignal.timeout()`。
- MCP 请求取消时向 HTTP 请求传播 `AbortSignal`。
- 超时错误区分 "明确失败" 和 "结果未知"；只有创建接口可能进入后者。

### 7.3 响应解析

不在 Bridge 中直接引用 `packages/core`，因为：

- 示例包不是 workspace，不能依赖内部编译图。
- 只消费少量字段，不需要整套产品类型。
- 需要兼容缺字段和未知枚举。

用 `zod` 定义窄 schema：

```ts
const IssueWireSchema = z.object({
  id: z.string().min(1),
  identifier: z.string().default(""),
  title: z.string().default(""),
  status: z.string().default("unknown"),
  status_category: z.string().optional(),
  priority: z.string().default("none"),
  assignee_type: z.string().nullable().optional(),
  assignee_id: z.string().nullable().optional(),
  project_id: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
```

实际实现可保留 `id` 严格校验，其余附加展示字段使用默认值或 `.catch()`。任务创建响应如果缺少 ID，视为创建失败，不以空任务卡伪装成功。

### 7.4 API 细节

#### 智能体列表

```text
GET /api/agents?workspace_id={workspaceId}
```

转换：

- `id` -> 选项 ID。
- `name` -> 选项名称。
- `runtime_availability` -> 可用状态；缺失时显示未知，不推断离线。

#### 项目列表

```text
GET /api/projects?include_archived=false
```

只保留：

- `id`
- `name`

默认最近使用的项目通过卡片内选择决定；POC 不长期保存偏好。

#### 创建任务

```text
POST /api/issues
```

请求体：

```json
{
  "title": "<draft.title>",
  "description": "<built-description>",
  "status": "todo",
  "priority": "<draft.priority>",
  "project_id": "<draft.projectId-or-omitted>",
  "assignee_type": "agent",
  "assignee_id": "<draft.agentId>",
  "due_date": "<draft.dueDate-or-omitted>"
}
```

响应必须是有效任务对象且包含非空 `id`。

#### 读取任务

先用用户提供的 identifier 或 UUID 请求：

```text
GET /api/issues/{identifier-or-id}
```

如果需要按标题查找：

```text
GET /api/issues/search?q={query}&limit=5&include_closed=true
```

只返回候选摘要。匹配不唯一时不自动选择。

#### 读取运行

先用任务 UUID 请求：

```text
GET /api/issues/{issueId}/task-runs?view=timeline
```

运行选择规则：

1. 过滤 `issue_id === issue.id` 的记录。
2. 按 `created_at` 降序。
3. 取最新一条。
4. 没有运行记录时返回 `null`。

---

## 8. 任务说明生成

`description.ts` 只生成稳定的 Markdown：

```markdown
## 目标

<用户确认的目标>

## 已知上下文

<从对话中提炼的简要事实>

## 建议交付

<可执行结果，不知道时省略>

## 来源

由 WorkBuddy 对话经用户确认后创建。
```

规则：

- 不复制整段对话。
- 不插入 PAT、conversation ID、内部 URL 或本地路径。
- 对标题和正文做长度裁剪。
- 通过卡片编辑后的正文优先，Bridge 不再次调用模型重写。
- 来源固定为一句说明，避免每次生成不同版本。

---

## 9. 预览与幂等状态机

```text
preview
  │ create_task
  ▼
creating
  ├── 2xx + valid issue -> created
  ├── definitive 4xx -> failed -> user edits -> new preview
  └── timeout/network -> uncertain
```

### 9.1 创建前

- `preview_task` 生成 128-bit 随机 token。
- token 不编码用户内容。
- 预览快照放内存，不落盘。
- TTL 15 分钟。
- 超过 50 条时淘汰最旧记录。

### 9.2 创建中

- 在同一事件循环 tick 内将 `preview` 原子切换为 `creating`。
- 第二个 create 请求返回 `preview_already_creating`。
- 成功后保存 `issue_id` 和 identifier。
- 后续同一 token 的 create 请求返回已创建结果。

### 9.3 明确失败

包括：

- 400：项目、智能体、状态、日期不合法。
- 401：PAT 无效。
- 403：工作区、项目或智能体权限不足。
- 409：活动重复任务。

保留草稿；卡片展示可读错误。用户修改后重新生成预览。

### 9.4 结果未知

包括：

- 请求发出后超时。
- `ECONNRESET`、`UND_ERR_SOCKET` 等传输中断。
- 5xx 但没有可靠的请求未执行证明。

处理：

1. 状态变为 `uncertain`。
2. 禁止自动重试。
3. 展示 "无法确认创建结果"。
4. 提供 HiTeam 任务列表链接和 "重新查询"。
5. 直到用户确认不存在后才允许重新发起。

POC 本地幂等只保护进程内重放，不能替代服务端幂等。

---

## 10. 状态映射

`task-view-model.ts` 是卡片状态的唯一来源。

### 10.1 任务状态

| `status_category` | 用户文案 |
| --- | --- |
| `unstarted` | 未开始 |
| `started` | 进行中 |
| `done` | 已完成 |
| `closed` | 已关闭 |
| 缺失或未知 | 状态未知 |

自定义状态可附带 `status_name`，显示名称优先使用它。

### 10.2 运行状态

| 运行状态 | 用户文案 | 是否活跃 |
| --- | --- | --- |
| `queued` | 等待运行 | 是 |
| `dispatched` | 正在启动 | 是 |
| `waiting_local_directory` | 等待本地目录 | 是 |
| `deferred` | 已延后 | 是 |
| `running` | 运行中 | 是 |
| `completed` | 本次运行已完成 | 否 |
| `failed` | 本次运行失败 | 否 |
| `cancelled` | 本次运行已取消 | 否 |

### 10.3 卡片主状态

| 条件 | 卡片主状态 |
| --- | --- |
| issue 为 done/closed | 已完成或已关闭 |
| 最新运行活跃 | 运行中或等待运行 |
| 最新运行 completed 且任务未完成 | 等待确认 |
| 最新运行 failed 且任务未关闭 | 本次运行失败 |
| 无运行记录 | 运行等待中 |

卡片同时显示任务状态和运行状态，避免把两者合并成一个词。

### 10.4 结果摘要

仅尝试以下安全来源：

- `task.result` 为字符串：裁剪到 240 字符。
- `task.result.summary`、`.message`、`.text` 之一为字符串：裁剪到 240 字符。
- 其他对象不序列化展示。
- `task.error` 经过脱敏后最多 240 字符。

不读取任务 transcript、完整模型输出或评论全文。

---

## 11. MCP 工具详细契约

### 11.1 `hiteam_health`

输入：

```json
{}
```

输出：

```json
{
  "ok": true,
  "data": {
    "apiReachable": true,
    "authValid": true,
    "workspaceId": "<uuid>",
    "workspaceSlug": "<slug>",
    "serverVersion": "0.2.0"
  }
}
```

如果 `/api/config` 不提供版本，`serverVersion` 为 `null`。

### 11.2 `hiteam_get_context`

输入：

```json
{
  "refresh": false
}
```

输出：

```json
{
  "ok": true,
  "data": {
    "workspace": {
      "id": "<uuid>",
      "slug": "<slug>"
    },
    "projects": [
      { "id": "<uuid>", "name": "客户留存改善" }
    ],
    "agents": [
      {
        "id": "<uuid>",
        "name": "成长助手",
        "available": true
      }
    ]
  }
}
```

POC 允许 30 秒缓存，避免每次预览重复请求项目与智能体。

### 11.3 `hiteam_preview_task`

输入：

```json
{
  "title": "降低新员工入职流程复杂度",
  "description_markdown": "基于 14 份流失客户反馈...",
  "project_id": "<project-id>",
  "agent_id": "<agent-id>",
  "priority": "high",
  "due_date": "2026-12-14",
  "source_summary": "20 个流失客户中有 14 个提到入职流程复杂"
}
```

处理：

1. 校验输入。
2. 读取或复用上下文缓存。
3. 校验项目与智能体仍可见。
4. 生成预览 token 和 15 分钟 TTL。
5. 返回 `structuredContent.kind = "preview"`。
6. 工具元数据指向 `ui://hiteam/task-card.html`。

工具不得调用 `POST /api/issues`。

### 11.4 `hiteam_create_task`

输入：

```json
{
  "preview_token": "<opaque-token>",
  "draft": {
    "title": "降低新员工入职流程复杂度",
    "description_markdown": "基于 14 份流失客户反馈...",
    "project_id": "<project-id>",
    "agent_id": "<agent-id>",
    "priority": "high",
    "due_date": "2026-12-14"
  }
}
```

说明：

- 只接受由当前进程生成的 token。
- `draft` 可以包含用户在卡片中的修改，但字段集合必须完整。
- 服务端再次校验项目、智能体、日期和长度。
- 返回 status 卡片载荷。

### 11.5 `hiteam_list_tasks`

输入：

```json
{
  "scope": "recently_created",
  "limit": 5
}
```

范围：

- `mine`：当前用户创建或订阅的活跃任务。
- `needs_attention`：运行失败、运行完成但任务未完成。
- `recently_created`：按创建时间倒序。

POC 使用现有列表接口组合过滤；如果响应无法可靠区分 "需要介入"，返回普通活跃任务并标记 `attention: "unknown"`，不自行推断。

### 11.6 `hiteam_get_task`

输入：

```json
{
  "query": "MUL-218"
}
```

解析顺序：

1. 看起来像 identifier 或 UUID：直接读取。
2. 当前 Bridge 内存中按标题关键词匹配已创建任务。
3. 调用 `/api/issues/search?q=...&limit=5`。
4. 唯一高分匹配：返回状态卡。
5. 多匹配：返回候选列表，不自动选择。

状态卡用的任务和运行必须来自同一次读取窗口；运行读取失败时仍可显示任务状态，但标记 `runState = "unknown"`。

---

## 12. MCP App 卡片技术设计

### 12.1 资源

```text
URI: ui://hiteam/task-card.html
Entry: app/index.html
```

构建脚本将 HTML、CSS 和编译后的 JS 内联成一个单文件。不可依赖 CDN、远程字体、外部图片或本地绝对路径。

### 12.2 Host Bridge 封装

`app/bridge.ts` 暴露最小接口：

```ts
interface HostBridge {
  connect(): Promise<void>;
  onToolInput(handler: (input: unknown) => void): () => void;
  onToolResult(handler: (result: unknown) => void): () => void;
  onHostContextChange(handler: (context: HostContext) => void): () => void;
  callTool(name: string, args: unknown): Promise<ToolResult<unknown>>;
  openLink(url: string): Promise<void>;
  sendMessage(content: string): Promise<void>;
  notifySize(height: number): void;
  dispose(): void;
}
```

协议封装职责：

- 生成 JSON-RPC request ID。
- 发送 `ui/initialize`。
- 处理 `ui/notifications/initialized`。
- 处理 `ui/notifications/tool-input` 和 `ui/notifications/tool-result`。
- 发送 `tools/call`。
- 发送 `ui/open-link`。
- 发送 `ui/message`。
- 发送 `ui/notifications/size-changed`。
- 请求超时和断线拒绝。
- 只接受同源/受信任 message source。

协议版本常量集中定义：

```ts
const MCP_APPS_PROTOCOL_VERSION = "2026-01-26";
```

WorkBuddy 升级后只修改该适配器和契约测试。

### 12.3 初始渲染

1. 建立 bridge。
2. 等待工具输入和工具结果。
3. 校验载荷。
4. `kind=preview` 渲染编辑卡。
5. `kind=status` 渲染只读状态卡。
6. `kind=error` 渲染错误卡。
7. 首次渲染后通知高度。

### 12.4 预览卡交互

字段：

- 标题：单行输入。
- 任务说明：可展开 textarea。
- 项目：select，可清空。
- 智能体：select，显示不可用状态但不允许选择已归档项。
- 优先级：select。
- 截止日期：date input，允许空值。

按钮：

- 次要：修改说明或展开高级字段。
- 主要：创建任务。

创建按钮行为：

1. 校验本地字段。
2. 禁用按钮，显示 "正在创建..."。
3. 调用 `hiteam_create_task`。
4. 成功则用返回 status 载荷替换整个卡片。
5. 业务失败则恢复按钮并展示错误。
6. 结果未知则进入不可重试状态。

### 12.5 状态卡交互

显示：

- 任务编号和标题。
- 任务状态。
- 最近运行状态。
- 最近更新时间。
- 安全裁剪后的结果摘要或失败原因。
- `查看 HiTeam`。

可见时轮询：

- 仅在最新运行活跃时轮询。
- 每 5 秒调用 `hiteam_get_task`。
- 最多 12 次。
- 页面隐藏、卡片卸载或任务进入终态时停止。
- 手动刷新按钮始终可用。

### 12.6 链接安全

只允许：

```text
${HITEAM_WEB_URL}/${workspace_slug}/issues/...
```

卡片收到 URL 后再次用 `new URL()` 校验：

- 协议必须是 `http:` 或 `https:`。
- origin 必须等于配置的 HiTeam Web origin。
- 不允许 `javascript:`、`file:`、用户名密码或未知 host。

---

## 13. 错误与恢复

| 场景 | 用户看到 | 系统行为 |
| --- | --- | --- |
| PAT 缺失 | 无法连接 HiTeam，请检查本地配置 | MCP 启动失败或健康检查失败 |
| PAT 失效 | 登录信息已失效，请在 HiTeam 重新创建 PAT | 不重试，不创建 |
| 工作区不匹配 | 当前配置的工作区不可用 | 停止写操作 |
| 项目已归档 | 项目不可用，请选择其他项目 | 保留草稿 |
| 智能体已归档 | 智能体不可用，请选择其他智能体 | 保留草稿 |
| 运行时离线 | 运行等待中 | 任务创建成功，显示 HiTeam 链接 |
| 创建 4xx | 无法创建任务 | 保留草稿，可修改 |
| 创建超时 | 无法确认创建结果 | 禁止自动重试 |
| 搜索多条 | 找到多个任务 | 展示候选，不猜测 |
| 运行读取失败 | 任务状态可见，运行状态未知 | 不伪造完成 |
| WorkBuddy 卡片协议不兼容 | 卡片不可用 | 降级显示文本摘要和 HiTeam 链接 |

---

## 14. 安全与隐私

### 14.1 凭证

- PAT 仅从 Keychain 读取。
- PAT 不进入模型上下文、日志、错误、卡片载荷、URL 或任务说明。
- HTTP 客户端统一注入 Authorization，禁止各工具自行拼接。
- 日志脱敏同时处理大小写和查询参数。

### 14.2 最小暴露

- 不向 WorkBuddy 返回完整 Issue JSON。
- 不返回智能体 prompt、runtime config、MCP 配置或 secret 状态。
- 不返回任务 transcript 或完整评论。
- 运行错误只保留用户可行动的摘要。

### 14.3 写入保护

- 只有 `hiteam_create_task` 有写权限。
- 写入必须带一次性 preview token。
- 模型无法通过任意参数绕开预览生成。
- 同一 token 只能成功创建一次。
- 创建后重放返回相同任务。

### 14.4 本地日志

默认事件：

```text
preview_created
create_started
create_succeeded
create_failed
create_uncertain
status_loaded
open_hiteam
```

事件字段：

- timestamp
- event
- issue identifier（成功时）
- durationMs
- errorCode
- cardMode

禁止字段：

- 聊天正文
- 任务标题
- 任务描述
- PAT / Authorization
- 用户邮箱
- Cookie
- 本地绝对路径
- runtime 命令和参数

日志文件权限 `0600`，默认关闭或由 `HITEAM_EVENT_LOG` 显式开启。

---

## 15. 可观测性与 POC 指标

### 15.1 工具级

- 调用次数。
- 成功率。
- P50/P95 耗时。
- 错误码分布。

### 15.2 产品漏斗

```text
preview_created
  -> create_started
  -> create_succeeded
  -> status_loaded
  -> open_hiteam
```

### 15.3 健康检查

`hiteam_health` 必须区分：

- 配置缺失。
- API 不可达。
- PAT 无效。
- 工作区无权限。
- API 响应不兼容。

错误消息只说明恢复动作，不回显请求头或原始响应。

---

## 16. 测试设计

### 16.1 单元测试

#### `config.test.ts`

- 缺变量时列出全部缺失项。
- URL 规范化。
- 不允许 `file:` 或空 hostname。
- Keychain reader 失败时不泄露 secret。

#### `hiteam-client.test.ts`

- 每个请求带 Bearer 和 `X-Workspace-ID`。
- 超时与取消。
- 401/403/409 映射。
- malformed body 不产生成功。
- 不把原始错误正文写入日志。

#### `preview-store.test.ts`

- 15 分钟过期。
- 最多 50 条淘汰。
- preview -> creating 原子切换。
- created 后重放返回同一任务。
- uncertain 禁止自动重试。

#### `task-view-model.test.ts`

- 所有运行状态映射。
- 运行完成但任务未完成时显示 "等待确认"。
- done/closed 优先于运行状态。
- 未知枚举安全降级。

#### `description.test.ts`

- 来源说明稳定。
- 正文长度限制。
- 不插入 conversation ID 或本地路径。

#### `bridge.test.ts`

- JSON-RPC request/response 关联。
- `ui/open-link` 参数校验。
- 超时和 dispose。
- tool input 在 tool result 前到达。

#### `card-state.test.ts`

- preview -> creating -> created。
- 4xx 恢复可编辑状态。
- uncertain 禁用自动重试。
- 轮询在终态、隐藏或卸载时停止。

### 16.2 契约测试

使用 MCP SDK 的内存 transport 或 stdio client：

1. 启动 Bridge。
2. 列出工具。
3. 调用 `get_context`。
4. 调用 `preview_task`。
5. 断言没有调用创建 API。
6. 调用 `create_task`。
7. 断言请求体正确。
8. 调用 `get_task`。
9. 断言卡片载荷白名单。

### 16.3 HTTP 集成测试

使用 Node 本地 HTTP server 模拟 HiTeam：

- 正常创建。
- 项目 403。
- 智能体 404。
- 409 duplicate。
- 201 后连接中断。
- 201 malformed body。
- task-runs 读取失败。

### 16.4 WorkBuddy 手工验证

每轮固定验证以下矩阵：

| 场景 | 预期 |
| --- | --- |
| 纯讨论 | 无卡片、无写请求 |
| 预览出现 | HiTeam 无新任务 |
| 创建成功 | 卡片显示编号和链接 |
| 双击创建 | 只有一个任务 |
| 运行时离线 | 显示等待运行 |
| 运行完成 | 显示本次运行完成，任务仍待确认 |
| 任务完成 | 显示任务已完成 |
| 网络中断 | 显示结果未知，不自动重试 |
| WorkBuddy 重启 | 旧预览失效，已创建任务仍可查询 |

---

## 17. 构建与运行

### 17.1 依赖

建议独立 `package.json`：

```json
{
  "type": "module",
  "dependencies": {
    "@modelcontextprotocol/sdk": "1.29.0",
    "zod": "<pinned-version>"
  },
  "devDependencies": {
    "typescript": "<pinned-version>",
    "tsx": "<pinned-version>",
    "vitest": "<pinned-version>"
  }
}
```

因为示例包不进入根 workspace，不使用根 `catalog:`；版本在实例包内固定。`@modelcontextprotocol/ext-apps` 不作为必需依赖，卡片使用本文件定义的 180-220 行协议适配器，避免再引入一个版本面。

### 17.2 命令

```text
pnpm -C examples/workbuddy-hiteam-poc install
pnpm -C examples/workbuddy-hiteam-poc typecheck
pnpm -C examples/workbuddy-hiteam-poc test
pnpm -C examples/workbuddy-hiteam-poc build
pnpm -C examples/workbuddy-hiteam-poc start
```

### 17.3 构建产物

```text
dist/index.js
dist/task-card.html
```

- `index.js` 是单文件 ESM，由 WorkBuddy 以 stdio 启动。
- `task-card.html` 内联所有卡片 JS/CSS。
- 构建时计算卡片资源内容并在 MCP server 中注册。
- 不依赖 `tsx` 或 `ts-node` 在 WorkBuddy 运行时转译。

---

## 18. 代码量估算

估算口径：

- 不含空行和自动生成的 lockfile。
- 含必要注释和类型定义。
- 范围按 ±25% 计。
- 由一名熟悉 TypeScript、MCP 和 HTTP API 的工程师实现。

### 18.1 推荐 POC

| 模块 | 文件数 | 估算行数 | 说明 |
| --- | ---: | ---: | --- |
| 包配置与构建 | 5 | 120-180 | package、tsconfig、build、env、README |
| 配置、Keychain、错误与脱敏 | 5 | 280-380 | 启动配置、凭证读取、统一错误 |
| HiTeam API client 与 schema | 2 | 380-500 | 请求、兼容解析、状态码映射 |
| 预览存储与幂等 | 1 | 180-260 | TTL、容量、状态机、重放 |
| 任务、说明、状态和深链 view model | 3 | 260-360 | 解释 API 数据为卡片数据 |
| MCP 工具与 instructions | 7 | 340-460 | 6 个工具、注册、载荷转换 |
| Card host bridge | 1 | 180-240 | JSON-RPC、工具调用、外链 |
| Card UI 与交互 | 6 | 620-850 | HTML、CSS、编辑、状态、轮询 |
| 本地事件日志 | 1 | 90-140 | JSONL、权限、字段白名单 |
| **实现小计** | **31** | **2,450-3,370** | 不含测试 |
| 单元与契约测试 | 8 | 850-1,150 | 状态机、API、Bridge、卡片 |
| 测试夹具 | 3 | 120-180 | API 响应样例 |
| **总计** | **42** | **3,420-4,700** | 基准约 **4,000 行** |

更现实的基线拆分：

- 业务实现代码：约 2,450 行。
- 测试与夹具：约 1,200 行。
- 配置和构建：约 150 行。
- 总计：约 3,800 行。

### 18.2 最小可行版本

如果只验证主链路：

- 卡片字段只读，不提供卡片内编辑。
- 只支持任务编号查询，不提供模糊搜索。
- 不做可见时轮询，只保留手动刷新。
- 不做项目/智能体缓存。
- 只写正常、4xx、超时三类测试。

估算：

- 实现：1,500-1,900 行。
- 测试：500-750 行。
- 总计：2,000-2,650 行。

适合先验证 WorkBuddy 是否稳定渲染 MCP App，但不足以支持完整的用户测试。

### 18.3 对现有 HiTeam 代码的改造

POC 推荐实现下：

| 范围 | 改造量 |
| --- | ---: |
| `server/` | 0 行 |
| `packages/core/` | 0 行 |
| `packages/views/` | 0 行 |
| `apps/web/` | 0 行 |
| `apps/desktop/` | 0 行 |
| 根 workspace / lockfile / Turbo | 0 行 |
| `examples/workbuddy-hiteam-poc/` | 约 3,800-4,300 行 |
| 技术文档与 README | 约 300-500 行 |

如果决定把示例包纳入根 workspace，需要额外：

- `pnpm-workspace.yaml`：1-2 行。
- 根 lockfile：自动变更，不计入手写代码。
- Turbo 或 CI 接入：30-80 行。

不建议为 POC 做后者。

### 18.4 工作量估算

基线约 **7-10 个工程日**：

| 阶段 | 估算 |
| --- | ---: |
| Bridge、配置、API client | 2-3 天 |
| 预览和创建幂等 | 1-2 天 |
| MCP App 卡片 | 2-3 天 |
| 状态、错误和轮询 | 1 天 |
| 自动化测试和真实 WorkBuddy 验证 | 1-2 天 |

不确定性主要来自 WorkBuddy MCP App 协议当前没有产品内稳定契约。如果遇到卡片消息、尺寸或外链兼容问题，额外预留 1-2 天。

---

## 19. 实施顺序

### M0：API 与 MCP 骨架

验收：

- WorkBuddy 可发现 6 个工具。
- `hiteam_health` 和 `hiteam_get_context` 能在本地运行。
- 错误不能泄露 PAT。

### M1：预览卡

验收：

- 讨论型消息不生成卡片。
- 任务预览只读，不写 HiTeam。
- 项目和智能体选项正确。
- 卡片在 WorkBuddy 中完成 `ui/initialize` 和 tool-result 渲染。

### M2：创建闭环

验收：

- 点击一次创建任务。
- 双击不重复创建。
- 4xx 保留草稿。
- 超时显示结果未知。
- `查看 HiTeam` 打开正确任务。

### M3：状态闭环

验收：

- 任务编号和模糊查询可用。
- 任务状态和运行状态分开显示。
- 运行完成后不误报任务完成。
- 轮询在终态停止。

### M4：体验验证

验收：

- 5 位体验用户完成 10 次真实创建。
- 至少 90% 的用户能解释 "WorkBuddy 发起，HiTeam 执行"。
- 0 次静默创建、0 次重复创建。
- 记录新增卡片字段、查询和失败恢复的实际需求。

---

## 20. POC 后的正式化改造

POC 通过后，下列改造不应塞回 Bridge：

| 改造 | 估算量级 | 原因 |
| --- | ---: | --- |
| WorkBuddy 正式连接器/OAuth | 2,000-4,000 行 | 去掉本地 PAT 和手工 JSON |
| HiTeam 版本化集成 API | 1,500-3,000 行 Go | 提供创建、查询、幂等和明确权限 |
| Webhook/事件订阅 | 1,500-2,500 行 | 替代轮询和本地状态 |
| HiTeam "来自 WorkBuddy" 结构化来源 | 400-900 行 | 需要 schema、迁移、API 和 UI |
| WorkBuddy 评论写回 | 800-1,500 行 | 涉及确认、权限和失败恢复 |
| 正式卡片设计系统适配 | 500-1,200 行 | 多主题、多语言、响应式和无障碍 |

正式化总增量预计 **6,700-13,100 行**，不包含 WorkBuddy 侧连接器审核和发布工作。

---

## 21. 最终技术判断

本 POC 的主要复杂度不在 HiTeam API，而在两个地方：

1. **把不可靠的对话意图变成受控的写操作。** 通过预览令牌、显式点击和本地幂等解决。
2. **在 WorkBuddy 的 MCP App 沙箱中稳定渲染卡片。** 通过最小协议适配器、单文件资源和明确的降级路径解决。

因此推荐技术方案保持三层隔离：

- WorkBuddy 只负责意图和交互。
- Bridge 只负责协议、校验和 API 适配。
- HiTeam 只负责任务、运行和权限事实。

POC 不需要先扩建 HiTeam 后端。先用约 4,000 行独立代码验证完整闭环，比提前引入正式 API、双写、事件总线或内嵌页面更可靠。
