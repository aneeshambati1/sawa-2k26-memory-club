-- Optional names and Instagram handles for unregistered people in a group photo.
-- Registered participants remain separate in group_photo_members and retain approval control.
ALTER TABLE public.media ADD COLUMN IF NOT EXISTS photo_credits jsonb NOT NULL DEFAULT '[]'::jsonb;
