import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const campuses = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];
const cohorts: Record<string, Record<string, string[]>> = {
  Junior: {
    MPC: ["NRG", "Mains", "Advanced"],
    BiPC: ["NRG", "Mains", "Advanced"],
  },
  Senior: {
    MPC: ["NRG", "Mains", "Advanced"],
    BiPC: ["NRG", "Mains", "Advanced"],
  },
  "Long Term": {
    MPC: ["MPC Long Term"],
    BiPC: ["Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"],
  },
};
const staffRoles = [
  "Teaching Faculty",
  "Management",
  "Administration",
  "Support Staff",
  "Other",
];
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

function randomManageToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const base64 = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return "sawa_mt_" + base64;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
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

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 16000) {
    return response({ error: "Request is too large." }, 413);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Server configuration is incomplete." }, 500);
  }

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
    return response({ error: "Please take a moment to review the form, then try again." }, 400);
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

  const instagramRaw = body.instagram == null || body.instagram === ""
    ? null
    : cleanText(body.instagram, 30);
  if (body.instagram != null && body.instagram !== "" && instagramRaw === null) {
    return response({ error: "Please check your Instagram username." }, 400);
  }
  const instagram = instagramRaw?.replace(/^@/, "") || null;
  if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
    return response({ error: "Please enter a valid Instagram username." }, 400);
  }

  const consentGallery = body.consent_gallery === true;
  const consentDirectory = body.consent_directory === true;
  const consentCommonGallery = body.consent_common_gallery === true;
  const consentGroup = body.consent_group === true;
  const consentSocial = body.consent_social === true;

  if (consentSocial && !instagram) {
    return response({
      error: "Add your Instagram username or turn off social-media attribution.",
    }, 400);
  }

  let level: string | null = null;
  let stream: string | null = null;
  let cohort: string | null = null;
  let role: string | null = null;
  let department: string | null = null;
  let under18 = false;
  let minorPermissionConfirmed = false;

  if (participantType === "Student") {
    level = cleanText(body.level, 30);
    stream = cleanText(body.stream, 10);
    cohort = cleanText(body.cohort, 50);
    const allowedCohorts = level && stream ? cohorts[level]?.[stream] || [] : [];
    if (!level || !stream || !cohort || !allowedCohorts.includes(cohort)) {
      return response({ error: "Please choose a valid student category, stream and batch." }, 400);
    }

    under18 = body.under_18 === true;
    minorPermissionConfirmed = body.minor_permission_confirmed === true;
    if (under18 && !minorPermissionConfirmed) {
      return response({
        error: "Please confirm that any permission required for your participation has been obtained.",
      }, 400);
    }
  } else {
    role = cleanText(body.role, 50);
    department = body.department == null || body.department === ""
      ? null
      : cleanText(body.department, 80);
    if (!role || !staffRoles.includes(role)) {
      return response({ error: "Please choose a valid staff role." }, 400);
    }
    if (body.department != null && body.department !== "" && department === null) {
      return response({ error: "Please check the department field." }, 400);
    }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ipHash = await sha256Hex(clientIp(request));
  const { data: allowed, error: rateError } = await supabase.rpc(
    "allow_registration_attempt",
    { p_rate_key: ipHash },
  );
  if (rateError) {
    console.error("Registration rate-limit failed:", rateError.message);
    return response({ error: "Registration is temporarily unavailable." }, 503);
  }
  if (allowed !== true) {
    return response({ error: "Too many registration attempts. Please try again later." }, 429);
  }

  const now = new Date().toISOString();
  const identity = participantType === "Student"
    ? identityCards[randomIndex(identityCards.length)]
    : null;
  const manageToken = randomManageToken();
  const manageTokenHash = await sha256Hex(manageToken);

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
    consent_directory: consentDirectory,
    consent_common_gallery: consentCommonGallery,
    consent_group: consentGroup,
    consent_social: consentSocial,
    consent_gallery_at: consentGallery ? now : null,
    consent_directory_at: consentDirectory ? now : null,
    consent_common_gallery_at: consentCommonGallery ? now : null,
    consent_group_at: consentGroup ? now : null,
    consent_social_at: consentSocial ? now : null,
    identity_title: identity?.[0] || null,
    identity_message: identity?.[1] || null,
    manage_token_hash: manageTokenHash,
    under_18: under18,
    minor_permission_confirmed: minorPermissionConfirmed,
  };

  const events: Array<{ consent_type: string; granted: boolean }> = [];
  if (consentGallery) events.push({ consent_type: "gallery", granted: true });
  if (consentDirectory) events.push({ consent_type: "directory", granted: true });
  if (consentCommonGallery) events.push({ consent_type: "common_gallery", granted: true });
  if (consentGroup) events.push({ consent_type: "group", granted: true });
  if (consentSocial) events.push({ consent_type: "social", granted: true });
  if (minorPermissionConfirmed) {
    events.push({ consent_type: "minor_permission", granted: true });
  }

  const { data: savedRows, error: saveError } = await supabase.rpc(
    "register_participant_atomic",
    {
      p_participant: participant,
      p_consent_events: events,
    },
  );

  if (saveError) {
    console.error("Atomic participant registration failed:", saveError.message);
    return response({ error: "We couldn't save your registration. Please try again." }, 500);
  }

  const saved = Array.isArray(savedRows) ? savedRows[0] : savedRows;
  if (!saved?.participant_id || !saved?.participant_code) {
    console.error("Registration RPC returned no saved participant.");
    return response({ error: "We couldn't confirm your saved registration. Please try again." }, 500);
  }

  return response({
    success: true,
    participant_code: saved.participant_code,
    manage_token: manageToken,
    identity: identity ? { title: identity[0], message: identity[1] } : null,
    message: "Your registration was saved.",
  }, 201);
});
