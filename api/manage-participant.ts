import { createClient } from "./_lib/supabase-compat.js";
import { createVercelRequest, sendVercelResponse, sendVercelError } from "./_lib/vercel-request.js";
import { findParticipantByTokenHash } from "./_lib/participant-auth.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = process.env.NEON_STORAGE_BUCKET || "memory-media";
const CODE_PATTERN = /^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_PATTERN = /^(?:unvi|sawa)_mt_[A-Za-z0-9_-]{32}$/;

const consentColumns: Record<string, string> = {
  gallery: "consent_gallery",
  common_gallery: "consent_common_gallery",
  group: "consent_group",
  social: "consent_social",
  directory: "consent_directory",
};

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) return null;
  return cleaned;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const PASSWORD_KDF_ITERATIONS = 310_000;

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return buffer;
}

async function hashMemoryPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt, iterations: PASSWORD_KDF_ITERATIONS, hash: "SHA-256",
  }, key, 256);
  return ["pbkdf2-sha256", PASSWORD_KDF_ITERATIONS, encodeBase64Url(salt), encodeBase64Url(new Uint8Array(bits))].join("$");
}

async function verifyMemoryPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, rawIterations, rawSalt, rawExpected] = stored.split("$");
  const iterations = Number(rawIterations);
  if (algorithm !== "pbkdf2-sha256" || !Number.isSafeInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) return false;
  try {
    const salt = decodeBase64Url(rawSalt);
    const expected = decodeBase64Url(rawExpected);
    if (salt.byteLength !== 16 || expected.byteLength !== 32) return false;
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
    );
    const bits = new Uint8Array(await crypto.subtle.deriveBits({
      name: "PBKDF2", salt, iterations, hash: "SHA-256",
    }, key, 256));
    const expectedBytes = new Uint8Array(expected);
    let difference = bits.length ^ expectedBytes.length;
    for (let i = 0; i < bits.length; i++) difference |= bits[i] ^ expectedBytes[i];
    return difference === 0;
  } catch {
    return false;
  }
}

function randomManageToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `unvi_mt_${encodeBase64Url(bytes)}`;
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const connecting = request.headers.get("cf-connecting-ip");
  return forwarded?.split(",")[0]?.trim() || connecting || "unknown";
}

// deno-lint-ignore no-explicit-any
async function findParticipant(supabase: any, code: unknown, token: unknown) {
  if (typeof code !== "string" || !CODE_PATTERN.test(code)) return null;
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
  const hash = await sha256Hex(token);
  return await findParticipantByTokenHash(supabase, code, hash);
}

// Bring older uploads into line with the participant's current explicit choices.
// Portraits only belong in the Common Gallery; participant gallery uploads can be
// shared in fest collections with either fest-gallery or Common Gallery consent.
async function autoApproveConsentedMedia(supabase: any, participant: any): Promise<void> {
  if (!participant || participant.status !== "active") return;
  const reviewedAt = new Date().toISOString();
  const tasks: Promise<any>[] = [];
  if (participant.consent_common_gallery === true) {
    tasks.push(
      supabase.from("media").update({
        moderation_status: "approved", reviewed_at: reviewedAt, rejection_reason: null,
      }).eq("participant_id", participant.id)
        .in("purpose", ["portrait", "staff_portrait"])
        .eq("moderation_status", "pending").is("removed_at", null)
        .then(({ error }: any) => {
          if (error) console.error("Portrait auto-approval failed:", error.message);
        })
    );
  }
  if (participant.consent_gallery === true || participant.consent_common_gallery === true) {
    tasks.push(
      supabase.from("media").update({
        moderation_status: "approved", reviewed_at: reviewedAt, rejection_reason: null,
      }).eq("participant_id", participant.id)
        .in("purpose", ["gallery_photo", "gallery_video"])
        .eq("moderation_status", "pending").is("removed_at", null)
        .then(({ error }: any) => {
          if (error) console.error("Gallery auto-approval failed:", error.message);
        })
    );
  }
  await Promise.all(tasks);
}

// deno-lint-ignore no-explicit-any
function publicProfile(me: any) {
  return {
    participant_code: me.participant_code,
    participant_type: me.participant_type,
    name: me.full_name,
    campus: me.campus,
    level: me.level,
    stream: me.stream,
    batch: me.cohort,
    role: me.role,
    department: me.department,
    instagram: me.instagram,
    has_password: typeof me.manage_password_hash === "string" && me.manage_password_hash.length > 0,
    identity: { title: me.identity_title, message: me.identity_message },
    consents: {
      gallery: me.consent_gallery === true,
      common_gallery: me.consent_common_gallery === true,
      group: me.consent_group === true,
      social: me.consent_social === true,
      directory: me.consent_directory === true,
    },
    under_18: me.under_18 === true,
    status: me.status,
    created_at: me.created_at,
  };
}

// deno-lint-ignore no-explicit-any
function categoryLabel(me: any) {
  if (me.participant_type === "Staff") {
    return [me.role, me.department].filter(Boolean).join(" · ");
  }
  return [me.level, me.stream, me.cohort].filter(Boolean).join(" · ");
}

export async function handle(request: Request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabase = createClient();

  const rateKey = `manage:${await sha256Hex(clientIp(request))}`;
  const { data: allowed, error: rateError } = await supabase.rpc("allow_action_attempt", {
    p_rate_key: rateKey,
    p_max: 120,
  });
  if (rateError) {
    console.error("Rate-limit check failed:", rateError.message);
    return response({ error: "This service is temporarily unavailable." }, 503);
  }
  if (allowed !== true) {
    return response({ error: "Too many requests. Please try again later." }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

  const action = String(body.action || "");

  if (action === "authenticate") {
    const code = typeof body.participant_code === "string" ? body.participant_code.trim().toUpperCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!CODE_PATTERN.test(code) || !/^\d{4}$/.test(password)) {
      return response({ error: "Enter a valid participant ID and 4-digit PIN." }, 400);
    }

    const passwordRateKey = `password:${await sha256Hex(`${clientIp(request)}:${code}`)}`;
    const { data: passwordAllowed, error: passwordRateError } = await supabase.rpc("allow_action_attempt", {
      p_rate_key: passwordRateKey,
      p_max: 10,
    });
    if (passwordRateError) {
      console.error("Password sign-in rate limit failed:", passwordRateError.message);
      return response({ error: "Sign-in is temporarily unavailable." }, 503);
    }
    if (passwordAllowed !== true) {
      return response({ error: "Too many PIN attempts from this network. Please try again later." }, 429);
    }

    // A four-digit PIN has a small search space, so also limit attempts per
    // participant across all source IPs (10 guesses per hour per account).
    const accountRateKey = `password-account:${await sha256Hex(code)}`;
    const { data: accountAllowed, error: accountRateError } = await supabase.rpc("allow_action_attempt", {
      p_rate_key: accountRateKey,
      p_max: 10,
    });
    if (accountRateError) {
      console.error("Account PIN rate limit failed:", accountRateError.message);
      return response({ error: "Sign-in is temporarily unavailable." }, 503);
    }
    if (accountAllowed !== true) {
      return response({ error: "Too many PIN attempts for this account. Please try again later." }, 429);
    }

    const { data: account, error: accountError } = await supabase
      .from("participants")
      .select("id, status, manage_password_hash")
      .eq("participant_code", code)
      .maybeSingle();
    if (accountError || !account) {
      return response({ error: "That participant ID and PIN were not recognised. Older registrations can use their recovery key." }, 401);
    }
    if (account.status === "deleted") return response({ error: "This registration has been deleted." }, 410);
    if (typeof account.manage_password_hash !== "string" ||
        !(await verifyMemoryPassword(password, account.manage_password_hash))) {
      return response({ error: "That participant ID and PIN were not recognised. Older registrations can use their recovery key." }, 401);
    }

    const manageToken = randomManageToken();
    const { error: sessionError } = await supabase
      .from("participants")
      .update({ manage_session_token_hash: await sha256Hex(manageToken) })
      .eq("id", account.id);
    if (sessionError) {
      console.error("Password sign-in session creation failed:", sessionError.message);
      return response({ error: "We couldn't open your memory. Please try again." }, 500);
    }
    return response({ success: true, manage_token: manageToken });
  }

  const me = await findParticipant(supabase, body.participant_code, body.manage_token);
  if (!me) return response({ error: "We couldn't verify your participant ID and recovery key." }, 401);
  if (me.status === "deleted") return response({ error: "This registration has been deleted." }, 410);

  const nowIso = new Date().toISOString();

  /* ---------- SET / CHANGE PRIVATE PASSWORD ---------- */
  if (action === "set_password") {
    const password = typeof body.new_password === "string" ? body.new_password : "";
    if (!/^\d{4}$/.test(password)) {
      return response({ error: "Choose exactly 4 digits for your PIN." }, 400);
    }
    if (me.status === "deletion_requested") {
      return response({ error: "Cancel your deletion request before changing your PIN." }, 409);
    }
    const { error: passwordError } = await supabase
      .from("participants")
      .update({ manage_password_hash: await hashMemoryPassword(password) })
      .eq("id", me.id);
    if (passwordError) {
      console.error("PIN update failed:", passwordError.message);
      return response({ error: "Couldn't save your PIN. Please try again." }, 500);
    }
    return response({ success: true, message: "Your 4-digit PIN was saved." });
  }

  /* ---------- LOOKUP / MY MEMORIES ---------- */
  if (action === "lookup" || action === "my_memories") {
    await autoApproveConsentedMedia(supabase, me);

    // These six reads are independent. Fetch them concurrently so opening
    // My Memories costs one database round-trip window instead of six.
    const [portraitResult, deletionResult, usageResult, settingsResult, approvedResult, pendingResult] = await Promise.all([
      supabase.from("media")
        .select("id, storage_path, bucket, media_type, moderation_status, rejection_reason, created_at")
        .eq("participant_id", me.id)
        .in("purpose", ["portrait", "staff_portrait"])
        .is("removed_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("deletion_requests")
        .select("id, status, requested_at")
        .eq("participant_id", me.id)
        .order("requested_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("storage_usage")
        .select("bytes_used, file_count")
        .eq("participant_id", me.id)
        .maybeSingle(),
      supabase.from("upload_settings")
        .select("participant_quota_bytes, max_files_per_batch, max_photo_bytes, max_video_bytes")
        .eq("id", 1)
        .maybeSingle(),
      supabase.from("media")
        .select("id", { count: "exact", head: true })
        .eq("participant_id", me.id)
        .in("purpose", ["gallery_photo", "gallery_video"])
        .eq("moderation_status", "approved")
        .is("removed_at", null),
      supabase.from("media")
        .select("id", { count: "exact", head: true })
        .eq("participant_id", me.id)
        .in("purpose", ["gallery_photo", "gallery_video"])
        .eq("moderation_status", "pending")
        .is("removed_at", null),
    ]);
    const portrait = portraitResult.data;
    const deletionRequest = deletionResult.data;
    const usage = usageResult.data;
    const settings = settingsResult.data;
    const approvedUploads = approvedResult.count;
    const pendingUploads = pendingResult.count;

    let portraitInfo = null;
    if (portrait) {
      const { data: signed } = await supabase.storage
        .from(portrait.bucket || BUCKET)
        .createSignedUrl(portrait.storage_path, 900);
      portraitInfo = {
        media_id: portrait.id,
        media_type: portrait.media_type || "photo",
        moderation_status: portrait.moderation_status,
        rejection_reason: portrait.rejection_reason,
        photo_url: signed?.signedURL || null,
        uploaded_at: portrait.created_at,
      };
    }

    return response({
      success: true,
      profile: publicProfile(me),
      portrait: portraitInfo,
      deletion_request: deletionRequest || null,
      storage: {
        bytes_used: Number(usage?.bytes_used || 0),
        file_count: Number(usage?.file_count || 0),
        quota_bytes: Number(settings?.participant_quota_bytes || 1073741824),
        max_files_per_batch: Number(settings?.max_files_per_batch || 5),
        max_photo_bytes: Number(settings?.max_photo_bytes || 52428800),
        max_video_bytes: Number(settings?.max_video_bytes || 209715200),
      },
      gallery_counts: {
        approved: approvedUploads || 0,
        pending: pendingUploads || 0,
      },
    });
  }

  /* ---------- CERTIFICATE DATA (verified, server-issued) ---------- */
  if (action === "certificate") {
    if (me.status !== "active") {
      return response({
        error: "Certificates are available once your registration is active.",
      }, 409);
    }
    return response({
      success: true,
      certificate: {
        name: me.full_name,
        registration_id: me.participant_code,
        campus: me.campus,
        participant_type: me.participant_type,
        category: categoryLabel(me),
        identity_title: me.identity_title,
        registered_on: me.created_at,
        years: "2025 — 2027",
        event: "UNVI 2K26 — The Memory Club",
      },
    });
  }

  /* ---------- UPDATE CONSENTS ---------- */
  if (action === "update_consents") {
    if (me.status === "deletion_requested") {
      return response({ error: "A deletion request is in progress. Cancel it first." }, 409);
    }

    const consents = body.consents;
    if (typeof consents !== "object" || consents === null) {
      return response({ error: "Please provide consent choices." }, 400);
    }

    // deno-lint-ignore no-explicit-any
    const updates: Record<string, any> = {};
    const events: Array<Record<string, unknown>> = [];

    for (const [key, column] of Object.entries(consentColumns)) {
      // deno-lint-ignore no-explicit-any
      const value = (consents as any)[key];
      if (typeof value !== "boolean") continue;
      if (value === (me[column] === true)) continue;

      if (key === "social" && value === true && !me.instagram) {
        return response({
          error: "Add your Instagram username first, then enable social attribution.",
        }, 400);
      }

      updates[column] = value;
      updates[`${column}_at`] = value ? nowIso : null;
      events.push({ participant_id: me.id, consent_type: key, granted: value });
    }

    if (Object.keys(updates).length === 0) {
      return response({ success: true, consents: publicProfile(me).consents, changed: 0 });
    }

    const { error: updateError } = await supabase
      .from("participants")
      .update(updates)
      .eq("id", me.id);
    if (updateError) {
      console.error("Consent update failed:", updateError.message);
      return response({ error: "Couldn't update your choices. Please try again." }, 500);
    }

    const { error: eventError } = await supabase.from("consent_events").insert(events);
    if (eventError) console.error("Consent event logging failed:", eventError.message);

    const { data: fresh } = await supabase
      .from("participants")
      .select("*")
      .eq("id", me.id)
      .single();
    await autoApproveConsentedMedia(supabase, fresh);

    return response({
      success: true,
      consents: publicProfile(fresh).consents,
      changed: events.length,
    });
  }

  /* ---------- UPDATE PROFILE DETAILS ---------- */
  if (action === "update_profile") {
    if (me.status === "deletion_requested") {
      return response({ error: "A deletion request is in progress. Cancel it first." }, 409);
    }

    // deno-lint-ignore no-explicit-any
    const updates: Record<string, any> = {};
    const events: Array<Record<string, unknown>> = [];

    if ("instagram" in body) {
      const raw = body.instagram == null || body.instagram === ""
        ? null
        : cleanText(body.instagram, 30);
      if (body.instagram != null && body.instagram !== "" && raw === null) {
        return response({ error: "Please check your Instagram username." }, 400);
      }
      const instagram = raw?.replace(/^@/, "") || null;
      if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
        return response({ error: "Please enter a valid Instagram username." }, 400);
      }
      updates.instagram = instagram;

      // Removing Instagram must withdraw social attribution.
      if (!instagram && me.consent_social) {
        updates.consent_social = false;
        updates.consent_social_at = null;
        events.push({ participant_id: me.id, consent_type: "social", granted: false });
      }
    }

    if (Object.keys(updates).length === 0) {
      return response({ success: true, changed: 0 });
    }

    const { error: updateError } = await supabase
      .from("participants")
      .update(updates)
      .eq("id", me.id);
    if (updateError) {
      console.error("Profile update failed:", updateError.message);
      return response({ error: "Couldn't update your details. Please try again." }, 500);
    }

    if (events.length > 0) {
      const { error: eventError } = await supabase.from("consent_events").insert(events);
      if (eventError) console.error("Consent event logging failed:", eventError.message);
    }

    return response({ success: true, changed: Object.keys(updates).length });
  }

  /* ---------- REQUEST DELETION ---------- */
  if (action === "request_deletion") {
    if (me.status === "deletion_requested") {
      return response({
        success: true,
        message: "Your deletion request is already being processed.",
      });
    }

    const reason = body.reason == null ? null : cleanText(body.reason, 500);

    // deno-lint-ignore no-explicit-any
    const updates: Record<string, any> = {
      status: "deletion_requested",
      deletion_requested_at: nowIso,
    };
    const events: Array<Record<string, unknown>> = [];

    for (const [key, column] of Object.entries(consentColumns)) {
      if (me[column] === true) {
        updates[column] = false;
        updates[`${column}_at`] = null;
        events.push({ participant_id: me.id, consent_type: key, granted: false });
      }
    }

    const { error: updateError } = await supabase
      .from("participants")
      .update(updates)
      .eq("id", me.id);
    if (updateError) {
      console.error("Deletion status update failed:", updateError.message);
      return response({ error: "Couldn't start your deletion request. Please try again." }, 500);
    }

    if (events.length > 0) {
      const { error: eventError } = await supabase.from("consent_events").insert(events);
      if (eventError) console.error("Consent event logging failed:", eventError.message);
    }

    const { error: requestError } = await supabase.from("deletion_requests").insert({
      participant_id: me.id,
      reason,
    });
    if (requestError) {
      console.error("Deletion request insert failed:", requestError.message);
      return response({ error: "Couldn't record your request. Please try again." }, 500);
    }

    return response({
      success: true,
      message: "Your deletion request was received. You have been removed from public galleries immediately.",
    });
  }

  /* ---------- CANCEL DELETION ---------- */
  if (action === "cancel_deletion") {
    if (me.status !== "deletion_requested") {
      return response({ error: "There is no active deletion request." }, 400);
    }

    const { data: pending } = await supabase
      .from("deletion_requests")
      .select("id")
      .eq("participant_id", me.id)
      .eq("status", "pending")
      .maybeSingle();

    if (!pending) {
      return response({
        error: "Your request is already being processed and can no longer be cancelled here.",
      }, 409);
    }

    const { error: cancelError } = await supabase
      .from("deletion_requests")
      .update({ status: "cancelled", processed_at: nowIso })
      .eq("id", pending.id);
    if (cancelError) {
      console.error("Deletion cancel failed:", cancelError.message);
      return response({ error: "Couldn't cancel your request. Please try again." }, 500);
    }

    const { error: statusError } = await supabase
      .from("participants")
      .update({ status: "active", deletion_requested_at: null })
      .eq("id", me.id);
    if (statusError) {
      console.error("Status restore failed:", statusError.message);
      return response({ error: "Couldn't restore your registration. Please contact the team." }, 500);
    }

    return response({
      success: true,
      message: "Your deletion request was cancelled. Public visibility stays off until you re-enable it.",
    });
  }

  return response({ error: "Unknown action." }, 400);
}

export const config = { api: { bodyParser: false } };

export default async function apiHandler(req: any, res: any) {
  try {
    const request = await createVercelRequest(req);
    const responseValue = await handle(request);
    await sendVercelResponse(res, responseValue);
  } catch (error) {
    sendVercelError(res, "manage-participant", error, "The server is temporarily unavailable. Please try again.");
  }
}
