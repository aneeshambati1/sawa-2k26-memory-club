// A participant may authenticate with their original recovery key or with
// the short-lived session token issued after successful PIN verification.
export async function findParticipantByTokenHash(db, participantCode, tokenHash) {
  const lookup = (hashColumn) => db
    .from("participants")
    .select("*")
    .eq("participant_code", participantCode)
    .eq(hashColumn, tokenHash)
    .maybeSingle();

  const recovery = await lookup("manage_token_hash");
  if (recovery?.error) {
    console.error("Recovery-key participant lookup failed:", recovery.error.message);
    throw new Error("Participant authentication is temporarily unavailable.");
  }
  if (recovery?.data) return recovery.data;

  const session = await lookup("manage_session_token_hash");
  if (session?.error) {
    console.error("PIN-session participant lookup failed:", session.error.message);
    throw new Error("Participant authentication is temporarily unavailable.");
  }
  return session?.data || null;
}
