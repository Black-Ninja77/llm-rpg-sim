import { describe, it, expect } from 'vitest';
import { NamelessRoster } from './schedule-runner.js';

describe('T2-02 NamelessRoster', () => {
  it('keeps world_npc visible when population drops to 0 while hiding ambient/promoted', () => {
    const roster = new NamelessRoster();
    roster.register({ id: 'bar-1', name: 'Sam', role: 'Bartender', locationId: 'bar', category: 'world_npc' });
    roster.register({ id: 'amb-1', name: 'Patron', role: 'Guest', locationId: 'bar', category: 'ambient' });
    roster.register({ id: 'pro-1', name: 'Regular', role: 'Musician', locationId: 'bar', category: 'promoted' });

    expect(roster.getVisibleAtLocation('bar', 5)).toHaveLength(3);
    const empty = roster.getVisibleAtLocation('bar', 0);
    expect(empty).toHaveLength(1);
    expect(empty[0]?.id).toBe('bar-1');
  });
});
