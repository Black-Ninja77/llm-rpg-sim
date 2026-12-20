export interface RetainedPromptLog {
  at: number;
  prompt: string;
  response: string;
}

export function prunePromptLogs<T extends RetainedPromptLog>(entries: readonly T[], now: number, retentionDays: number): T[] {
  const ageLimit = Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  return entries.filter((entry) => Number.isFinite(entry.at) && entry.at >= now - ageLimit && typeof entry.prompt === 'string' && typeof entry.response === 'string');
}
