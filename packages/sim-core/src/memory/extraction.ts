import type { SimEvent } from '../state/event-log.js';

export interface ExtractedFact {
  kind: 'promise' | 'secret' | 'relationship_change';
  subjectId: string;
  summary: string;
  sourceEventSeq: number;
}

export interface RelationshipHistoryRecord {
  characterId: string;
  targetId: string;
  summary: string;
  sourceEventSeq: number;
  simMinutes: number;
}

/**
 * Validates extracted facts against archived events.
 * Any fact citing a non-existent event sequence is REJECTED to prevent hallucinations.
 */
export function validateExtractedFacts(
  facts: ExtractedFact[],
  archivedEvents: readonly SimEvent[]
): { accepted: ExtractedFact[]; rejected: Array<{ fact: ExtractedFact; reason: string }> } {
  const validSeqs = new Set(archivedEvents.map((e) => e.seq));
  const accepted: ExtractedFact[] = [];
  const rejected: Array<{ fact: ExtractedFact; reason: string }> = [];

  for (const fact of facts) {
    if (!validSeqs.has(fact.sourceEventSeq)) {
      rejected.push({
        fact,
        reason: `Source event seq ${fact.sourceEventSeq} does not exist in archived events.`
      });
    } else {
      accepted.push(fact);
    }
  }
  return { accepted, rejected };
}
