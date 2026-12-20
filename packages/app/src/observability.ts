export interface TokenUsageSample {
  simMinutesElapsed: number;
  totalTokens: number;
}

export function estimateTokensPerSimDay(samples: readonly TokenUsageSample[]): number {
  const totalSimMinutes = samples.reduce((acc, s) => acc + Math.max(0, s.simMinutesElapsed), 0);
  if (totalSimMinutes <= 0) return 0;
  const totalTokens = samples.reduce((acc, s) => acc + Math.max(0, s.totalTokens), 0);
  return Math.round((totalTokens / totalSimMinutes) * 1440);
}
