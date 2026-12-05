# 项目 Memory 与 Outcome 管理设计方案

> 状态：v1 · 其中记忆部分（§4.2 三层结构 / §5 Memory 相关表 / §6 运行机制）的实施口径已由 **[project-memory-module.md](./project-memory-module.md)** 取代（含 MemoryAgent 设计与「叙事卡更名项目概览」）；目标 / 里程碑 / Outcome 部分（§5.1 project_goal、§5.2、§9）仍以本文为准
> 日期：2026-11-28
> 作者：Olivia Yang
> 目标：在 Multica 现有 Project 体系上，引入项目目标、项目级 Memory、阶段性产出管理与决策回溯能力，并为后续 Outcome（业务结果产出）模块预留扩展点。

---

## 1. 背景与目标

Multica 已有 Project 概念（任务分组、成员、看板视图、进度统计），但项目目前只是一个"任务的容器"：

- **没有目标**：项目为什么存在、成功标准是什么，无处承载。
- **没有记忆**：项目的发展历程、关键决策、阶段产出散落在 issue 评论和聊天里，会话结束就"失忆"，新成员（无论人还是 agent）接手时需要重新梳理全部上下文。
- **没有里程碑**：阶段性产出没有一等公民的管理入口。
- **决策无法回溯**：当时为什么这么决定、考虑过哪些备选方案、依据是什么——这些"逻辑原因"没有结构化沉淀。
- **Outcome 缺位**：项目完成后产生了什么业务结果，从项目视角看不到。

本设计要解决的核心问题：**让项目成为一个有记忆、有目标、可回溯的工作单元，并让 agent 成为这个记忆体系的参与者和受益者。**

> **范围边界（重要）**：本方案只做**项目级记忆**——记忆挂在"项目/事"上，描述这个项目本身的发展历程与决策。**不引入"团队"概念**，也不设计"人 / 团队 / AI 伙伴"的个人或群体记忆——那是后续独立的设计课题。当前所有记忆结构（goal / decision / milestone / narrative）都是项目的属性，不是人的属性。


---

## 2. 现状盘点（可复用的基础）

深入代码后确认，Multica 已有以下基础设施，本方案**最大化复用而非重建**：

| 已有能力 | 载体 | 与本方案的复用点 |
| --- | --- | --- |
| 项目基础 | `project` 表：标题/描述/状态/lead/优先级/日期/可见性/workflow | 直接扩展 |
| 项目成员 | `project_member` 表（631，私有项目用） | 扩展为全项目通用 + 加角色 |
| 多态资源指针 | `project_resource`（065）：`resource_type` + `resource_ref JSONB`，"加新类型零迁移" | **本方案的扩展模式范本** |
| 文档系统 | `doc` / `doc_folder` / `doc_version`（685）：Markdown、不可变版本快照、协作编辑（Hocuspocus） | **项目 Memory 的核心载体** |
| 文档评论 | `doc_comment`（703），agent 可回复（752） | Memory 内容的讨论与 agent 参与 |
| Issue 活动流 | `activity_log`：actor_type(member/agent/system)、action、details JSONB、issue_id | 时间线回放的底料 |
| Chat 项目上下文 | `chat_session.project_id`（214）：会话可绑定项目 | agent 获取项目记忆的注入点 |
| 项目进度 | `project_progress`（issue 统计：done/total） | 里程碑进度计算的基础 |
| 搜索 | `pg_trgm` 全文索引（141/142 项目标题/描述） | Memory 检索的基础设施 |

---

## 3. 开源生态调研结论

### 3.1 评估过的方案

| 方案 | 是什么 | 评估结论 |
| --- | --- | --- |
| **Mem0** | Agent 对话记忆层：事实抽取 + 向量检索 | ❌ 不采用。抽象层级不对——它是"单个 agent 的对话记忆"，我们要的是"项目维度的记忆"（挂在项目上、服务于事，而非人或团队）。引入向量库和抽取管道收益低、运维成本高 |
| **Zep** | Agent 记忆服务，时序知识图谱 | ❌ 同上。其**时态有效性**（fact 过期/失效标记）概念值得借鉴 |
| **Letta (MemGPT)** | Agent 记忆操作系统，自编辑记忆 | ❌ 绑定 agent runtime，侵入性强 |
| **ADR（Architecture Decision Record）** | 开源社区成熟的决策记录格式：Status/Context/Decision/Consequences | ✅ **采纳其格式**作为决策记录的结构模板 |
| **GitHub Milestones** | 成熟的任务分组到截止日期的模型 | ✅ 概念参考（但 GitHub milestone 绑定 repo，我们需要绑定 project） |
| **Linear Projects / Initiatives** | 项目 + 里程碑 + 文档一体的项目管理 | ✅ 概念参考（其 Project Updates 机制与本方案 Memory 的"定期快照"同构） |
| **OKR 框架** | Objective + Key Results | ✅ 项目目标字段的结构参考 |

### 3.2 结论

> **没有现成开源插件可以直接满足"项目级记忆"这个需求**——现有记忆类开源项目全部面向 agent 会话记忆而非项目知识管理。但本方案不需要从零发明：
>
> 1. **决策记录** → 采纳 ADR 格式（开源社区十成熟的惯例）
> 2. **Memory 载体** → 复用 Multica 自己的 doc 系统（版本历史、协作、agent 参与全部免费获得）
> 3. **记忆蒸馏** → 借鉴 Zep 的时态有效性概念 + Linear Project Updates 的周期快照模式，用 LLM 摘要任务实现

---

## 4. 总体设计

### 4.1 概念模型

```
Project（已有，扩展）
├── Goal            目标与成功标准（新增）
├── Team            项目组（扩展 project_member，加角色，全项目通用）
├── Milestone       阶段性产出/里程碑（新增）
│   └── Issue       挂在里程碑下的任务（扩展 issue，加 milestone_id）
├── Memory          项目记忆（新增，三部分）
│   ├── Timeline    时间线：复用 activity_log，加 project_id
│   ├── Decisions   决策日志：ADR 格式的结构化记录（新增）
│   └── Narrative   叙事层：LLM 维护的项目摘要文档（复用 doc，加 project_id）
└── Outcome         业务结果（预留，v2 实现）
    └── 复用 project_resource 的多态模式
```

### 4.2 Memory 的三层结构（核心设计）

项目 Memory 不是单一概念，拆成三层，各司其职：

```
┌─────────────────────────────────────────────────────┐
│  Narrative（叙事层）                                  │
│  "这个项目现在怎么样了"                                │
│  LLM 定期蒸馏的摘要文档，新成员/agent 的第一入口         │
│  → 复用 doc 系统，一个项目一篇，持续更新               │
├─────────────────────────────────────────────────────┤
│  Decisions（决策层）                                  │
│  "当时为什么这么决定"                                  │
│  ADR 格式的结构化记录，人写或 agent 起草               │
│  → 新增 project_decision 表                          │
├─────────────────────────────────────────────────────┤
│  Timeline（事件层）                                   │
│  "发生过什么"                                         │
│  已有的 activity_log 加 project_id，零成本获得        │
│  → 扩展现有表                                        │
└─────────────────────────────────────────────────────┘
```

**关键设计原则：**
- **事件层自动产生**（系统行为自动记录），**决策层人确认**（agent 可起草但需人 approve），**叙事层机器蒸馏**（LLM 定期从下两层生成/更新摘要）。
- 三层都可被 chat/agent 注入为上下文——`chat_session.project_id`（已有）是现成的注入通道。

---

## 5. 数据模型设计

### 5.1 新增表

#### `project_goal` — 项目目标

```sql
-- 758_project_goal.up.sql
CREATE TABLE project_goal (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id  UUID NOT NULL,
    project_id    UUID NOT NULL,
    title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    -- 成功标准：结构化 KR 列表，借鉴 OKR
    key_results   JSONB NOT NULL DEFAULT '[]',
    -- 借鉴 Zep 时态有效性：目标可以中途调整，旧目标标 archived 保留历史
    status        TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'achieved', 'missed', 'archived')),
    position      INT NOT NULL DEFAULT 0,
    created_by_type TEXT NOT NULL CHECK (created_by_type IN ('member', 'agent')),
    created_by_id UUID NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_project_goal_project ON project_goal(project_id, position);
```

`key_results` 元素结构（JSONB，应用层校验）：
```json
{ "description": "周活跃用户达到 1000", "metric": "wau", "target": 1000, "achieved": null }
```

#### `project_milestone` — 阶段性产出

```sql
-- 759_project_milestone.up.sql
CREATE TABLE project_milestone (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id  UUID NOT NULL,
    project_id    UUID NOT NULL,
    title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    description   TEXT,
    --产出物指针：复用 project_resource 的多态模式（doc / pr / url / file）
    deliverables  JSONB NOT NULL DEFAULT '[]',
    due_date      DATE,
    status        TEXT NOT NULL DEFAULT 'planned'
        CHECK (status IN ('planned', 'in_progress', 'delivered', 'cancelled')),
    delivered_at  TIMESTAMPTZ,
    created_by_type TEXT NOT NULL,
    created_by_id UUID NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_project_milestone_project ON project_milestone(project_id, due_date);
```

`deliverables` 元素结构（多态，同 project_resource 模式）：
```json
{ "type": "doc",  "ref": { "doc_id": "..." }, "label": "架构设计文档" }
{ "type": "pr",   "ref": { "repo": "...", "number": 42 }, "label": "核心功能 PR" }
{ "type": "url",  "ref": { "url": "https://..." }, "label": "发布页" }
```

#### `project_decision` — 决策日志（ADR 格式）

```sql
-- 760_project_decision.up.sql
CREATE TABLE project_decision (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id  UUID NOT NULL,
    project_id    UUID NOT NULL,
    -- ADR 编号，项目内递增，展示为 DEC-001
    number        INT NOT NULL,
    title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    -- ADR 四要素
    context       TEXT NOT NULL,      -- 背景与问题
    options       JSONB NOT NULL DEFAULT '[]',  -- 备选方案及权衡
    decision      TEXT NOT NULL,      -- 最终决定
    consequences  TEXT,               -- 影响（正面/负面/风险）
    -- ADR 状态机：superseded 时指向替代它的决策
    status        TEXT NOT NULL DEFAULT 'proposed'
        CHECK (status IN ('proposed', 'accepted', 'rejected', 'superseded')),
    superseded_by UUID REFERENCES project_decision(id),
    -- 关联证据：触发决策的 issue、讨论、run
    evidence_refs JSONB NOT NULL DEFAULT '[]',
    -- 起草与确认分离：agent 可起草，人确认后才是 accepted
    drafted_by_type TEXT NOT NULL,
    drafted_by_id   UUID NOT NULL,
    decided_by_type TEXT,
    decided_by_id   UUID,
    decided_at    TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, number)
);

CREATE INDEX idx_project_decision_project ON project_decision(project_id, number DESC);
```

`evidence_refs` 元素结构：
```json
{ "type": "issue",       "ref": { "issue_id": "..." } }
{ "type": "task_run",    "ref": { "task_id": "..." } }
{ "type": "chat_thread", "ref": { "session_id": "...", "message_id": "..." } }
{ "type": "doc",         "ref": { "doc_id": "...", "section": "..." } }
```

### 5.2 扩展已有表

```sql
-- 761_project_memory_columns.up.sql

-- 1. activity_log 加 project_id：项目时间线
--    写入时同时填 issue_id 和 project_id（应用层保证一致）
ALTER TABLE activity_log ADD COLUMN project_id UUID;
CREATE INDEX idx_activity_log_project ON activity_log(project_id, created_at DESC);

-- 2. doc 加 project_id：项目叙事文档/任何项目内文档
--    项目删除时清引用（应用层，遵循 repo 的 no-FK 规则）
ALTER TABLE doc ADD COLUMN project_id UUID;
CREATE INDEX idx_doc_project ON doc(project_id);

-- 3. issue 加 milestone_id：任务挂到里程碑
ALTER TABLE issue ADD COLUMN milestone_id UUID;
CREATE INDEX idx_issue_milestone ON issue(milestone_id);

-- 4. project_member 加角色，扩展为全项目通用
ALTER TABLE project_member ADD COLUMN role TEXT NOT NULL DEFAULT 'member'
    CHECK (role IN ('lead', 'admin', 'member', 'viewer'));
```

### 5.3 Memory 摘要的存储

Narrative 层**不新建表**——就是一篇特殊的 doc：

```
doc.project_id = <project_id>
doc.title = 'Project Memory'
```

LLM 蒸馏任务定期（项目有新活动时）重写这篇 doc 的内容，doc_version 自动累积历史版本——**旧版摘要天然构成"项目在各个时点的记忆快照"**，这是复用 doc 系统最大的红利。

---

## 6. Memory 的运行机制

### 6.1 写入路径

```
自动记录（Timeline）          人确认（Decisions）           机器蒸馏（Narrative）
─────────────────          ──────────────────           ──────────────────
issue 状态变更          ┌──→ agent 从讨论/issue 起草  ┌──→ 定时/事件触发 LLM 任务
issue 评论             │    人 review 后 accept      │    输入：近 N 条 timeline +
milestone 交付         │    （或人直接手写）           │         decisions + goals +
goal 变更              │                             │         milestones
decision accept        ├──→ 人手写                    │    输出：重写 Memory doc
                       │                             │    （doc_version 留痕）
                       │                             │    附"本版基于的输入范围"
```

### 6.2 蒸馏任务设计

```
名称：project_memory_distill
触发：a) 项目产生第 N 条新 timeline 事件后（事件驱动，增量快）
            b) cron 兜底：每 24h 检查一次（防止事件风暴丢失更新）
幂等：蒸馏输入 = 上次蒸馏位置（activity_log id 游标）之后的事件
产出：markdown，固定章节骨架：
      ## 当前状态（进行中什么/卡在哪）
      ## 近期进展
      ## 关键决策
      ## 里程碑进度
      ## 风险与阻塞
```

在 `server/internal/` 下新增 `projectmemory` 包：
- `distill.go`：LLM 调用与 prompt 组装
- `cursor.go`：游标管理（存 project.settings JSONB 或独立表）
- 复用已有的 scheduler 基础设施（`server/internal/handler/` 里已有 7 个定时 job 的成熟模式）

### 6.3 读取路径（上下文注入）

| 场景 | 注入内容 | 注入点 |
| --- | --- | --- |
| Chat 绑定项目 | Narrative 全文 + 最近 10 条 decisions 标题 | 已有的 `chat_session.project_id` 处理逻辑 |
| Agent 领取项目 issue | Narrative + 该 issue 关联的 decisions + 里程碑上下文 | `agent_task_queue.context`（已有 JSONB 上下文字段） |
| 新成员加入项目 | UI 引导读 Narrative + 决策列表 | 前端项目页 |
| 人浏览项目页 | Memory tab：Narrative + Decisions + Timeline 三视图 | 新增 UI |

### 6.4 Token 预算策略

Narrative 摘要硬性限制在 ~2000 tokens 内（prompt 中约束）。Decisions 按需检索：注入时只给 title + status 列表，agent 需要详情时通过 CLI/API 拉取单条。Timeline 只注入摘要后的事件统计，不注入原始事件。

---

## 7. API 设计概要

遵循现有 REST 风格（`/api/v1/`，workspace 从 auth 解出）：

```
# Goals
POST   /api/v1/projects/{id}/goals
GET    /api/v1/projects/{id}/goals
PATCH  /api/v1/goals/{id}
DELETE /api/v1/goals/{id}

# Milestones
POST   /api/v1/projects/{id}/milestones
GET    /api/v1/projects/{id}/milestones        # 含每个里程碑的 issue 统计
PATCH  /api/v1/milestones/{id}
DELETE /api/v1/milestones/{id}

# Decisions
POST   /api/v1/projects/{id}/decisions         # number 服务端分配
GET    /api/v1/projects/{id}/decisions?status=
GET    /api/v1/decisions/{id}
PATCH  /api/v1/decisions/{id}                  # 状态流转 proposed→accepted 等
POST   /api/v1/decisions/{id}/supersede        # 指向新决策

# Memory
GET    /api/v1/projects/{id}/memory            # 聚合：narrative + decisions 摘要 + timeline
GET    /api/v1/projects/{id}/memory/timeline?cursor=
POST   /api/v1/projects/{id}/memory/distill    # 手动触发蒸馏（dev/调试）
```

CLI 同步暴露（`multica decision create ...` 等），使 agent 能通过 CLI 读写决策——遵循"每个表面都可脚本化"的产品原则。

---

## 8. 前端落点

项目详情页新增 Tab 结构（改动集中在 `apps/web/app/[workspaceSlug]/(dashboard)/projects/` 和 `apps/web/features/`）：

```
项目详情
├── Overview（已有）        → 增加 Goals 卡片 + 里程碑进度条
├── Issues（已有）
├── Memory（新增）          → 三栏：Narrative | Decisions | Timeline
├── Milestones（新增）      → 时间轴视图 + 每个里程碑的 deliverables
└── Settings（已有）        → 项目组角色管理（扩展）
```

Decision 编辑器复用 doc 的 Markdown 编辑器组件；ADR 表单用结构化表单（Context/Options/Decision/Consequences 四字段），降低书写成本。

---

## 9. Outcome 模块（v2 预留，不在本期实现）

从项目视角管理业务结果产出。设计上只预留两件事：

1. **project_goal 已是 outcome 的锚点**：goal 有 `key_results`，outcome 模块将来给 KR 回填实际值（`achieved` 字段已预留），并支持 outcome 证据多态指针。
2. **沿用 project_resource 多态模式**：届时新增 `project_outcome` 表（type: metric/revenue/report/artifact，ref JSONB），不改已有表。

本期只保证：goal 的数据结构可直接支撑，memory 的蒸馏 prompt 中包含 goals 进度，outcome 上线后自然接入。

---

## 10. 实施计划

| 阶段 | 内容 | 规模 |
| --- | --- | --- |
| **P1 骨架**（1 周） | 三张新表迁移 + 基础 CRUD API + project_member 加 role + activity_log 加 project_id | 后端为主 |
| **P2 Memory 核心**（1-2 周） | doc 加 project_id + projectmemory 包（蒸馏任务、游标）+ chat 上下文注入打通 | 后端 + LLM |
| **P3 决策工作流**（1 周） | decision ADR 表单/列表 UI + agent 起草 CLI 命令 + accept 流转 | 全栈 |
| **P4 里程碑与目标 UI**（1 周） | milestone/goal 的前端 + issue 关联 milestone | 前端为主 |
| **P5 打磨** | 蒸馏质量调优、token 预算、权限边界测试 | 全栈 |

每个阶段结束跑通对应集成测试（repo 有成熟的 handler 测试模式可循）。

---

## 11. 风险与取舍

| 取舍/风险 | 决策 |
| --- | --- |
| **不用向量库做记忆检索** | pg_trgm 全文 + 结构化查询足够（决策数量级：单项目 < 数百条）。避免引入新基础设施。若未来 narrative 需要语义检索，pgvector 扩展（项目已用 pgvector 镜像）是升级路径 |
| **Decision 必须人确认** | agent 起草 → 人 accept。决策是"逻辑原因"的权威记录，全自动会产生不可信内容，违背产品"nothing ships without a human"的哲学 |
| **Narrative 用 doc 而非独立表** | 免费获得版本历史 = 记忆快照。代价是 doc 列表里会多出 Memory 特殊文档，用 `doc.project_id IS NOT NULL` 在通用列表中过滤即可 |
| **activity_log 双写 project_id** | 有轻微不一致风险，由应用层在同一事务中写入保证；不加 FK 遵循 repo 现有规范 |
| **蒸馏质量依赖模型** | 固定章节骨架 + 输入范围显式记录（doc_version message 字段记录"基于事件 X→Y 蒸馏"），坏输出可人工修复且可追溯 |

---

## 附：与上游同步策略

所有改动在 `ext/project-memory` 分支进行。涉及的新迁移从 758 开始编号（上游当前最大 757），降低未来合并 upstream/main 时的冲突面。
