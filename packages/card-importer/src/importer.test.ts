import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importSillyTavernCard, importSillyTavernPng, diffCards } from './index.js';

function withCharaChunk(card: Record<string, unknown>): Uint8Array {
  const encoder = new TextEncoder();
  const encoded = Buffer.from(JSON.stringify(card), 'utf8').toString('base64');
  const payload = encoder.encode(`chara\0${encoded}`);
  const chunk = new Uint8Array(payload.length + 12);
  new DataView(chunk.buffer).setUint32(0, payload.length);
  chunk.set(encoder.encode('tEXt'), 4);
  chunk.set(payload, 8);
  return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk, 0, 0, 0, 0, ...encoder.encode('IEND'), 0, 0, 0, 0]);
}

describe('T5-01 SillyTavern Card Importer', () => {
  it('preserves original copy & lorebook, resolves macros, and flags user-control instructions', () => {
    const raw = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../fixtures/sample-cards/sample-sillytavern-card.json'),
        'utf8'
      )
    ) as Record<string, unknown>;

    const card = importSillyTavernCard(raw, { userName: 'Alex' });
    expect(card.name).toBe('Alice');
    expect(card.description).toContain('Alice is a thoughtful');
    expect(card.description).not.toContain('{{char}}');
    expect(card.scenario).toContain('Alex meets Alice');
    expect(card.mesExample).toContain('Alex:');
    expect(card.lorebookEntries).toHaveLength(1);
    expect(card.lorebookEntries[0]?.content).toContain('Alice always carries');
    expect(card.userControlWarnings.length).toBeGreaterThan(0);
    expect(card.warnings.some((warning) => warning.code === 'USER_CONTROL_INSTRUCTION')).toBe(true);

    const origExt = ((card.originalCopy['data'] as Record<string, unknown>)['extensions'] as Record<string, unknown>);
    expect(origExt['custom_unused_field']).toBe('preserve-me-in-hidden-copy');
  });

  it('imports PNG chara metadata through the same preservation and warning path', async () => {
    const raw = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/sample-cards/sample-sillytavern-card.json'), 'utf8')) as Record<string, unknown>;
    const card = await importSillyTavernPng(withCharaChunk(raw), { userName: 'Jamie' });
    expect(card.name).toBe('Alice');
    expect(card.scenario).toContain('Jamie meets Alice');
    expect(card.originalCopy).toEqual(raw);
    expect(card.lorebookEntries[0]?.keys).toEqual(['notebook', 'sketch']);
  });

  it('rejects invalid PNG data and reports missing fields and unresolved macros', async () => {
    await expect(importSillyTavernPng(new Uint8Array([1, 2, 3]))).rejects.toThrow('not a valid PNG');
    const card = importSillyTavernCard({ name: 'Test', description: 'Unknown {{mystery}}' });
    expect(card.warnings.some((warning) => warning.code === 'UNRESOLVED_MACRO')).toBe(true);
    expect(card.warnings.some((warning) => warning.code === 'MISSING_FIELD' && warning.field === 'first_mes')).toBe(true);
  });

  it('diffs two cards and reports field-level changes', () => {
    const cardA = importSillyTavernCard({ data: { name: 'Alice', description: 'A wizard', personality: 'Clever', first_mes: 'Hello!', mes_example: '' } });
    const cardB = importSillyTavernCard({ data: { name: 'Alice', description: 'A wizard and scholar', personality: 'Clever', first_mes: 'Greetings!', mes_example: '' } });
    const diffs = diffCards(cardA, cardB);
    expect(diffs.some((d) => d.field === 'description' && d.change === 'changed')).toBe(true);
    expect(diffs.some((d) => d.field === 'firstMes' && d.change === 'changed')).toBe(true);
    expect(diffs.some((d) => d.field === 'description' && d.from === 'A wizard')).toBe(true);
    expect(diffs.some((d) => d.field === 'description' && d.to === 'A wizard and scholar')).toBe(true);
  });
});
