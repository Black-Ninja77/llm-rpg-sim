import { describe, it, expect } from 'vitest';
import { generateSceneImageAsync } from './image-gen.js';

describe('T6-04 Async Scene Image Generation', () => {
  it('degrades gracefully on error without throwing', async () => {
    const res = await generateSceneImageAsync(
      {
        locationName: 'Lantern Bar',
        timeLabel: '21:00',
        characters: [{ name: 'Alice', outfit: 'coat', appearanceTags: ['short hair'] }]
      },
      async () => {
        throw new Error('Image endpoint offline');
      }
    );
    expect(res.status).toBe('degraded');
    expect(res.error).toContain('offline');
    expect(res.prompt).toContain('Lantern Bar');
  });

  it('freezes the scene request snapshot before asynchronous generation', async () => {
    const snapshot = { locationName: 'Lantern Bar', timeLabel: '21:00', characters: [{ name: 'Alice', outfit: 'coat' }] };
    let release!: (value: string) => void;
    const pending = generateSceneImageAsync(snapshot, () => new Promise<string>((resolve) => { release = resolve; }));
    snapshot.locationName = 'Changed room';
    snapshot.characters[0]!.outfit = 'armor';
    release('data:image/png;base64,abc');
    const result = await pending;
    expect(result.prompt).toContain('Lantern Bar');
    expect(result.prompt).toContain('wearing coat');
    expect(result.prompt).not.toContain('Changed room');
    expect(result.status).toBe('ok');
  });
});
