import { describe, it, expect } from 'vitest';
import { resolveNarration } from './narrator.js';

describe('T2-02 Narrator contract', () => {
  it('narrates the scene and nameless presence without speaking for named characters', () => {
    const resolution = resolveNarration({
      description: 'look around',
      locationId: 'bar',
      locationName: 'Lantern Bar',
      presentCharacterIds: ['char_alice'],
      namelessCharacters: [
        {
          id: 'npc_mara',
          name: 'Mara',
          role: 'bartender',
          locationId: 'bar',
          category: 'world_npc'
        }
      ],
      simMinutes: 60
    });

    expect(resolution.narration).toContain('Lantern Bar');
    expect(resolution.narration).toContain('Mara');
    expect(resolution.narration).not.toContain('char_alice said');
    expect(resolution.toolProposals).toEqual([]);
    expect(resolution.visibleTo).toContain('char_alice');
  });
});
