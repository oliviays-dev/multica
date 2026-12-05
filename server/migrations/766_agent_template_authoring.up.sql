-- Authoring fields shared with the agent creation form. Templates keep these
-- separately from execution settings, which remain bound to the runtime that
-- eventually claims an agent derived from the template.
ALTER TABLE agent_template
    ADD COLUMN conversation_starters JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN skill_ids TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN permission_scope TEXT NOT NULL DEFAULT 'private',
    ADD COLUMN member_ids TEXT[] NOT NULL DEFAULT '{}';
