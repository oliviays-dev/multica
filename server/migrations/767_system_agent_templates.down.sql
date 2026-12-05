DELETE FROM agent_template
WHERE role_key IN ('system_project_manager', 'system_data_analyst', 'system_meeting_host', 'system_project_memory')
  AND is_system;

ALTER TABLE agent_template DROP COLUMN IF EXISTS is_system;
