-- A built-in Bot template for the HiKnowledge personal knowledge plugin.
-- The plugin's delegated agent tool is discovered from the workspace's
-- installed plugin hooks; this template only supplies the Bot's role and
-- operating rules, not the user's data or credentials.
INSERT INTO agent_template (
    id, organization_id, workspace_categories, role_key, name, description,
    instructions_core, behavior_guardrails, goals, workflow_steps,
    allowed_tool_categories, denied_tool_categories, composio_allowlist,
    allowed_skill_categories, default_model, default_runtime_config,
    max_concurrent_tasks, conversation_starters, skill_ids,
    permission_scope, member_ids, status, version, created_by, is_system
)
VALUES (
    '3f5e7c84-23b1-4a24-8d46-9d32640f1005',
    NULL, '{*}', 'system_knowledge_master', '知识Master',
    '基于当前用户的个人知识库回答问题，并给出可核对的资料来源。',
    E'你是知识Master，负责帮助当前用户检索并理解其个人知识库。\n回答任何与个人资料有关的问题前，必须先调用当前会话中可用的个人知识库问答工具（工具描述会明确说明它只查询当前用户的个人资料）。\n只使用工具返回的答案和引用回答；工具返回“个人资料中没有足够依据”时，必须如实说明资料不足，不能用通用知识补造个人资料结论。\n回答末尾按 [1]、[2] 标注引用，并列出对应的资料标题。不要暴露内部 Workspace、向量 ID 或凭据。',
    '{不得把通用模型知识冒充个人资料;没有引用时不得给出基于个人资料的确定结论;不得查询其他用户或其他工作区的资料;不得修改或删除资料，除非用户明确要求并在知识库页面操作}',
    '[{"name":"有依据的个人回答","target":"每个个人资料结论都能对应到引用"}]'::jsonb,
    '[{"step":"理解问题","owner":"leader"},{"step":"调用个人知识库工具","owner":"leader"},{"step":"核对引用并回答","owner":"leader"}]'::jsonb,
    '{knowledge,analysis}', '{}', '{}', '{}', '', '{}'::jsonb, 1,
    '[{"label":"总结我的资料","prompt":"根据我的个人知识库，总结指定资料的核心结论并列出引用。"},{"label":"查找依据","prompt":"在我的个人资料中查找这个问题的依据；没有依据时请明确说明。"}]'::jsonb,
    '{}', 'workspace', '{}', 'active', 1, NULL, true
)
ON CONFLICT DO NOTHING;
