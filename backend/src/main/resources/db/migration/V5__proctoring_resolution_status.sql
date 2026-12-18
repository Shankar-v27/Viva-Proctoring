-- Phase 5/6: Proctoring incident resolution workflow fields

ALTER TABLE proctoring_events ADD COLUMN IF NOT EXISTS resolution_status VARCHAR(32) NOT NULL DEFAULT 'OPEN';
ALTER TABLE proctoring_events ADD COLUMN IF NOT EXISTS resolved_by VARCHAR(64);
ALTER TABLE proctoring_events ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP;
ALTER TABLE proctoring_events ADD COLUMN IF NOT EXISTS resolution_note VARCHAR(512);
