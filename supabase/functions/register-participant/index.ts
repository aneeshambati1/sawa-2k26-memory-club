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

function response(
  body: Record<string, unknown>,
  status = 200,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function cleanText(
  value: unknown,
  maxLength: number,
): string | null {
  if (typeof value !== "string") return null;

  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) return null;

  return cleaned;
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

async function hashIP(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(ip);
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

  const contentLength = Number(
    request.headers.get("content-length") || "0",
  );

  if (contentLength > 16_000) {
    return response({ error: "Request is too large." }, 413);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Server configuration is incomplete." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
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

  const phone = body.phone == null
    ? null
    : cleanText(body.phone, 20);

  const instagramRaw = body.instagram == null
    ? null
    : cleanText(body.instagram, 30);

  if (body.phone != null && phone === null) {
    return response({ error: "Please check your phone number." }, 400);
  }

  if (body.instagram != null && instagramRaw === null) {
    return response({ error: "Please check your Instagram username." }, 400);
  }

  const instagram = instagramRaw?.replace(/^@/, "") || null;

  if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
    return response({ error: "Please enter a valid Instagram username." }, 400);
  }

  const consentGallery = body.consent_gallery === true;
  const consentContact = body.consent_contact === true;
  const consentDirectory = body.consent_directory === true;

  let level: string | null = null;
  let stream: string | null = null;
  let cohort: string | null = null;
  let role: string | null = null;
  let department: string | null = null;

  if (participantType === "Student") {
    level = cleanText(body.level, 30);
    stream = cleanText(body.stream, 10);
    cohort = cleanText(body.cohort, 50);

    const allowedCohorts = level && stream
      ? cohorts[level]?.[stream] || []
      : [];

    if (!level || !stream || !cohort || !allowedCohorts.includes(cohort)) {
      return response({ error: "Please choose a valid student category, stream and batch." }, 400);
    }
  } else {
    role = cleanText(body.role, 50);
    department = body.department == null
      ? null
      : cleanText(body.department, 80);

    if (!role || ![
      "Teaching Faculty",
      "Management",
      "Administration",
      "Support Staff",
      "Other",
    ].includes(role)) {
      return response({ error: "Please choose a valid staff role." }, 400);
    }

    if (body.department != null && department === null) {
      return response({ error: "Please check the department field." }, 400);
    }
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const connectingIP = request.headers.get("cf-connecting-ip");
  const ip = forwardedFor?.split(",")[0]?.trim() || connectingIP || "unknown";

  const rateKey = await hashIP(ip);

  const { data: allowed, error: rateError } = await supabase.rpc(
    "allow_registration_attempt",
    { p_rate_key: rateKey },
  );

  if (rateError) {
    console.error("Rate-limit check failed:", rateError.message);
    return response({ error: "Registration is temporarily unavailable." }, 503);
  }

  if (allowed !== true) {
    return response({
      error: "Too many registration attempts. Please try again later.",
    }, 429);
  }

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
  };

  // Generate the participant code on the server.
  for (let attempt = 0; attempt < 5; attempt++) {
    const participantCode = randomParticipantCode();

    const { error } = await supabase
      .from("participants")
      .insert({
        ...participant,
        participant_code: participantCode,
      });

    if (!error) {
      return response({
        success: true,
        participant_code: participantCode,
        message: "Your registration was received.",
      }, 201);
    }

    // Retry only if the participant code collided with an existing code.
    if (error.code !== "23505") {
      console.error("Registration insert failed:", error.message);
      return response({ error: "We couldn't save your registration. Please try again." }, 500);
    }
  }

  return response({
    error: "We couldn't generate your participant ID. Please try again.",
  }, 503);
});
