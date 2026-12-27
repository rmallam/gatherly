-- Migration: Rich AI Invitations, Open-Link Self-RSVP & Guest Engagement Widgets
-- Adds guest engagement columns and a shared backdrop cache table so AI-generated
-- text-free invitation backdrops can be reused across events at $0 marginal cost.

ALTER TABLE guests ADD COLUMN IF NOT EXISTS rsvp_status VARCHAR(20);
ALTER TABLE guests ADD COLUMN IF NOT EXISTS dietary_restrictions VARCHAR(255);
ALTER TABLE guests ADD COLUMN IF NOT EXISTS guest_note VARCHAR(280);
ALTER TABLE guests ADD COLUMN IF NOT EXISTS song_request VARCHAR(180);
ALTER TABLE guests ADD COLUMN IF NOT EXISTS bringing_item VARCHAR(180);
ALTER TABLE guests ADD COLUMN IF NOT EXISTS rsvp_updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Backfill rsvp_status from existing boolean rsvp column where missing
UPDATE guests
SET rsvp_status = CASE
    WHEN rsvp = true THEN 'going'
    WHEN rsvp = false THEN 'declined'
    ELSE NULL
END
WHERE rsvp_status IS NULL AND rsvp IS NOT NULL;

CREATE TABLE IF NOT EXISTS shared_invite_backdrops (
    id UUID PRIMARY KEY,
    theme_key VARCHAR(120) NOT NULL,
    label VARCHAR(120) NOT NULL,
    event_category VARCHAR(60) DEFAULT 'general',
    image_data TEXT NOT NULL,
    palette JSONB DEFAULT '{}'::jsonb,
    usage_count INTEGER DEFAULT 1,
    created_by UUID,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_shared_invite_backdrops_theme_key
    ON shared_invite_backdrops (theme_key);
CREATE INDEX IF NOT EXISTS idx_shared_invite_backdrops_usage
    ON shared_invite_backdrops (usage_count DESC, created_at DESC);
