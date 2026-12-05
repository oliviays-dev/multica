# 项目记忆模块 · 产品技术方案

> 状态：v1（聚焦记忆模块，取代 project-memory-and-outcome.md 中记忆相关章节的实施口径；目标/里程碑/Outcome 设计仍见原文档）
> 日期：2026-11-28

---

## 1. 定位与范围

**做什么**：为项目提供三层记忆——**项目概览**（蒸馏摘要）、**决策**（人确认过的选择记录）、**时间线**（自动事件流）——并通过一个独立的 **MemoryAgent（记忆代理）** 统一负责所有记忆内容的生成与维护。

**不做什么**：不做"人 / 团队 / AI 伙伴"维度的记忆（后续独立课题）；不做向量库语义检索（pg_trgm + 结构化查询够用，pgvector 是预留升级路径）。

**范围边界**：所有记忆都是**项目的属性**，不是人的属性。该边界保证将来新增人/团队维度记忆时与本模块不冲突。

**模块间关系（高内聚低耦合）**：

| 边界 | 契约 |
| --- | --- |
| 项目管理模块（已有）→ 记忆模块 | 只提供事件流（activity_log 加 project_id）与存储载体（doc 加 project_id）；不理解记忆语义 |
| 记忆模块 → 项目管理模块 | 只写两类数据：`doc(project_id)`（概览卡）与 `project_decision`（决策草稿）；**绝不直接写** issue / project 核心字段 |
| MemoryAgent → 记忆模块 | 所有记忆生成操作（蒸馏、起草）的唯一执行者，人类修正也经其接口登记（见 §5） |

---

## 2. 用户可见设计（GUI）

**入口**：项目详情新增第四个一等 Tab「记忆」，与 概览 / 任务 / 活动 并列。蒸馏产生新内容时 Tab 上显示未读圆点。

**页面结构**（线框稿：`docs/design/wireframes/project-memory-tab.html`）：

```
记忆 Tab
├── 项目概览卡          ← 原叙事卡改名（见下）
│   ├── 固定骨架：当前状态 / 近期进展 / 关键决策 / 风险与阻塞
│   ├── 操作：✎ 人工编辑 · ↻ 重新蒸馏
│   └── 来源行（强制）：蒸馏事件范围 · 生成时间 · 生成者 · 历史版本入口
├── 二级切换：决策 N | 时间线          筛选：全部/状态/时间
│   ├── 决策列表：ADR 结构（背景/备选/决定/影响/证据）+ 状态徽章 + 展开详情
│   │   └── agent 起草项带「待确认」徽章，行内 [接受][拒绝][编辑]
│   └── 时间线列表：只读事件流，游标分页
└── ＋ 新建决策
```

**「项目概览」卡 vs「概览」Tab 的命名区分**（界面文案需显式表达）：

| | 概览 Tab（已有） | 项目概览卡（本模块） |
| --- | --- | --- |
| 本质 | 结构化数据的**实时视图**（状态/进度/动态） | 自然语言的**蒸馏摘要** |
| 时效 | 实时 | 有版本，标注"基于事件 X→Y 蒸馏 · 时间 · 生成者" |
| 修改 | 随数据自动变 | 人工可改写；改写后蒸馏暂停 |

**三层各自的感知/查看/修正通道**：

| 层 | 感知 | 查看 | 修正 |
| --- | --- | --- | --- |
| 项目概览 | Tab 圆点 | 默认展开置顶 | ✎ doc 编辑器人工改写（**改写后自动暂停蒸馏**，↻ 是唯一恢复途径）；↻ 触发 MemoryAgent 重算 |
| 决策 | 待确认徽章 | 列表 + 展开详情 | 状态机操作（接受/拒绝/取代）+ 结构化表单编辑；agent 起草项必须人确认 |
| 时间线 | 无（被动层） | 二级 Tab 筛选查看 | ❌ 不可变；事实有误去改源头任务 |

---

## 3. 决策（Decisions）业务逻辑

**ADR 格式**：`背景 / 备选（含权衡）/ 决定 / 影响` 四段 + 证据链。编号项目内递增（DEC-001）。

**状态机**：

```
                ┌──────── 拒绝（留档，记录拒绝原因）────────→ rejected
agent 起草 → proposed ── 接受（记录决定人/时间）──→ accepted ── 被新决策取代 ──→ superseded（→ 指向取代者）
人直接新建 ↗（跳过 proposed，直接 accepted）
```

**关键规则**：
1. **人确认原则**：agent 只能产生 proposed；accepted 必须由有权限的人显式操作。被拒绝的 agent 建议同样保留——"考虑过并否决"是项目记忆的一部分。
2. **取代链**：决策演进不删旧记录，superseded 指向新决策，形成可回溯的决策演化树。
3. **证据链**：evidence_refs 多态指针（issue / task run / chat 片段 / doc 段落），是决策可信度的锚。
4. **权限**：接受/拒绝/编辑 = 项目负责人 + 项目管理员（复用 `canManageProjectAccess`）+ workspace owner/admin；普通项目成员可看、可在 CLI 里提交 proposed。
5. **消费**：agent 领取项目内任务时，注入 accepted 决策的标题列表（防违背既定方向）；详情按需拉取，控 token。

---

## 4. 时间线（Timeline）业务逻辑

- **采集**：复用 `activity_log` 加 `project_id` 列，写 issue 活动时同事务双写。项目级事件（决策接受、里程碑交付、目标变更）同样写入。
- **不可变**：无编辑接口。它是决策证据与蒸馏原料的来源，必须客观。
- **消费方**：① 人工筛选回溯；② MemoryAgent 蒸馏原料（游标 = activity_log id，记录"蒸馏到哪了"）。
- **单一事实来源约束**：时间线不修；源头数据修正后时间线自然反映。

---

## 5. MemoryAgent（记忆代理）设计 ⭐

**为什么独立抽象**：记忆的生成与维护（蒸馏时机、prompt 质量、起草判断、人工覆盖处理）是一套独立且需要持续迭代的领域逻辑。集中到一个 agent 抽象里，prompt 策略、触发策略、质量规则都在一处演进，不散落在业务代码里。

**职责（只做这三件事）**：
1. **蒸馏项目概览**：从时间线游标增量读取事件 + 读当前决策/目标/里程碑 → 更新 doc 形式的概览卡。
2. **起草决策**：从事件流中识别决策信号（方向反转、方案取舍、阻塞超时）→ 产出 proposed 决策草稿。
3. **记忆质量维护**：人工覆盖检测（暂停/恢复蒸馏）、蒸馏失败重试与告警、（远期）记忆淘汰与归档。

**形态决策**：MemoryAgent 是**系统内置的服务化代理，不是看板上可见的成员**。执行后端可插拔：

| 后端 | 说明 | 取舍 |
| --- | --- | --- |
| **v1：内置 LLM 任务**（默认） | server 内定时/事件任务，直接调 LLM（复用已有 llm retry policy 基础设施） | 零额外部署；蒸馏是结构化摘要任务，不需要编码 agent 的工具能力 |
| v2：Multica agent CLI（可选） | 把蒸馏作为任务派给项目绑定的 agent CLI | 蒸馏质量上限更高（agent 可主动翻任务详情），但依赖 runtime 在线、成本高；通过同一接口切换，业务层无感 |

**接口契约（模块解耦的关键）**：

```
输入（只读）：activity_log(project_id, 游标之后) + project_decision + project_goal + project_milestone
输出（受控）：doc(project_id 概览卡) 覆盖写（doc_version 留痕）
             project_decision 仅 inserted as proposed
禁止：写 issue / project / member 等项目管理核心数据
```

**触发与幂等**：
- 事件驱动：项目新增 N 条（默认 10）未蒸馏事件 → 触发增量蒸馏
- cron 兜底：每 24h 扫描，防事件风暴丢更新
- 幂等：游标存于项目设置（`memory_cursor`），失败重试不产生重复版本
- 人工覆盖优先：人编辑过概览卡 → 蒸馏暂停（`memory_state=manual_override`），仅 ↻ 或事件超阈值（默认 50 条）时恢复

**Prompt 管理**：prompt 模板版本化收在 `server/internal/projectmemory/prompts/`，固定输出骨架（四段章节）保证解析稳定；模板改动走 PR review——这是"集中迭代"的落点。

**可观测**：每次蒸馏记录（输入游标区间 / 模板版本 / token 用量 / 耗时 / 结果）；失败进告警。

---

## 6. 数据模型（仅记忆相关）

```sql
-- 1. 概览卡载体：复用 doc
ALTER TABLE doc ADD COLUMN project_id UUID;
CREATE INDEX idx_doc_project ON doc(project_id);

-- 2. 决策
CREATE TABLE project_decision (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    project_id UUID NOT NULL,
    number INT NOT NULL,                       -- DEC-001
    title TEXT NOT NULL,
    context TEXT NOT NULL,
    options JSONB NOT NULL DEFAULT '[]',
    decision TEXT NOT NULL,
    consequences TEXT,
    status TEXT NOT NULL DEFAULT 'proposed'
        CHECK (status IN ('proposed','accepted','rejected','superseded')),
    superseded_by UUID REFERENCES project_decision(id),
    evidence_refs JSONB NOT NULL DEFAULT '[]',
    drafted_by_type TEXT NOT NULL,
    drafted_by_id UUID NOT NULL,
    decided_by_type TEXT, decided_by_id UUID, decided_at TIMESTAMPTZ,
    created_at/updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, number)
);

-- 3. 时间线：复用 activity_log
ALTER TABLE activity_log ADD COLUMN project_id UUID;
CREATE INDEX idx_activity_log_project ON activity_log(project_id, created_at DESC);

-- 4. 蒸馏游标与状态（项目设置 JSONB 内，不建新表）
-- memory_cursor: activity_log id；memory_state: idle|manual_override|distilling
```

迁移编号从 758 起（上游当前最大 757）。无外键遵循 repo 现有规范，引用一致性由应用层保证。

---

## 7. API 与 CLI

```
REST（/api/v1）
GET  /projects/{id}/memory                  # 聚合：概览卡 + 决策摘要 + 时间线游标
GET  /projects/{id}/memory/timeline?cursor=
POST /projects/{id}/memory/distill          # 手动触发（↻ 按钮）
PATCH/POST/GET /projects/{id}/decisions…    # CRUD + accept/reject/supersede

CLI（agent 同权使用）
multica memory read   [--section overview|decisions|timeline]
multica memory distill
multica decision draft  --project P --title T --context C --options ...   # 仅 proposed
multica decision accept/reject/supersede DEC-004
```

---

## 8. 实施阶段

| 阶段 | 内容 | 交付判据 |
| --- | --- | --- |
| P1 决策 + 时间线 | 表迁移、CRUD/状态机 API、CLI、记忆 Tab（决策+时间线，无 LLM） | 全流程无 LLM 可用 |
| P2 MemoryAgent v1 | 蒸馏任务 + 游标 + 概览卡 + 人工覆盖暂停逻辑 + 可观测 | 概览卡自动生成且可人工修正 |
| P3 决策起草 | MemoryAgent 决策信号识别 + proposed 草稿 + 确认流打磨 | agent 起草 → 人接受全链路 |
| P4 打磨 | 蒸馏质量调优、token 预算、权限边界测试 | — |

---

## 9. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 蒸馏质量差摧毁信任 | 固定骨架 + 来源行强制展示 + 人工改写优先（改写即暂停机器覆盖） |
| agent 起草噪音 | proposed 必须人确认；拒绝留档；起草阈值后续可配 |
| 时间线双写不一致 | 同事务写入；不加 FK 由应用层保证（repo 规范） |
| LLM 成本失控 | 概览卡限 ~2000 token；决策注入只给标题列表；蒸馏事件驱动非周期轰炸 |
