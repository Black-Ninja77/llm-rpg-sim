import { describe, expect, it } from 'vitest';
import { prunePromptLogs } from './prompt-log-retention.js';

describe('T6-05 prompt log retention', () => {
  it('keeps recent logs and removes expired or malformed records', () => {
    const now = 2_000_000_000_000;
    const day = 24 * 60 * 60 * 1000;
    const records = [
      { at: now - 2 * day, prompt: 'recent', response: 'ok' },
      { at: now - 8 * day, prompt: 'old', response: 'expired' },
      { at: Number.NaN, prompt: 'bad', response: 'invalid timestamp' }
    ];
    expect(prunePromptLogs(records, now, 7).map((entry) => entry.prompt)).toEqual(['recent']);
    expect(prunePromptLogs(records, now, 1)).toHaveLength(0);
  });
});
