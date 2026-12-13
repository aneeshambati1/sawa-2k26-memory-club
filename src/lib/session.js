// PRIVACY RULE: only the public participant code + the secret manage token
// are stored, and only in sessionStorage (cleared when the tab closes).
// Names, phone numbers and Instagram handles are NEVER written to browser storage.
const KEY = "sawa.session";

export function saveSession(code, token) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ code, token })); } catch { /* storage unavailable */ }
}

export function loadSession() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.code === "string" && typeof parsed.token === "string") return parsed;
    return null;
  } catch { return null; }
}

export function clearSession() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
