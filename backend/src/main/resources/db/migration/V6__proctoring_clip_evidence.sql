-- Short local video snippet evidence reference for proctoring incidents

ALTER TABLE proctoring_events ADD COLUMN IF NOT EXISTS clip_evidence_id VARCHAR(64);
