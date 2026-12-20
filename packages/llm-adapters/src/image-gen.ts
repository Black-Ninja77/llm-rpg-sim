export interface SceneImageSnapshot {
  locationName: string;
  characters: Array<{ name: string; outfit: string; appearanceTags?: string[] }>;
  timeLabel: string;
}

export interface SceneImageResult {
  status: 'ok' | 'degraded';
  prompt: string;
  imageUrl?: string;
  error?: string;
}

export function composeSceneImagePrompt(snapshot: SceneImageSnapshot): string {
  const people = snapshot.characters
    .map((c) => {
      const tags = c.appearanceTags?.length ? `, ${c.appearanceTags.join(', ')}` : '';
      return `${c.name} wearing ${c.outfit}${tags}`;
    })
    .join('; ');
  return `Scene at ${snapshot.locationName} (${snapshot.timeLabel}). Present: ${people || 'empty room'}.`;
}

/**
 * Generates a scene image asynchronously from an immutable snapshot captured at request start.
 * Always degrades gracefully on failure and never throws or stalls the simulation clock.
 */
export async function generateSceneImageAsync(
  snapshot: SceneImageSnapshot,
  generator: (prompt: string) => Promise<string>
): Promise<SceneImageResult> {
  const frozen = structuredClone(snapshot);
  const prompt = composeSceneImagePrompt(frozen);
  try {
    const imageUrl = await generator(prompt);
    return { status: 'ok', prompt, imageUrl };
  } catch (err) {
    return {
      status: 'degraded',
      prompt,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
