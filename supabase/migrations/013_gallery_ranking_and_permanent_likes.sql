-- UNVI gallery ranking and permanent one-like-per-browser identity.
-- Sorting is performed over the full eligible collection before pagination.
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
  photo_credits jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT
    m.id,
    m.storage_path,
    m.bucket,
    m.caption,
    m.campus,
    m.cohort,
    m.created_at,
    m.media_type,
    m.mime_type,
    m.participant_id,
    m.photo_credits
  FROM public.media AS m
  LEFT JOIN public.participants AS p
    ON p.id = m.participant_id
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS like_count
    FROM public.media_likes AS ml
    WHERE ml.media_id = m.id
  ) AS like_totals ON TRUE
  WHERE m.moderation_status = 'approved'
    AND m.removed_at IS NULL
    AND m.purpose = ANY(COALESCE(p_purposes, ARRAY[]::text[]))
    AND (p_campus IS NULL OR m.campus = p_campus)
    AND (p_cohort IS NULL OR m.cohort = p_cohort)
    AND (
      m.participant_id IS NULL
      OR (
        p.status = 'active'
        AND (p.consent_common_gallery IS TRUE OR p.consent_gallery IS TRUE)
      )
    )
  ORDER BY
    COALESCE(like_totals.like_count, 0) DESC,
    m.created_at DESC,
    m.id DESC
  OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 24), 1), 61);
$function$;

COMMENT ON FUNCTION public.media_gallery_ranked(text[], text, text, integer, integer)
IS 'Returns approved and consented gallery media ordered by like count descending before pagination; newest uploads break ties.';

-- The existing unique constraint (media_id, visitor_key) enforces one stored like
-- per anonymous browser identity and media item. Likes are intentionally not deleted
-- by the public API; the API also preserves the identity across refreshes.
