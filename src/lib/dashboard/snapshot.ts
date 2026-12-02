/**
 * Picks which live calls go into the committed demo snapshot.
 * The newest `limit` calls are kept, then the newest call of any verdict
 * that those missed is added, so a real Watch or Avoid is not dropped
 * just because the latest page is all one verdict.
 */
export function selectCallsForSnapshot<T extends { verdict: string }>(newestFirst: T[], limit: number): T[] {
  const count = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0;
  const picked = newestFirst.slice(0, count);
  const seen = new Set(picked.map((call) => call.verdict));
  for (const call of newestFirst) {
    if (seen.has(call.verdict)) continue;
    picked.push(call);
    seen.add(call.verdict);
  }
  return picked;
}

/**
 * Names of configured secrets whose values appear in the snapshot text.
 * The values themselves are not returned.
 */
export function secretNamesInSnapshot(
  json: string,
  secrets: Array<{ name: string; value: string | undefined }>,
): string[] {
  const found: string[] = [];
  for (const secret of secrets) {
    const value = secret.value?.trim();
    if (!value || value.length < 8) continue;
    if (json.includes(value)) found.push(secret.name);
  }
  return found;
}

export function emptyVerdictMessage(verdict: string): string {
  return `No ${verdict} calls in this snapshot.`;
}
