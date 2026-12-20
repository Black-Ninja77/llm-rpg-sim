import { describe, it, expect } from 'vitest';
import { MemoryManager } from './memory-manager.js';
import { validateExtractedFacts } from './extraction.js';

describe('T4-02 & T4-03 MemoryManager & Validated Extraction', () => {
  it('enforces 12-hour cooldown and commit-before-archive ordering', () => {
    const mm = new MemoryManager({ cooldownHours: 12 });
    let archived = 0;

    // Empty summary fails and does NOT archive
    expect(
      mm.commitAndArchive(
        { id: 'm1', tier: 'daily', characterId: 'alice', summary: '   ', createdAtSimMinutes: 0, sourceEventSeqs: [1] },
        0,
        () => { archived += 1; }
      )
    ).toBe(false);
    expect(archived).toBe(0);

    // Valid summary commits and archives
    expect(
      mm.commitAndArchive(
        { id: 'm1', tier: 'daily', characterId: 'alice', summary: 'Met Bob.', createdAtSimMinutes: 0, sourceEventSeqs: [1] },
        0,
        () => { archived += 1; }
      )
    ).toBe(true);
    expect(archived).toBe(1);

    // Within 12-hour cooldown rejected
    expect(mm.canSummarize('alice', 60)).toBe(false);
    expect(mm.canSummarize('alice', 720)).toBe(true);
  });

  it('rejects extracted facts citing non-existent event sequences', () => {
    const result = validateExtractedFacts(
      [
        { kind: 'promise', subjectId: 'bob', summary: 'Bring coffee', sourceEventSeq: 1 },
        { kind: 'secret', subjectId: 'clara', summary: 'Hallucinated secret', sourceEventSeq: 999 }
      ],
      [
        {
          seq: 1,
          txId: 't1',
          simMinutes: 10,
          type: 'talk',
          locationId: 'cafe',
          participants: ['alice', 'bob'],
          witnesses: ['alice', 'bob'],
          visibility: 'public',
          importance: 'significant',
          summary: 'Promised coffee',
          payload: {}
        }
      ]
    );
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.fact.sourceEventSeq).toBe(999);
  });
});
