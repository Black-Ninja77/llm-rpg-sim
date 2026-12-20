import { describe, it, expect } from 'vitest';
import { SqliteStore } from './sqlite-store.js';
import { BranchManager } from './branch-manager.js';

describe('T4-04 BranchManager', () => {
  it('branches without mutating parent and invalidates in-flight calls on load', () => {
    const store = new SqliteStore(':memory:');
    try {
      const bm = new BranchManager(store);
      const base = bm.createBranch('root', 'Day 1', null, {
        clockState: { simMinutes: 480, startDate: '2026-12-20', paused: false, speed: 1 },
        prngState: { seed: 1 },
        lastEventSeq: 5
      });

      const branch = bm.createBranch('b1', 'Regenerated Reply', base.id, {
        clockState: { simMinutes: 485, startDate: '2026-12-20', paused: false, speed: 1 },
        prngState: { seed: 2 },
        lastEventSeq: 6
      });

      expect(bm.getChildren('root').map((c) => c.id)).toEqual(['b1']);
      expect(store.loadSlot('root')?.lastEventSeq).toBe(5); // untouched

      let invalidated = false;
      const loaded = bm.loadBranch(branch.id, () => { invalidated = true; });
      expect(loaded?.id).toBe('b1');
      expect(invalidated).toBe(true);
    } finally {
      store.close();
    }
  });
});
