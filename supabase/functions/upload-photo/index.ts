import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "memory-media";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const photoTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const connecting = request.headers.get("cf-connecting-ip");
  return forwarded?.split(",")[0]?.trim() || connecting || "unknown";
}

// deno-lint-ignore no-explicit-any
async function findParticipant(supabase: any, code: unknown, token: unknown) {
  if (typeof code !== "string" || !/^SAWA-[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    return null;
  }
  if (typeof token !== "string" || !/^sawa_mt_[A-Za-z0-9_-]{32}$/.test(token)) {
    return null;
  }
  const hash = await sha256Hex(token);
  const { data } = await supabase
    .from("participants")
    .select("*")
    .eq("participant_code", code)
    .eq("manage_token_hash", hash)
    .maybeSingle();
  return data || null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Server configuration is incomplete." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const rateKey = `upload:${await sha256Hex(clientIp(request))}`;
  const { data: allowed, error: rateError } = await supabase.rpc(
    "allow_action_attempt",
    { p_rate_key: rateKey, p_max: 200 },
  );
  if (rateError) {
    console.error("Rate-limit check failed:", rateError.message);
    return response({ error: "Uploads are temporarily unavailable." }, 503);
  }
  if (allowed !== true) {
    return response({ error: "Too many uploads. Please try again later." }, 429);
  }

  const contentType = request.headers.get("content-type") || "";

  // ---------- REMOVE (JSON) ----------
  if (!contentType.includes("multipart/form-data")) {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return response({ error: "Invalid JSON request." }, 400);
    }

    if (body.action !== "remove") {
      return response({ error: "Unknown action." }, 400);
    }

    const me = await findParticipant(supabase, body.participant_code, body.manage_token);
    if (!me) {
      return response({ error: "We couldn't verify your participant code and token." }, 401);
    }
    if (me.status === "deleted") {
      return response({ error: "This registration has been deleted." }, 410);
    }

    const { data: existing, error: listError } = await supabase
      .from("media")
      .select("id, storage_path")
      .eq("participant_id", me.id)
      .in("purpose", ["portrait", "staff_portrait"]);

    if (listError) {
      console.error("Portrait lookup failed:", listError.message);
      return response({ error: "Couldn't look up your photo." }, 500);
    }

    const paths = (existing || []).map((row: { storage_path: string }) => row.storage_path);
    if (paths.length > 0) {
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths);
      if (removeError) {
        console.error("Storage removal failed:", removeError.message);
        return response({ error: "Couldn't remove your photo. Please try again." }, 500);
      }
      const { error: deleteError } = await supabase
        .from("media")
        .delete()
        .eq("participant_id", me.id)
        .in("purpose", ["portrait", "staff_portrait"]);
      if (deleteError) {
        console.error("Portrait delete failed:", deleteError.message);
        return response({ error: "Couldn't remove your photo record." }, 500);
      }
    }

    return response({ success: true, removed: paths.length });
  }

  // ---------- UPLOAD (multipart) ----------
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return response({ error: "Invalid upload form." }, 400);
  }

  const me = await findParticipant(
    supabase,
    form.get("participant_code"),
    form.get("manage_token"),
  );
  if (!me) {
    return response({ error: "We couldn't verify your participant code and token." }, 401);
  }
  if (me.status === "deleted") {
    return response({ error: "This registration has been deleted." }, 410);
  }
  if (me.status === "deletion_requested") {
    return response(
      { error: "A deletion request is in progress for this registration." },
      409,
    );
  }

  const photo = form.get("photo");
  if (!(photo instanceof File)) {
    return response({ error: "Please attach a photo file." }, 400);
  }
  if (!photoTypes[photo.type]) {
    return response({ error: "Please choose a JPG, PNG, or WebP image." }, 400);
  }
  if (photo.size === 0 || photo.size > MAX_PHOTO_BYTES) {
    return response({ error: "Please choose an image smaller than 5 MB." }, 400);
  }

  // One current portrait per person: a new upload replaces the old one.
  const { data: existing } = await supabase
    .from("media")
    .select("id, storage_path")
    .eq("participant_id", me.id)
    .in("purpose", ["portrait", "staff_portrait"]);

  const oldPaths = (existing || []).map((row: { storage_path: string }) => row.storage_path);
  if (oldPaths.length > 0) {
    await supabase.storage.from(BUCKET).remove(oldPaths);
    await supabase
      .from("media")
      .delete()
      .eq("participant_id", me.id)
      .in("purpose", ["portrait", "staff_portrait"]);
  }

  const mediaId = crypto.randomUUID();
  const extension = photoTypes[photo.type];
  const storagePath = `portraits/${me.id}/${mediaId}.${extension}`;
  const bytes = new Uint8Array(await photo.arrayBuffer());

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, bytes, { contentType: photo.type, upsert: false });

  if (uploadError) {
    console.error("Storage upload failed:", uploadError.message);
    return response({ error: "Couldn't store your photo. Please try again." }, 500);
  }

  const purpose = me.participant_type === "Student" ? "portrait" : "staff_portrait";

  const { error: insertError } = await supabase.from("media").insert({
    participant_id: me.id,
    storage_path: storagePath,
    bucket: BUCKET,
    media_type: "photo",
    purpose,
    moderation_status: "pending",
  });

  if (insertError) {
    console.error("Media insert failed:", insertError.message);
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return response({ error: "Couldn't save your photo. Please try again." }, 500);
  }

  return response({
    success: true,
    media_id: mediaId,
    moderation_status: "pending",
    message: "Photo received. It will appear publicly only after review.",
  }, 201);
});
