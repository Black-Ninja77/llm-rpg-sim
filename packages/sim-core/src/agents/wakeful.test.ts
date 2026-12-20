import { describe, it, expect } from 'vitest';
import { WakefulManager } from './wakeful.js';

describe('T3-03 WakefulManager', () => {
  it('caps wakeful agents at 2 per location and batches matching events only', () => {
    const mgr = new WakefulManager(2);
    expect(mgr.enterWakeful('cafe', 'alice')).toBe(true);
    expect(mgr.enterWakeful('cafe', 'bob')).toBe(true);
    expect(mgr.enterWakeful('cafe', 'clara')).toBe(false);

    mgr.setFilter('alice', { wakeOnPlayerArrival: true, keywords: ['key'] });

    expect(mgr.evaluateEvent('alice', { id: 'e1', locationId: 'cafe', text: 'ambient chatter' })).toBe(false);
    expect(mgr.evaluateEvent('alice', { id: 'e2', locationId: 'cafe', isPlayerArrival: true, text: 'player enters' })).toBe(true);
    expect(mgr.evaluateEvent('alice', { id: 'e3', locationId: 'cafe', text: 'found the brass key' })).toBe(true);

    expect(mgr.flushBatch('alice')).toHaveLength(2);
    expect(mgr.flushBatch('alice')).toHaveLength(0);
  });
});
