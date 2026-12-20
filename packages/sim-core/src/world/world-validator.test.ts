import { describe, it, expect } from 'vitest';
import { validateWorldPackage } from './world-validator.js';

describe('T5-02 validateWorldPackage', () => {
  it('catches unreachable locations, broken connections, and missing keys', () => {
    const issues = validateWorldPackage({
      formatVersion: '1.0',
      id: 'test',
      name: 'Test',
      revision: 1,
      settings: {
        softLagMinutes: 5,
        criticalLagMinutes: 15,
        baseSpeed: 1,
        autoPauseOnInput: true,
        softRemindersEnabled: true
      },
      locations: [
        {
          id: 'a',
          name: 'A',
          access: 'public',
          populationSchedule: Array(24).fill(1),
          lock: { isLocked: false, allowedKeyIds: [] },
          objects: []
        },
        {
          id: 'island',
          name: 'Island',
          access: 'private',
          populationSchedule: Array(24).fill(0),
          lock: { isLocked: true, allowedKeyIds: ['ghost-key'] },
          objects: []
        }
      ],
      connections: [
        {
          id: 'bad-edge',
          fromLocationId: 'a',
          toLocationId: 'missing',
          bidirectional: true,
          type: 'interior',
          travelMinutes: 2
        }
      ],
      items: [{ id: 'other-item', name: 'Other' }],
      characters: []
    });

    const codes = issues.map((i) => i.code);
    expect(codes).toContain('broken_connection');
    expect(codes).toContain('unreachable_location');
    expect(codes).toContain('missing_key_definition');
  });
});
