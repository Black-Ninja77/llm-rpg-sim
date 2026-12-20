export interface MemoryBankEntry {
  id: string;
  tier: 'daily' | 'weekly' | 'monthly';
  characterId: string;
  summary: string;
  createdAtSimMinutes: number;
  sourceEventSeqs: number[];
}

export interface SummarizationOptions {
  cooldownHours?: number;
}

/**
 * Manages sleep-to-sleep memory compaction with:
 * - 12 sim-hr summarization cooldown
 * - commit-before-archive ordering (failed summarization never archives verbatim logs)
 */
export class MemoryManager {
  private readonly cooldownMinutes: number;
  private readonly lastSummarizedAt = new Map<string, number>();
  private readonly banks = new Map<string, MemoryBankEntry[]>();

  constructor(options?: SummarizationOptions) {
    this.cooldownMinutes = (options?.cooldownHours ?? 12) * 60;
  }

  canSummarize(characterId: string, currentSimMinutes: number): boolean {
    const last = this.lastSummarizedAt.get(characterId);
    if (last === undefined) return true;
    return currentSimMinutes - last >= this.cooldownMinutes;
  }

  /**
   * Commits a summarized bank entry BEFORE invoking `archiveVerbatim`.
   * If `summary` is empty or fails validation, verbatim logs are untouched.
   */
  commitAndArchive(
    entry: MemoryBankEntry,
    currentSimMinutes: number,
    archiveVerbatim: () => void
  ): boolean {
    if (!entry.summary.trim() || !this.canSummarize(entry.characterId, currentSimMinutes)) {
      return false;
    }
    const list = this.banks.get(entry.characterId) ?? [];
    list.push({ ...entry, sourceEventSeqs: [...entry.sourceEventSeqs] });
    this.banks.set(entry.characterId, list);
    this.lastSummarizedAt.set(entry.characterId, currentSimMinutes);
    archiveVerbatim();
    return true;
  }

  getBanks(characterId: string): MemoryBankEntry[] {
    return (this.banks.get(characterId) ?? []).map((e) => ({ ...e }));
  }

  /** Restores banked summaries from a save without applying the summarization cooldown. */
  restoreBanks(entries: MemoryBankEntry[]): void {
    for (const entry of entries) {
      const list = this.banks.get(entry.characterId) ?? [];
      list.push({ ...entry, sourceEventSeqs: [...entry.sourceEventSeqs] });
      this.banks.set(entry.characterId, list);
      const last = this.lastSummarizedAt.get(entry.characterId) ?? -Infinity;
      this.lastSummarizedAt.set(entry.characterId, Math.max(last, entry.createdAtSimMinutes));
    }
  }
}
