import { supabase, isSupabaseConfigured, SUPABASE_URL, SUPABASE_ANON_KEY } from "../supabase.js";

const TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 60000;
const OFFLINE_MSG = "The club isn't connected to its server yet. Add your Supabase keys to .env and restart.";

function requireClient() {
  if (!supabase) throw new Error(OFFLINE_MSG);
  return supabase;
}

async function unwrapError(error) {
  let message = "Something went wrong. Please try again.";
  try {
    const body = await error?.context?.json();
    if (body?.error) message = body.error;
  } catch { /* keep default message */ }
  return new Error(message);
}

async function invoke(name, body, timeout = TIMEOUT_MS) {
  const client = requireClient();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const { data, error } = await client.functions.invoke(name, { body, signal: controller.signal });
    if (error) throw await unwrapError(error);
    return data;
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("The server took too long. Please try again.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function invokeMultipart(name, formData) {
  if (!isSupabaseConfigured) throw new Error(OFFLINE_MSG);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: formData,
      signal: controller.signal
    });
    let data = {};
    try { data = await res.json(); } catch { /* non-JSON error body */ }
    if (!res.ok) throw new Error(data.error || "Upload failed. Please try again.");
    return data;
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("The upload took too long. Please try again.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  registerParticipant: (payload) => invoke("register-participant", payload),

  uploadPortrait: ({ code, token, file }) => {
    const fd = new FormData();
    fd.append("participant_code", code);
    fd.append("manage_token", token);
    fd.append("photo", file);
    return invokeMultipart("upload-photo", fd);
  },

  removePortrait: ({ code, token }) =>
    invoke("upload-photo", { action: "remove", participant_code: code, manage_token: token }),

  fetchGallery: (params) => invoke("public-gallery", params),

  fetchStats: async () => {
    if (!isSupabaseConfigured) return null;
    try {
      const data = await invoke("public-gallery", { type: "stats" });
      return data?.stats ?? null;
    } catch { return null; }
  },

  manage: ({ code, token, ...rest }) =>
    invoke("manage-participant", { participant_code: code, manage_token: token, ...rest }),

  createGroupPhoto: ({ code, token, file, caption, codes }) => {
    const fd = new FormData();
    fd.append("participant_code", code);
    fd.append("manage_token", token);
    fd.append("photo", file);
    fd.append("caption", caption || "");
    fd.append("codes", JSON.stringify(codes || []));
    return invokeMultipart("group-photos", fd);
  },

  groupAction: ({ code, token, ...rest }) =>
    invoke("group-photos", { participant_code: code, manage_token: token, ...rest }),

  staffWall: (payload) => invoke("staff-wall", payload),

  adminAction: (payload) => invoke("admin", payload)
};
