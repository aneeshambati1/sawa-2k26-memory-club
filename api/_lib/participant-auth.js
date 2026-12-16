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
  if (recovery?.data) return recovery.data;

  const session = await lookup("manage_session_token_hash");
  return session?.data || null;
}
