// Shared participant storage-quota arithmetic. The quota is a total byte
// allowance across portrait, gallery and group uploads. Replacing a portrait
// frees the previous portrait bytes before counting the new file.
export function wouldExceedQuota(usedBytes, incomingBytes, quotaBytes, replacedBytes = 0) {
  const used = Math.max(0, Number(usedBytes) || 0);
  const incoming = Math.max(0, Number(incomingBytes) || 0);
  const quota = Math.max(0, Number(quotaBytes) || 0);
  const replaced = Math.min(used, Math.max(0, Number(replacedBytes) || 0));
  return used - replaced + incoming > quota;
}
