# 项目智能体成员制（显式 Agent Membership）· 设计方案

> 状态：v1 待评审
> 日期：2026-11-28
> 前置：P1 决策模块、M1/M2 项目记忆（纯 Markdown）已落地；`projectaccess` 双主体可见性模型为本次替换对象

---

## 0. 结论先行

| # | 改动 | 层 |
| --- | --- | --- |
| 1 | **智能体成为项目的一等成员**：显式授权（每项目一份智能体名单），不再"权限跟随其所有者" | 迁移 764 + 数据回填 |
| 2 | **责任链规则**：智能体生效成员 = 显式授权 ∧ 所有者是人成员 ∧ 未归档。所有者退出项目 → 其智能体自动失效（计算时判定，不做级联删除） | 判定层 |
| 3 | **可见性与操作判定改造**：agent 身份的请求（task token / X-Agent-ID）的私有项目可见集，从"所有者主体"切换为"智能体成员主体" | `projectaccess` |
| 4 | **入口校验**：分配任务 / @提及 / 项目绑定 chat 时，目标智能体必须是成员，否则明确报错并引导添加 | handler + 前端选择器 |
| 5 | **访问权限弹窗改版**：成员区拆为「人成员」+「智能体成员（按所有者分组）」两个 picker，摘除"跟随所有者"提示 | UI |

**不做什么**：不给"未授权智能体"提供静默降级（缺少成员资格必须显式报错）；不让无所有者的智能体独立成为成员（责任链）；不改人成员的任何语义。

---

## 1. 现状与问题

### 1.1 现行规则

`projectaccess` 的可见性以**人的主体集合（principals）**计算：

- 成员请求：1 个主体 = 该成员自己。
- **智能体运行：2 个主体 = 触发人 + 智能体所有者，且要求两者都可见该项目才可见**（`projectaccess.go` 顶部注释；`ForMember` 按 `project_member` 行计算）。

由此推出的现状（即截图红框提示"智能体的权限跟随其所有者"）：

- 人 A 是私有项目成员 → A 的**全部** 5 个智能体都自动可参与该项目，无法只挑 2 个。
- 人 A 不是成员 → A 的智能体即使被指派也无法工作（且指派时无明确引导）。

### 1.2 问题

1. **粒度错误**：授权对象是人，执行对象是智能体——"A 的智能体都自动入组"意味着 A 无法约束自己的智能体阵列。
2. **无显式名单**：项目实际由哪些智能体参与，无处查看、无处审计。
3. **报失焦**：智能体不可参与时，错误发生在运行/认领深处，用户看到的是模糊失败而非"请把它加入项目"。

---

## 2. 新模型：显式智能体成员制

### 2.1 三条核心规则

| 规则 | 内容 | 理由 |
| --- | --- | --- |
| **R1 显式授权** | 私有项目的智能体参与资格 = `project_agent_member` 中的一条显式记录。授权不随所有者自动扩散 | 用户点名要的能力（A 的 5 个 Agent 只有 2 个入组） |
| **R2 责任链** | 智能体的**生效成员** = 显式授权 ∧ 所有者是人成员 ∧ 智能体未归档。三个条件任一破坏 → 自动失效 | 无人负责的智能体不应在私有项目里工作；所有者退出 → 其智能体自动停，无需级联删除逻辑 |
| **R3 计算时判定** | 生效成员在每次判定时计算（JOIN），不做级联维护 | 所有权转移/成员移除等上游变化即时生效，无双写不一致 |

### 2.2 生效成员的定义式

```
effectiveAgentMember(P, A) ≜
    (P, A) ∈ project_agent_member                 -- 显式授权
  ∧ owner(A) ∈ project_member(P) ∧ 非guest        -- 责任链（人成员身份）
  ∧ A 未归档                                       -- 生命周期
```

公开（整个工作区）项目：不启用智能体名单（与现有人成员一致，名单行保留休眠）。

### 2.3 人与智能体的关系变化（对照）

| 场景 | 现状 | 新模型 |
| --- | --- | --- |
| A（成员）的 5 个智能体 | 全部自动可参与 | 只有被显式加入的 2 个可参与 |
| A 被移出项目 | A 的智能体仍经"所有者可见"链尝试（实际已被人成员卡住） | 其 5 个智能体立即全部失效（责任链） |
| B 的智能体被指派到 A 管理的私有项目 | 指派被"B 不可见"隐式卡住 | 指派时明确报错"该智能体不是项目成员"，可引导添加（仍需 B 是成员才可加入） |
| 智能体发起的读取/认领 | 按所有者的可见集 | 按智能体自己的成员集 |

---

## 3. 数据模型（迁移 764）

```sql
CREATE TABLE project_agent_member (
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    agent_id     UUID NOT NULL,
    added_by_type TEXT NOT NULL CHECK (added_by_type IN ('member', 'agent')),
    added_by_id   UUID NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, agent_id)
);
CREATE INDEX idx_project_agent_member_project ON project_agent_member(project_id);
CREATE INDEX idx_project_agent_member_agent ON project_agent_member(agent_id);

-- 回填：存量私有项目按现行规则补名单（所有者 ∈ 人成员 的未归档智能体），
-- 保证开关打开前后行为一致——用户只做"修剪"，不做"重建"。
INSERT INTO project_agent_member (workspace_id, project_id, agent_id, added_by_type, added_by_id)
SELECT p.workspace_id, p.project_id, pm.user_id, 'member', pm.user_id
FROM (SELECT DISTINCT id AS project_id, workspace_id FROM project WHERE visibility = 'private') p
JOIN project_member pm ON pm.project_id = p.project_id
JOIN agent a ON a.owner_id = pm.user_id
    AND a.workspace_id = p.workspace_id
    AND a.archived_at IS NULL
WHERE NOT EXISTS (
    SELECT 1 FROM project_agent_member pam
    WHERE pam.project_id = p.project_id AND pam.agent_id = a.id
);
```

要点：
- **不加外键**（repo 规范）；agent 删除 / 项目删除的应用层清扫在各自事务里做。
- `project_member`（人）完全不动；`manager_id` 永远是人（智能体不做管理动作）。
- 名单行对公开项目休眠（与 `project_member` 同款语义），翻转为私有时原名单直接生效。

---

## 4. 权限判定改造（命中点清单）

| # | 链路 | 现状 | 新规则 | 落点 |
| --- | --- | --- | --- | --- |
| E1 | 私有项目可见集（人） | `projectaccess.ForMember` | 不变 | — |
| E2 | **智能体身份请求的可见集**（task token / daemon claim / X-Agent-ID 读项目内容） | 所有者（+触发人）的可见集 | `ForAgentMember(agent)`：私有项目可见 ⇔ 生效成员 | `projectaccess` 新增；`resolveActor` 判定为 agent 的请求切换到该函数 |
| E3 | **指派任务**给智能体（人操作） | 指派者可见即可（智能体侧隐式） | 指派者可见（不变）**∧ 目标智能体是生效成员**；否则 403 + `agent_not_member` 错误码（前端引导加入） | 指派/批量指派 handler |
| E4 | **@提及**智能体 | 同上隐式 | 同 E3；提及选择器对私有项目只列生效成员 | mention 解析 + 提及 picker |
| E5 | **项目绑定 chat 认领上下文** | 校验 session 归属/项目可见 | 追加：chat 所用智能体是生效成员，否则认领拒绝 + 结构化错误 | `claim_project_context` |
| E6 | 运行列表脱敏 | `redactHiddenProjectTasks` 按 hidden 集 | 自动继承 E2（无独立改动） | — |
| E7 | **决策起草**（agent 起草 proposed） | 校验项目可见/成员 | agent 身份写入须是生效成员（人规则不变） | decision create |
| E8 | 记忆/时间线读取（后续） | — | 生效成员可见（随 M2 注入一并生效） | — |

**人成员语义零改动**：E2 只作用于 actorType=agent 的请求；人主体判定、guest 规则、`requireProjectVisible` 对人请求的行为不变。

---

## 5. API

```
GET    /api/projects/{id}/agents              # 生效 + 失效名单（含 owner 信息与失效原因）
POST   /api/projects/{id}/agents              # 批量加入 { "agent_ids": [...] }（manager 门禁）
DELETE /api/projects/{id}/agents/{agentId}    # 移除（manager 门禁）
```

- `GET .../agents` 响应元素：`agent_id / name / owner_id / owner_name / effective(true|false) / inactive_reason(owner_left|archived) / added_at`——前端按 owner 分组渲染，失效行置灰并标注原因。
- `POST /agents` 校验：目标智能体未归档、其所有者是人成员且非 guest（违反项在响应里逐个给出 `rejected: [{agent_id, reason}]`）。
- 既有 `GET/POST/DELETE /members`（人）契约不变；`GET /members` 的响应**不变**，智能体名单独立成端点，避免人列表的消费者（决策弹窗等）感知模型变化。
- 门禁与错误码对齐现有决策端点风格（manager 判定复用 `projectAccessManager`）。

---

## 6. UI

### 6.1 访问权限弹窗（本次截图场景）

```
┌─ 访问权限 ──────────────────────────────────────────────┐
│ ○ 整个工作区   ● 仅项目成员                              │
│                                                         │
│ 项目成员 · 3                                            │
│ [＋ 添加工作区成员]                                      │
│ ── 负责人 · 管理访问权限 ──  ×                           │
│ ── Jerry <jerry@test.local> ── ×                        │
│                                                         │
│ 项目智能体 · 2                       [＋ 添加智能体]     │
│ ── Agent Mika（所有者：你）──────────────  ×             │
│ ── Agent Scout（所有者：Jerry）──────────  ×             │
│ ⚠ Scout 已失效：所有者 Jerry 不是项目成员    [重新加入]   │
│                                                         │
│ 🛡 只有名单里的成员可以访问…                              │
│ 🤖 智能体需被显式加入名单才会参与本项目；                 │
│    其所有者需为项目成员，否则智能体自动失效。              │
│                                              [完成]     │
└─────────────────────────────────────────────────────────┘
```

- 移除红框旧提示"智能体的权限跟随其所有者"，替换为上方两行新规则文案。
- 智能体 picker：搜索智能体名；行 = 头像 + 名 + `所有者：X`；所有者非成员/已归档 → 置灰禁选并给原因。
- 人成员行的增强（可后置）：折叠显示"其 2/5 个智能体已加入"，点开快加。

### 6.2 其他选择器同步过滤

- 任务指派 / 批量指派、@提及、项目绑定 chat 的智能体选择：私有项目下只列生效成员；不可选行给原因。
- 指派失败的 API 错误（`agent_not_member`）在 toast 中给出动作引导。

---

## 7. 生命周期与边界情况

| 事件 | 行为 |
| --- | --- |
| 所有者被移出项目成员 | 其智能体**自动失效**（R2 计算时判定）；名单行保留并标失效原因，owner 重新加入即自动恢复 |
| 智能体归档 | 失效（`inactive_reason=archived`）；解除归档自动恢复 |
| 智能体删除 | 应用层清扫名单行（智能体删除事务内） |
| 智能体所有者转移 | 责任链重算：新所有者是人成员 → 保持生效；否则失效 |
| 项目翻转为公开 | 名单休眠（同 `project_member` 语义），行为回到"全部工作区" |
| lead 为智能体的私有项目 | 回填包含 lead；移除 lead 成员资格被拒绝（同 P1 对人 lead 的保护） |
| guest 拥有的智能体 | 不可加入（添加时拒绝，reason=owner_guest） |
| 成员（人）批量移除 | 其智能体随之批量失效（自动，无需操作） |

---

## 8. 兼容与灰度

| 项 | 方案 |
| --- | --- |
| 存量行为连续性 | 迁移回填按现行规则补名单 → 开关打开瞬间"有效智能体集合"不变，用户只做修剪 |
| 开关 | `FF_PROJECT_AGENT_MEMBERS`（默认 off）：off = 双主体旧规则 + 弹窗旧文案；on = 显式成员制全链生效 |
| 打开顺序 | 建议先回填迁移，再开 flag；两个动作解耦 |
| 回滚 | 关 flag 即回到旧规则；回填名单无害保留 |

---

## 9. 实施切分

| 步骤 | 内容 | 规模 |
| --- | --- | --- |
| S1 | 迁移 764 + 回填 + `projectaccess.ForAgentMember`（含生效成员 SQL） | 小-中 |
| S2 | E2/E3/E4/E5 判定切换（agent 身份分支 + 指派/提及校验 + 错误码），flag 包裹 | 中 |
| S3 | agents 名单 API（list/add/remove + 校验拒绝明细） | 小 |
| S4 | 访问权限弹窗改版（双 picker + 分组 + 失效标注 + 新文案） | 中 |
| S5 | 指派/提及选择器过滤 + 失败引导；生命周期边界测试补齐 | 小 |

---

## 10. 风险与取舍

| 取舍/风险 | 理由 |
| --- | --- |
| 责任链（owner 必须是人成员）作为必要条件 | 保证私有项目里每个智能体都有可追责的人；代价是"所有者退出连坐"——这是刻意设计，且失效可自动恢复 |
| 独立 `project_agent_member` 表而非扩展 `project_member` 为统一 actor 表 | 人/智能体生命周期规则不同（责任链只对 agent）；独立表使人成员查询与现有消费者零改动；统一表留待未来 actor 模型统一时再议 |
| 指派/提及失败改为显式报错 | 静默跳过会让"指派了但没动"成为新的排查黑洞；错误码 + 引导动作成本更低 |
| 回填而非空名单启动 | 灰度瞬间零破坏；与"显式修剪"的产品目标一致 |
| manager_id 保持人-only | 管理动作需要人确认（同决策"人确认"原则） |

---

## 11. 与既有设计的关系

| 文档 | 影响 |
| --- | --- |
| project-memory-module.md / project-memory-markdown.md（M3 MemoryAgent 蒸馏、记忆注入） | 注入对象限定为**生效成员智能体**——本方案是其前置 |
| decision-thread.md | agent 起草决策增加 E7 门禁；人确认流不变 |
| project-memory-and-outcome.md（成员角色设计） | 人成员角色（lead/admin/member/viewer）与智能体名单正交，后续角色方案在此表之上演进 |
