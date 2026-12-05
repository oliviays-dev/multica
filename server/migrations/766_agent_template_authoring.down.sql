ALTER TABLE agent_template
    DROP COLUMN IF EXISTS conversation_starters,
    DROP COLUMN IF EXISTS skill_ids,
    DROP COLUMN IF EXISTS permission_scope,
    DROP COLUMN IF EXISTS member_ids;
