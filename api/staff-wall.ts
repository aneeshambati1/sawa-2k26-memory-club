import { createClient } from "./_lib/supabase-compat.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const connecting = request.headers.get("cf-connecting-ip");
  return forwarded?.split(",")[0]?.trim() || connecting || "unknown";
}

async function handle(request: Request) {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

  const supabase = createClient();

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

  const action = String(body.action || "");

  // ---------- LIST APPROVED MESSAGES ----------
  if (action === "list") {
    const limit = Math.min(Math.max(Number(body.limit) || 30, 1), 50);
    const staffDirectoryId = typeof body.staff_directory_id === "string"
      ? body.staff_directory_id
      : null;
    if (staffDirectoryId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(staffDirectoryId)) {
      return response({ error: "Invalid staff directory reference." }, 400);
    }

    let query = supabase
      .from("staff_messages")
      .select(
        "author_name, message, created_at, participants!inner(full_name, campus, role, status, consent_directory)",
      )
      .eq("status", "approved")
      .eq("participants.status", "active")
      .eq("participants.consent_directory", true)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (staffDirectoryId) query = query.eq("participants.public_directory_id", staffDirectoryId);

    const { data, error } = await query;
    if (error) {
      console.error("Staff wall list failed:", error.message);
      return response({ error: "The appreciation wall is temporarily unavailable." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const items = (data || []).map((row: any) => ({
      author_name: row.author_name,
      message: row.message,
      created_at: row.created_at,
      staff_name: row.participants.full_name,
      staff_campus: row.participants.campus,
      staff_role: row.participants.role,
    }));

    return response({ success: true, items });
  }

  // ---------- STAFF DIRECTORY (opt-in only) ----------
  if (action === "staff_directory") {
    const { data, error } = await supabase
      .from("participants")
      .select("public_directory_id, full_name, campus, role")
      .eq("participant_type", "Staff")
      .eq("status", "active")
      .eq("consent_directory", true)
      .order("full_name", { ascending: true })
      .limit(200);

    if (error) {
      console.error("Staff directory failed:", error.message);
      return response({ error: "The directory is temporarily unavailable." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const items = (data || []).map((row: any) => ({
      directory_id: row.public_directory_id,
      name: row.full_name,
      campus: row.campus,
      role: row.role,
    }));

    return response({ success: true, items });
  }

  // ---------- SUBMIT (moderated) ----------
  if (action === "submit") {
    const rateKey = `wall:${await sha256Hex(clientIp(request))}`;
    const { data: allowed, error: rateError } = await supabase.rpc(
      "allow_action_attempt",
      { p_rate_key: rateKey, p_max: 20 },
    );
    if (rateError) {
      console.error("Rate-limit check failed:", rateError.message);
      return response({ error: "The wall is temporarily unavailable." }, 503);
    }
    if (allowed !== true) {
      return response({ error: "Too many messages. Please try again later." }, 429);
    }

    const authorName = cleanText(body.author_name, 80);
    const message = cleanText(body.message, 500);
    const staffDirectoryId = cleanText(body.staff_directory_id, 36);

    if (!authorName || !message) {
      return response({ error: "Please add your name and a message." }, 400);
    }
    if (!staffDirectoryId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(staffDirectoryId)) {
      return response({ error: "Please choose a staff member to appreciate." }, 400);
    }

    const { data: staff } = await supabase
      .from("participants")
      .select("id")
      .eq("public_directory_id", staffDirectoryId)
      .eq("participant_type", "Staff")
      .eq("status", "active")
      .eq("consent_directory", true)
      .maybeSingle();

    if (!staff) {
      return response({ error: "That staff member is no longer listed." }, 404);
    }

    const { error: insertError } = await supabase.from("staff_messages").insert({
      staff_participant_id: staff.id,
      author_name: authorName,
      message,
    });

    if (insertError) {
      console.error("Staff message insert failed:", insertError.message);
      return response({ error: "Couldn't send your message. Please try again." }, 500);
    }

    return response({
      success: true,
      message: "Thank you. Your note will appear on the wall after a quick review.",
    }, 201);
  }

  return response({ error: "Unknown action." }, 400);
}

import { Readable } from "node:stream";

export const config = { api: { bodyParser: false } };

export default async function apiHandler(req: any, res: any) {
  try {
    const headers = new Headers();
    for (const [key, raw] of Object.entries(req.headers || {})) {
      if (raw === undefined) continue;
      headers.set(key, Array.isArray(raw) ? raw.join(", ") : String(raw));
    }
    const init: RequestInit & { duplex?: "half" } = { method: req.method || "POST", headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = Readable.toWeb(req) as unknown as BodyInit;
      init.duplex = "half";
    }
    const request = new Request(new URL(req.url || "/", "https://" + (req.headers.host || "localhost")), init);
    const responseValue = await handle(request);
    res.statusCode = responseValue.status;
    responseValue.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await responseValue.arrayBuffer()));
  } catch (error) {
    console.error("[UNVI API] " + "staff-wall" + " failed:", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "The server is temporarily unavailable. Please try again." }));
  }
}
