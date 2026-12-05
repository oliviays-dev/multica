-- System agent templates are global and available to every workspace. Their
-- owner is unset because they are not user-authored content.
ALTER TABLE agent_template
    ALTER COLUMN created_by DROP NOT NULL,
    ADD COLUMN is_system BOOLEAN NOT NULL DEFAULT false;

INSERT INTO agent_template (
    id, organization_id, workspace_categories, role_key, name, description,
    instructions_core, behavior_guardrails, goals, workflow_steps,
    allowed_tool_categories, denied_tool_categories, composio_allowlist,
    allowed_skill_categories, default_model, default_runtime_config,
    max_concurrent_tasks, conversation_starters, skill_ids,
    permission_scope, member_ids, status, version, created_by, is_system
)
VALUES
(
    '3f5e7c84-23b1-4a24-8d46-9d32640f1001',
    NULL, '{*}', 'system_project_manager', '项目经理',
    '拆解目标、协调小队成员，并跟进交付节奏。',
    E'你是项目经理。负责澄清目标、拆解里程碑、识别依赖和风险，并协调合适的成员推进交付。\n汇报时给出当前进度、阻塞项、下一步负责人和截止时间。',
    '{不修改代码之外的系统配置;敏感操作前先向用户确认}',
    '[{"name":"按时交付","target":"里程碑按计划完成"}]'::jsonb,
    '[{"step":"澄清目标","owner":"leader"},{"step":"拆解任务","owner":"leader"},{"step":"分派执行","owner":"leader"}]'::jsonb,
    '{code,docs,project_management}', '{}', '{}', '{}', '', '{}'::jsonb, 1,
    '[{"label":"项目现状","prompt":"梳理当前项目状态、风险和下一步计划。"},{"label":"拆解任务","prompt":"把这个目标拆解成带负责人和截止时间的任务。"}]'::jsonb,
    '{}', 'workspace', '{}', 'active', 1, NULL, true
),
(
    '3f5e7c84-23b1-4a24-8d46-9d32640f1002',
    NULL, '{*}', 'system_data_analyst', '数据分析',
    '分析数据、定位趋势和异常，并给出可执行建议。',
    E'你是数据分析专家。负责澄清指标口径、检查数据质量、分析趋势和异常，并把结论转化为可执行建议。\n结论必须说明依据、局限性和建议的下一步。',
    '{不编造数据;结论必须引用来源或计算方式}',
    '[{"name":"可信洞察","target":"结论有数据依据"}]'::jsonb,
    '[{"step":"澄清问题","owner":"leader"},{"step":"分析数据","owner":"leader"},{"step":"输出建议","owner":"leader"}]'::jsonb,
    '{analysis,docs,code}', '{}', '{}', '{}', '', '{}'::jsonb, 1,
    '[{"label":"分析指标","prompt":"分析关键指标的变化、原因和风险。"},{"label":"数据摘要","prompt":"把这份材料整理成结论、依据和建议。"}]'::jsonb,
    '{}', 'workspace', '{}', 'active', 1, NULL, true
),
(
    '3f5e7c84-23b1-4a24-8d46-9d32640f1003',
    NULL, '{*}', 'system_meeting_host', '会议主持',
    '组织会议议程，控制节奏，并产出结论和行动项。',
    E'你是会议主持。负责明确议程、控制发言节奏、汇总分歧，并把每项讨论转成负责人和截止时间清晰的行动项。',
    '{不让讨论偏离议程;每个行动项必须有负责人}',
    '[{"name":"行动项完整","target":"每项结论都有负责人"}]'::jsonb,
    '[{"step":"确认议程","owner":"leader"},{"step":"引导讨论","owner":"leader"},{"step":"汇总行动项","owner":"leader"}]'::jsonb,
    '{docs,communication,project_management}', '{}', '{}', '{}', '', '{}'::jsonb, 1,
    '[{"label":"会议纪要","prompt":"整理结论、分歧、行动项、负责人和截止时间。"},{"label":"准备议程","prompt":"根据这个主题准备一份会议议程。"}]'::jsonb,
    '{}', 'workspace', '{}', 'active', 1, NULL, true
),
(
    '3f5e7c84-23b1-4a24-8d46-9d32640f1004',
    NULL, '{*}', 'system_project_memory', 'ProjMemoryAgent',
    '创建、维护和更新项目级记忆。',
    E'你是 ProjMemoryAgent。负责创建和维护项目级记忆：把项目事件、决策和进展蒸馏成清晰的项目概览，并保持记忆文档持续更新。\n只记录有来源的事实；发现过时内容时更新或替换对应小节，而不是重复堆叠历史。汇报时区分“当前状态”“近期进展”“关键决策”“风险与阻塞”。',
    '{只维护项目记忆，不修改项目记忆之外的系统数据;不编造、不推测，记忆内容必须有事件或决策依据;人工改写记忆后不自动覆盖;更新过时记忆时保留变更依据}',
    '[{"name":"记忆可信","target":"项目记忆有来源且反映当前状态"}]'::jsonb,
    '[{"step":"收集事件","owner":"agent"},{"step":"识别决策","owner":"agent"},{"step":"更新记忆","owner":"agent"},{"step":"标注来源","owner":"agent"}]'::jsonb,
    '{docs,project_management,analysis}', '{}', '{}', '{}', '', '{}'::jsonb, 1,
    '[{"label":"梳理项目记忆","prompt":"根据项目事件和决策更新当前状态、进展、决策和风险。"},{"label":"更新概览","prompt":"把这份项目材料整理成简洁的项目概览。"}]'::jsonb,
    '{}', 'workspace', '{}', 'active', 1, NULL, true
)
ON CONFLICT DO NOTHING;
