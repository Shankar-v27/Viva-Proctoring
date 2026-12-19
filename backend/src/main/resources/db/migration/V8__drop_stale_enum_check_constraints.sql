-- Remove legacy Hibernate-generated enum CHECK constraints on PostgreSQL so expanded
-- application enums (QUESTION_GENERATION, CLOUD_API, LOCAL_MODEL, TAB_SWITCH, FULLSCREEN_EXIT)
-- persist cleanly without constraint violations.
ALTER TABLE ai_requests DROP CONSTRAINT IF EXISTS ai_requests_workload_type_check;
ALTER TABLE ai_requests DROP CONSTRAINT IF EXISTS ai_requests_complexity_check;
ALTER TABLE ai_requests DROP CONSTRAINT IF EXISTS ai_requests_priority_check;
ALTER TABLE ai_requests DROP CONSTRAINT IF EXISTS ai_requests_status_check;

ALTER TABLE routing_decisions DROP CONSTRAINT IF EXISTS routing_decisions_selected_path_check;

ALTER TABLE proctoring_events DROP CONSTRAINT IF EXISTS proctoring_events_event_type_check;
ALTER TABLE proctoring_events DROP CONSTRAINT IF EXISTS proctoring_events_severity_check;
ALTER TABLE proctoring_events DROP CONSTRAINT IF EXISTS proctoring_events_resolution_status_check;

ALTER TABLE viva_sessions DROP CONSTRAINT IF EXISTS viva_sessions_status_check;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE question_bank_items DROP CONSTRAINT IF EXISTS question_bank_items_difficulty_check;
ALTER TABLE question_bank_items DROP CONSTRAINT IF EXISTS question_bank_items_status_check;
ALTER TABLE question_bank_documents DROP CONSTRAINT IF EXISTS question_bank_documents_status_check;
