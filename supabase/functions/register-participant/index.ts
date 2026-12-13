import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const campuses = [
  "Benz Circle",
  "HT Line",
  "Novotel",
  "Edupugallu",
];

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
    BiPC: [
      "Bio Long Term",
      "Bio First Year Mains",
      "Bio Second Year Mains",
    ],
  },
};

const staffRoles = [
  "Teaching Faculty",
  "Management",
  "Administration",
  "Support Staff",
  "Other",
];

// Server-authoritative memory identities. Chosen with crypto randomness
// and stored on the participant row, so the card is real, not a demo.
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

function randomParticipantCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const random = new Uint8Array(6);
  crypto.getRandomValues(random);
  const suffix = Array.from(random)
    .map((byte) => alphabet[byte % alphabet.length])
    .join("");
  return `SAWA-${suffix}`;
}

// 192-bit secret, shown to the participant exactly once.
function randomManageToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const base64 = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `sawa_mt_${base64}`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 16_000) {
    return response({ error: "Request is too large." }, 413);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Server configuration is incomplete." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

  // Honeypot: real users never fill this hidden field.
  if (body.website != null && String(body.website).trim() !== "") {
    return response({ error: "Invalid submission." }, 400);
  }

  // Form-time check: humans take at least a few seconds.
  const formSeconds = Number(body.form_seconds);
  if (!Number.isFinite(formSeconds) || formSeconds < 3 || formSeconds > 86400) {
    return response(
      { error: "Please take a moment to fill the form, then try again." },
      400,
    );
  }

  const name = cleanText(body.name, 80);
  const participantType = body.participant_type;
  const campus = body.campus;

  if (!name || !["Student", "Staff"].includes(String(participantType))) {
    return response(
      { error: "Please provide a valid name and participant type." },
      400,
    );
  }

  if (typeof campus !== "string" || !campuses.includes(campus)) {
    return response({ error: "Please choose a valid campus." }, 400);
  }

  const phone = body.phone == null ? null : cleanText(body.phone, 20);
  const instagramRaw = body.instagram == null
    ? null
    : cleanText(body.instagram, 30);

  if (body.phone != null && phone === null) {
    return response({ error: "Please check your phone number." }, 400);
  }

  if (phone && !/^\+?[0-9\s\-()]{7,20}$/.test(phone)) {
    return response({ error: "Please enter a valid phone number." }, 400);
  }

  if (body.instagram != null && instagramRaw === null) {
    return response({ error: "Please check your Instagram username." }, 400);
  }

  const instagram = instagramRaw?.replace(/^@/, "") || null;

  if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
    return response(
      { error: "Please enter a valid Instagram username." },
      400,
    );
  }

  const consentGallery = body.consent_gallery === true;
  const consentContact = body.consent_contact === true;
  const consentDirectory = body.consent_directory === true;
  const consentCommonGallery = body.consent_common_gallery === true;

  // Common Gallery is a SEPARATE, explicit opt-in and needs Instagram.
  if (consentCommonGallery && !instagram) {
    return response(
      {
        error:
          "The Common Gallery shows your Instagram profile, so please add your Instagram username or turn that option off.",
      },
      400,
    );
  }

  let level: string | null = null;
  let stream: string | null = null;
  let cohort: string | null = null;
  let role: string | null = null;
  let department: string | null = null;
  let under18 = false;
  let guardianName: string | null = null;
  let guardianPhone: string | null = null;
  let guardianConsent = false;

  if (participantType === "Student") {
    level = cleanText(body.level, 30);
    stream = cleanText(body.stream, 10);
    cohort = cleanText(body.cohort, 50);

    const allowedCohorts = level && stream
      ? cohorts[level]?.[stream] || []
      : [];

    if (!level || !stream || !cohort || !allowedCohorts.includes(cohort)) {
      return response(
        { error: "Please choose a valid student category, stream and batch." },
        400,
      );
    }

    under18 = body.under_18 === true;

    if (under18) {
      guardianConsent = body.guardian_consent === true;
      guardianName = cleanText(body.guardian_name, 80);
      guardianPhone = body.guardian_phone == null
        ? null
        : cleanText(body.guardian_phone, 20);

      if (!guardianConsent || !guardianName) {
        return response(
          {
            error:
              "Participants under 18 need a parent or guardian's name and consent to join.",
          },
          400,
        );
      }

      if (body.guardian_phone != null && guardianPhone === null) {
        return response({ error: "Please check the guardian phone number." }, 400);
      }
    }
  } else {
    role = cleanText(body.role, 50);
    department = body.department == null
      ? null
      : cleanText(body.department, 80);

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
    return response(
      { error: "Too many registration attempts. Please try again later." },
      429,
    );
  }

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
    phone,
    instagram,
    consent_gallery: consentGallery,
    consent_contact: consentContact,
    consent_directory: consentDirectory,
    consent_common_gallery: consentCommonGallery,
    consent_gallery_at: consentGallery ? nowIso : null,
    consent_contact_at: consentContact ? nowIso : null,
    consent_directory_at: consentDirectory ? nowIso : null,
    consent_common_gallery_at: consentCommonGallery ? nowIso : null,
    identity_title: identity[0],
    identity_message: identity[1],
    under_18: under18,
    guardian_name: guardianName,
    guardian_phone: guardianPhone,
    guardian_consent: guardianConsent,
  };

  // Generate the public code AND the secret manage token on the server.
  // Retry only on unique-constraint collisions.
  for (let attempt = 0; attempt < 5; attempt++) {
    const participantCode = randomParticipantCode();
    const manageToken = randomManageToken();
    const manageTokenHash = await sha256Hex(manageToken);

    const { data: inserted, error } = await supabase
      .from("participants")
      .insert({
        ...participant,
        participant_code: participantCode,
        manage_token_hash: manageTokenHash,
      })
      .select("id")
      .single();

    if (!error && inserted) {
      // Record consent history (best-effort; never blocks a real save).
      const events: Array<Record<string, unknown>> = [];
      if (consentGallery) {
        events.push({ participant_id: inserted.id, consent_type: "gallery", granted: true });
      }
      if (consentContact) {
        events.push({ participant_id: inserted.id, consent_type: "contact", granted: true });
      }
      if (consentDirectory) {
        events.push({ participant_id: inserted.id, consent_type: "directory", granted: true });
      }
      if (consentCommonGallery) {
        events.push({ participant_id: inserted.id, consent_type: "common_gallery", granted: true });
      }
      if (guardianConsent) {
        events.push({ participant_id: inserted.id, consent_type: "guardian", granted: true });
      }
      if (events.length > 0) {
        const { error: eventError } = await supabase
          .from("consent_events")
          .insert(events);
        if (eventError) {
          console.error("Consent event logging failed:", eventError.message);
        }
      }

      return response({
        success: true,
        participant_code: participantCode,
        manage_token: manageToken,
        identity: { title: identity[0], message: identity[1] },
        message: "Your registration was received.",
      }, 201);
    }

    if (error && error.code !== "23505") {
      console.error("Registration insert failed:", error.message);
      return response(
        { error: "We couldn't save your registration. Please try again." },
        500,
      );
    }
  }

  return response(
    { error: "We couldn't generate your participant ID. Please try again." },
    503,
  );
});
