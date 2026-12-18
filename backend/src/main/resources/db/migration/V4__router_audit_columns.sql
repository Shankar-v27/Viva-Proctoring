-- Phase 3: Auditable Go Router decision fields

ALTER TABLE routing_decisions ADD COLUMN IF NOT EXISTS reason_code VARCHAR(64);
ALTER TABLE routing_decisions ADD COLUMN IF NOT EXISTS privacy_restricted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE routing_decisions ADD COLUMN IF NOT EXISTS rejected_alternatives_json VARCHAR(4096);
ALTER TABLE routing_decisions ADD COLUMN IF NOT EXISTS fallback_used BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE routing_decisions ADD COLUMN IF NOT EXISTS provider_or_model VARCHAR(128);
ALTER TABLE routing_decisions ADD COLUMN IF NOT EXISTS routing_latency_ms DOUBLE PRECISION;
