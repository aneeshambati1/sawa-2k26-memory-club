import { createClient } from "./_lib/supabase-compat.js";
import { createVercelRequest, sendVercelResponse, sendVercelError } from "./_lib/vercel-request.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const campuses = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];

const cohorts: Record<string, Record<string, string[]>> = {
  Junior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  Senior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  "Long Term": {
    MPC: ["MPC Long Term"],
    BiPC: ["Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"],
  },
};

const staffRoles = ["Teaching Faculty", "Management", "Administration", "Support Staff", "Other"];

const identityCards: Array<[string, string]> = [
  ["THE MAIN CHARACTER", "Your story was never meant to be ordinary."],
  ["THE CHAOS CREATOR", "Somehow, you made every normal day unforgettable."],
  ["THE MEMORY MAKER", "You turned random moments into core memories."],
  ["THE PLOT TWIST", "Nobody saw you coming. That's the point."],
  ["THE DAY ONE", "The people around you are lucky to have you."],
  ["THE LEGEND", "No explanation needed. Your presence says enough."],
  ["THE QUIET STORM", "Soft voice. Unforgettable impact."],
  ["THE SUNSHINE", "Rooms get brighter when you walk in."],
  ["THE BACKBENCH POET", "Half the memories start with your one-liners."],
  ["THE SCENE STEALER", "You never asked for the spotlight. It found you."],
  ["THE KEEPER", "You're the reason these moments get remembered."],
  ["THE ORIGINAL", "There was never a template for you."],
];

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

function randomIndex(length: number): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] % length;
}

// 192-bit secret, returned exactly once. This is the credential — the
// registration number is a public identifier and is never used as a password.
function randomManageToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const base64 = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `unvi_mt_${base64}`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

const PASSWORD_KDF_ITERATIONS = 310_000;

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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

export async function handle(request: Request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 16_000) return response({ error: "Request is too large." }, 413);

  const supabase = createClient();

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

  if (body.website != null && String(body.website).trim() !== "") {
    return response({ error: "Invalid submission." }, 400);
  }

  const formSeconds = Number(body.form_seconds);
  if (!Number.isFinite(formSeconds) || formSeconds < 3 || formSeconds > 86400) {
    return response({ error: "Please take a moment to fill the form, then try again." }, 400);
  }

  const name = cleanText(body.name, 80);
  const participantType = body.participant_type;
  const campus = body.campus;

  if (!name || !["Student", "Staff"].includes(String(participantType))) {
    return response({ error: "Please provide a valid name and participant type." }, 400);
  }
  if (typeof campus !== "string" || !campuses.includes(campus)) {
    return response({ error: "Please choose a valid campus." }, 400);
  }

  const instagramRaw = body.instagram == null ? null : cleanText(body.instagram, 30);
  if (body.instagram != null && instagramRaw === null) {
    return response({ error: "Please check your Instagram username." }, 400);
  }
  const instagram = instagramRaw?.replace(/^@/, "") || null;
  if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
    return response({ error: "Please enter a valid Instagram username." }, 400);
  }

  // Required participation agreement is separate from optional sharing permissions.
  const consentParticipation = body.consent_participation === true;
  if (!consentParticipation) {
    return response({ error: "Please accept the participation agreement before registering." }, 400);
  }

  const memoryPassword = typeof body.memory_password === "string" ? body.memory_password : "";
  if ([...memoryPassword].length < 10 || [...memoryPassword].length > 128) {
    return response({ error: "Choose a password between 10 and 128 characters." }, 400);
  }

  const consentGallery = body.consent_gallery === true;
  const consentCommonGallery = body.consent_common_gallery === true;
  const consentGroup = body.consent_group === true;
  const consentSocial = body.consent_social === true;
  const consentDirectory = body.consent_directory === true;

  if (consentSocial && !instagram) {
    return response({
      error: "Social attribution needs your Instagram username. Add it, or turn that option off.",
    }, 400);
  }

  let level: string | null = null;
  let stream: string | null = null;
  let cohort: string | null = null;
  let role: string | null = null;
  let department: string | null = null;

  if (participantType === "Student") {
    level = cleanText(body.level, 30);
    stream = cleanText(body.stream, 10);
    cohort = cleanText(body.cohort, 50);
    const allowed = level && stream ? cohorts[level]?.[stream] || [] : [];
    if (!level || !stream || !cohort || !allowed.includes(cohort)) {
      return response({ error: "Please choose a valid student category, stream and batch." }, 400);
    }
  } else {
    role = cleanText(body.role, 50);
    department = body.department == null ? null : cleanText(body.department, 80);
    if (!role || !staffRoles.includes(role)) {
      return response({ error: "Please choose a valid staff role." }, 400);
    }
    if (body.department != null && department === null) {
      return response({ error: "Please check the department field." }, 400);
    }
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const connectingIP = request.headers.get("cf-connecting-ip");
  const ip = forwardedFor?.split(",")[0]?.trim() || connectingIP || "unknown";
  const rateKey = await sha256Hex(ip);

  const { data: allowed, error: rateError } = await supabase.rpc(
    "allow_registration_attempt",
    { p_rate_key: rateKey },
  );
  if (rateError) {
    console.error("Rate-limit check failed:", rateError.message);
    return response({ error: "Registration is temporarily unavailable." }, 503);
  }
  if (allowed !== true) {
    return response({ error: "Too many registration attempts. Please try again later." }, 429);
  }

  const managePasswordHash = await hashMemoryPassword(memoryPassword);
  const nowIso = new Date().toISOString();
  const identity = identityCards[randomIndex(identityCards.length)];

  const participant = {
    participant_type: participantType,
    full_name: name,
    campus,
    level,
    stream,
    cohort,
    role,
    department,
    instagram,
    consent_gallery: consentGallery,
    consent_common_gallery: consentCommonGallery,
    consent_group: consentGroup,
    consent_social: consentSocial,
    consent_directory: consentDirectory,
    consent_participation: consentParticipation,
    consent_participation_at: nowIso,
    consent_gallery_at: consentGallery ? nowIso : null,
    consent_common_gallery_at: consentCommonGallery ? nowIso : null,
    consent_group_at: consentGroup ? nowIso : null,
    consent_social_at: consentSocial ? nowIso : null,
    consent_directory_at: consentDirectory ? nowIso : null,
    identity_title: identity[0],
    identity_message: identity[1],
  };

  for (let attempt = 0; attempt < 5; attempt++) {
    // Sequential, human-readable registration number issued by the database.
    const { data: codeData, error: codeError } = await supabase.rpc("next_registration_code");
    if (codeError || typeof codeData !== "string") {
      console.error("Registration number generation failed:", codeError?.message);
      return response({ error: "We couldn't issue your registration number. Please try again." }, 503);
    }

    const manageToken = randomManageToken();
    const manageTokenHash = await sha256Hex(manageToken);

    const { data: inserted, error } = await supabase
      .from("participants")
      .insert({
        ...participant,
        participant_code: codeData,
        manage_token_hash: manageTokenHash,
        manage_password_hash: managePasswordHash,
      })
      .select("id")
      .single();

    if (!error && inserted) {
      const events: Array<Record<string, unknown>> = [];
      const push = (type: string) =>
        events.push({ participant_id: inserted.id, consent_type: type, granted: true });
      if (consentGallery) push("gallery");
      if (consentCommonGallery) push("common_gallery");
      if (consentGroup) push("group");
      if (consentSocial) push("social");
      if (consentDirectory) push("directory");

      if (events.length > 0) {
        const { error: eventError } = await supabase.from("consent_events").insert(events);
        if (eventError) console.error("Consent event logging failed:", eventError.message);
      }

      await supabase.from("storage_usage").upsert(
        { participant_id: inserted.id, bytes_used: 0, file_count: 0 },
        { onConflict: "participant_id" },
      );

      return response({
        success: true,
        participant_code: codeData,
        manage_token: manageToken,
        identity: { title: identity[0], message: identity[1] },
        message: "Your registration was received.",
      }, 201);
    }

    if (error && error.code !== "23505") {
      console.error("Registration insert failed:", error.message);
      return response({ error: "We couldn't save your registration. Please try again." }, 500);
    }
  }

  return response({ error: "We couldn't complete your registration. Please try again." }, 503);
}

export const config = { api: { bodyParser: false } };

export default async function apiHandler(req: any, res: any) {
  try {
    const request = await createVercelRequest(req);
    const responseValue = await handle(request);
    await sendVercelResponse(res, responseValue);
  } catch (error) {
    sendVercelError(res, "register-participant", error, "The server is temporarily unavailable. Please try again.");
  }
}
