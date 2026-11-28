# 跨设计协调：企业级智能体模板 × 个人 AI 伙伴 方案对混编小队工作的影响

> 发件：模板/组织架构方案（`docs/product-design/agent-template-personal-companion.md`）
> 收件：人与 AI 混编小队（`docs/design/squad-polymorphic-leader.md` + `554e1cd45`）
> 性质：提前知会，不要求你暂停当前开发或立即改代码

---

## 背景

另一条线正在设计"企业级智能体模板 + 个人 AI 伙伴"体系（完整方案见 `docs/product-design/agent-template-personal-companion.md`）。核心思路是：

1. **Admin 定义岗位模板**（SOP、行为红线、工具白/黑名单），发布到 Org 级模板库。
2. **个人用户从模板库继承 1..N 个模板**创建 AI 伙伴实例（复用现有 `agent` 表，新增 `agent_template_inheritance` 关联表）。
3. **AI 伙伴实例作为一等数字员工**纳入组织架构（新增 `org_assignment` 表：主管、部门、岗位、在职状态）。
4. **Squad 和 Project 加入的是 AI 伙伴实例**，不是模板（现有 `squad_member` 已支持 agent，无需变更）。

**不修改**现有 `agent` 表结构、`permission_mode`、小队调度链（`ResolveSquadLeader`）、autopilot 逻辑。新增的是独立的表和约束层。

---

## 你不需要做的事

| 事项 | 原因 |
|------|------|
| 在 `agent` 表上新增 `template` 或 `agent_type` 字段 | 模板是独立实体（`agent_template` 表），不是 agent 的一个类型；避免在 agent 表上打补丁 |
| 在小队调度链中加入模板相关逻辑 | Phase 2 会在 `ResolveSquadLeader` 之后追加工具边界校验，但那是我们这边的改动，你不需要预留 |
| 修改 `project_agent_member` 设计 | 我们直接采 用你的方案，不另行设计；模板的工具边界约束在你方案的命中点之后叠加 |
| 暂停当前开发 | 我们的正交，不需要你等 |

---

## 未来会触碰你代码的改动点（提前知会）

### 1. Dispatch 链追加工具边界校验（Phase 2）

**时间**：你的小队工作稳定后。

**改动**：在 `ResolveSquadLeader` 解析完成之后、创建 agent run 之前，追加一步校验：该 AI 伙伴的 effective tool set 是否超出其继承模板的 `allowed_tool_categories` 范围。超出则拒绝 dispatch 并返回结构化错误。

**影响**：`server/internal/service/task.go` / `issue_trigger.go` / `squad_handoff.go` 中调用 `ResolveSquadLeader` 后的路径。

**你需要知道的**：
- 校验逻辑独立封装（新包），不侵入你的解析逻辑。
- 人的队长的路径（收件箱通知→人工派活）不经过此校验（因为没有 agent run）。
- AI 伙伴成员被直接指派 issue（绕过 squad leader）时同样触发此校验。

### 2. Org Assignment 离场保护（Phase 3）

**时间**：Phase 3。

**改动**：新增 `org_assignment` 表，为每个 AI 伙伴记录 `supervisor_id`（= agent 的 `owner_id`）。当 Admin 试图移除一个 workspace member 时，如果该 member 是某个 AI 伙伴的主管，返回阻断。

**影响**：`server/internal/handler/workspace.go` 中的成员移除路径（与你的 `member_leads_squads` 阻断点相同位置）。

**你需要知道的**：
- 我们会复用你在 `member_leads_squads` 中的阻断模式，新增一个平行阻断码 `member_supervises_agents`。
- 两个阻断可以同时触发（一个人既管小队又管 AI 伙伴），响应中合并清单。
- 建议在 `workspace.go` 的成员移除 handler 中预留一个统一的"pre-removal check"接口，让两个阻断码可以并列注册，避免嵌套 if-else。

### 3. Squad 成员选择器显示模板红线摘要（Phase 3，加分项）

**时间**：Phase 3，非阻塞。

**改动**：小队详情页添加 AI 伙伴成员时，每个 AI 伙伴旁边显示其继承模板的红线摘要（如"🔒 3 条红线 · 工具: code, docs"），帮助人的队长做出更合理的分派决策。

**影响**：前端 squad 成员 picker 组件。

**你需要知道的**：
- 纯 UI 增强，不改变 `squad_member` 表结构。
- AI 伙伴的 `GET /api/agents/:id` 响应会新增 `inheritance` 嵌套对象（含 guardrails 摘要），你的前端可以直接消费。

### 4. Project Agent Membership 的叠加（Phase 2）

**时间**：你的 `project_agent_member` 落地后。

**改动**：AI 伙伴通过 `project_agent_member` 进入私有项目后，dispatch 时除了你的准入校验（显式授权 ∧ owner 是人成员 ∧ 未归档），还要追加模板工具边界校验。

**影响**：你的 `projectaccess.ForAgentMember` 判定通过后、创建 run 前追加一步。

**你需要知道的**：
- 两层校验是串联的：你的准入判定 → 我们的边界校验。任何一个不通过都拒绝。
- 你不需要实现边界校验本身，只需要在准入通过后调用我们暴露的接口（Phase 2 提供）。

---

## 协调建议

1. **`ResolveSquadLeader` 之后预留一个 hook 点**：不需要现在实现，但在设计时留心让"解析结果 → 创建 run"之间有一个可扩展的中间层，方便后续插入校验步骤。
2. **成员移除的 pre-check 抽象**：如果方便，可以把 `member_leads_squads` 的检查抽取为一个可注册的 pre-removal check 列表，让 `member_supervises_agents` 也能注册进去，避免后续在同一函数里堆叠条件。
3. **`project_agent_member` 的生效成员判定**：你的 `effectiveAgentMember` 是计算时判定的（JOIN），我们很赞同这个设计。模板边界校验也会在 dispatch 时实时计算（不做缓存），保持一致。
4. **如果你的规划视图（F9）需要显示 AI 伙伴的能力边界**：Phase 3 后 `GET /api/agents` 的 `inheritance` 字段可以提供红线/工具范围摘要，你可以在负载概览区域直接使用。

---

## 时间线

| Phase | 内容 | 对你的影响 |
|-------|------|-----------|
| Phase 1 | Org 表 + agent_template + inheritance + Builder 扩展 + LLM 矛盾检测 | **无直接影响**（纯新增） |
| Phase 2 | Dispatch 工具边界校验 + MCP 过滤 + runtime 拦截 + project 叠加 | `ResolveSquadLeader` 后追加校验；`project_agent_member` 后追加校验 |
| Phase 3 | org_assignment + org chart + 主管面板 + 审批流 + 席位扩展 | workspace 成员移除新增阻断码；squad 成员 picker 加红线摘要 |
| Phase 4 | 版本化 + 合规仪表盘 + 结构化规则引擎 | **无直接影响** |
