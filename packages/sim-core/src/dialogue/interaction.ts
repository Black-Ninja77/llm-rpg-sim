import type { DecisionCard } from './conversation.js';

export type TurnInterruptionMode = 'continue' | 'force_finish' | 'abort' | 'merge';

export type FollowState = 'following' | 'paused' | 'ended';

export interface InteractionOptions {
  /** Keep only the last N private thoughts in context. */
  thinkLimit?: number;
  /** Max characters per think entry. */
  maxThinkChars?: number;
  /** Daily cap on dynamic schedule rewrites. */
  dailyRewriteCap?: number;
}

interface TurnRecord {
  characterId: string;
  generationId: string;
}

/**
 * Owns in-flight turns, interruption handling, decision cards, bounded think
 * history, conversation queues and follow state. Every mutation is engine-side;
 * LLM output only proposes through generation IDs that this coordinator guards.
 */
export class InteractionCoordinator {
  private readonly turns = new Map<string, TurnRecord>();
  private readonly cancelledGenerationIds = new Set<string>();
  private readonly thinkHistory = new Map<string, string[]>();
  private readonly decisions = new Map<string, DecisionCard>();
  private readonly followStates = new Map<string, FollowState>();
  private readonly rewritesPerDay = new Map<string, number>();
  private readonly speakerQueue: Array<{ id: string; lastSpokeAt: number }> = [];
  private readonly thinkLimit: number;
  private readonly maxThinkChars: number;
  private readonly dailyRewriteCap: number;

  constructor(options: InteractionOptions = {}) {
    this.thinkLimit = Math.max(0, options.thinkLimit ?? 2);
    this.maxThinkChars = Math.max(1, options.maxThinkChars ?? 500);
    this.dailyRewriteCap = Math.max(0, options.dailyRewriteCap ?? 2);
  }

  // ── In-flight turns & interruptions ─────────────────────────────────────────

  beginTurn(characterId: string, generationId: string, mode: TurnInterruptionMode = 'abort'): void {
    const previous = this.turns.get(characterId);
    if (previous) this.finishTurn(previous, mode);
    this.turns.set(characterId, { characterId, generationId });
  }

  private finishTurn(turn: TurnRecord, mode: TurnInterruptionMode): void {
    if (mode === 'abort' || mode === 'force_finish') {
      this.cancelledGenerationIds.add(turn.generationId);
    }
    this.turns.delete(turn.characterId);
  }

  completeTurn(characterId: string, generationId?: string): void {
    const turn = this.turns.get(characterId);
    if (!turn) return;
    if (generationId && turn.generationId !== generationId) return;
    this.turns.delete(characterId);
  }

  interrupt(characterId: string, mode: TurnInterruptionMode): boolean {
    const turn = this.turns.get(characterId);
    if (!turn) return false;
    this.finishTurn(turn, mode);
    return true;
  }

  endConversation(characterId?: string): string[] {
    const cancelled: string[] = [];
    if (characterId) {
      const turn = this.turns.get(characterId);
      if (turn) {
        cancelled.push(turn.generationId);
        this.finishTurn(turn, 'abort');
      }
    } else {
      for (const turn of [...this.turns.values()]) {
        cancelled.push(turn.generationId);
        this.finishTurn(turn, 'abort');
      }
    }
    return cancelled;
  }

  isCancelled(generationId: string): boolean {
    return this.cancelledGenerationIds.has(generationId);
  }

  hasActiveTurn(characterId: string): boolean {
    return this.turns.has(characterId);
  }

  // ── Bounded private think history ───────────────────────────────────────────

  recordThink(characterId: string, text: string): void {
    const entry = text.slice(0, this.maxThinkChars).trim();
    if (!entry) return;
    const history = this.thinkHistory.get(characterId) ?? [];
    history.push(entry);
    this.thinkHistory.set(characterId, history.slice(-this.thinkLimit));
  }

  getThinkHistory(characterId: string): string[] {
    return [...(this.thinkHistory.get(characterId) ?? [])];
  }

  // ── Decision cards (schedule-due, item-take, editable drafts) ───────────────

  raiseDecision(card: DecisionCard): void {
    this.decisions.set(card.id, card);
  }

  getPendingDecisions(): DecisionCard[] {
    return [...this.decisions.values()];
  }

  updateDraft(id: string, draftText: string): boolean {
    const card = this.decisions.get(id);
    if (!card || card.kind !== 'editable_draft') return false;
    this.decisions.set(id, { ...card, draftText });
    return true;
  }

  resolveDecision(id: string, _choice: string): boolean {
    if (!this.decisions.has(id)) return false;
    this.decisions.delete(id);
    return true;
  }

  // ── Conversation queue (3+ speakers) ────────────────────────────────────────

  enqueueSpeaker(characterId: string, simMinutes: number): void {
    const existing = this.speakerQueue.find((s) => s.id === characterId);
    if (existing) existing.lastSpokeAt = simMinutes;
    else this.speakerQueue.push({ id: characterId, lastSpokeAt: simMinutes });
  }

  nextSpeaker(
    candidates: string[],
    simMinutes: number,
    cooldownMinutes: number,
    addressedId?: string
  ): string | undefined {
    if (addressedId && candidates.includes(addressedId)) return addressedId;
    return candidates.find((id) => {
      const entry = this.speakerQueue.find((s) => s.id === id);
      return !entry || simMinutes - entry.lastSpokeAt >= cooldownMinutes;
    });
  }

  // ── Schedule rewrites & following ───────────────────────────────────────────

  requestScheduleRewrite(characterId: string, day: string): boolean {
    const key = `${characterId}:${day}`;
    const used = this.rewritesPerDay.get(key) ?? 0;
    if (used >= this.dailyRewriteCap) return false;
    this.rewritesPerDay.set(key, used + 1);
    return true;
  }

  setFollow(characterId: string, state: FollowState): void {
    this.followStates.set(characterId, state);
  }

  endFollow(characterId: string, _reason: 'dismiss' | 'refusal' | 'invalid_condition'): boolean {
    if (!this.followStates.has(characterId)) return false;
    this.followStates.set(characterId, 'ended');
    return true;
  }

  pauseFollowForSleep(characterId: string): void {
    if (this.followStates.get(characterId) === 'following') {
      this.followStates.set(characterId, 'paused');
    }
  }

  getFollowState(characterId: string): FollowState | undefined {
    return this.followStates.get(characterId);
  }
}
