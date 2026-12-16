-- Keep identity portraits behind the explicit Common Gallery consent.
-- Participant-submitted gallery media may use either gallery or Common Gallery consent.
-- This is a follow-up to migration 013 so branches that already applied 013
-- receive the corrected policy without needing to replay an old migration.

CREATE OR REPLACE FUNCTION public.media_gallery_ranked(
  p_purposes text[],
  p_campus text DEFAULT NULL,
  p_cohort text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 24
)
RETURNS TABLE (
  id uuid,
  storage_path text,
  bucket text,
  caption text,
  campus text,
  cohort text,
  created_at timestamptz,
  media_type text,
  mime_type text,
  participant_id uuid,
  photo_credits jsonb,
  like_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    m.id, m.storage_path, m.bucket, m.caption, m.campus, m.cohort,
    m.created_at, m.media_type, m.mime_type, m.participant_id, m.photo_credits,
    count(l.id)::integer AS like_count
  FROM public.media AS m
  LEFT JOIN public.media_likes AS l ON l.media_id = m.id
  WHERE m.moderation_status = 'approved'
    AND m.removed_at IS NULL
    AND m.purpose = ANY(p_purposes)
    AND (p_campus IS NULL OR m.campus = p_campus)
    AND (p_cohort IS NULL OR m.cohort = p_cohort)
    AND (
      m.participant_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.participants AS p
        WHERE p.id = m.participant_id
          AND p.status = 'active'
          AND (
            (m.purpose IN ('portrait', 'staff_portrait') AND p.consent_common_gallery IS TRUE)
            OR
            (m.purpose IN ('gallery_photo', 'gallery_video')
              AND (p.consent_common_gallery IS TRUE OR p.consent_gallery IS TRUE))
          )
      )
    )
  GROUP BY m.id
  ORDER BY count(l.id) DESC, m.created_at DESC, m.id DESC
  OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 24), 1), 61);
$function$;

GRANT EXECUTE ON FUNCTION public.media_gallery_ranked(text[], text, text, integer, integer) TO PUBLIC;
