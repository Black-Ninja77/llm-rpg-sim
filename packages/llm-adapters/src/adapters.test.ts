import { describe, it, expect } from 'vitest';
import { buildCacheOrderedPrompt } from './prompt-builder.js';
import { OpenAiCompatibleAdapter } from './openai-adapter.js';

describe('T2-03 Prompt cache ordering & no-LLM mode', () => {
  it('orders prompt sections strictly stable -> volatile', () => {
    const built = buildCacheOrderedPrompt({
      characterCard: 'Alice is curious.',
      memoryBanks: { monthly: 'Met Bob.', daily: 'Drank coffee.' },
      todayVerbatimLog: 'Alice: Hello!',
      volatileContext: {
        timeLabel: '09:00',
        locationLabel: 'Cafe',
        trackerJson: '{"outfit":"coat"}',
        currentEvent: 'Player arrived.'
      }
    });
    expect(built.sections.map((s) => s.key)).toEqual([
      'character_card',
      'memory_banks',
      'today_log',
      'volatile_state'
    ]);
    expect(built.estimatedTokens).toBeGreaterThan(0);
  });

  it('runs cleanly in no-LLM mode with zero network requests', async () => {
    const adapter = new OpenAiCompatibleAdapter({
      id: 'offline',
      name: 'Offline',
      baseUrl: 'http://127.0.0.1:1/v1',
      model: 'none',
      maxConcurrentRequests: 1,
      timeoutMs: 1000,
      maxRetries: 0,
      capabilities: {
        toolCalling: 'unsupported',
        parallelToolCalls: 'unsupported',
        streaming: 'unsupported',
        structuredOutput: 'unsupported',
        cancellation: 'unsupported',
        usageReporting: 'unsupported',
        multimodal: 'unsupported'
      },
      fallbackProtocol: 'none'
    });
    const res = await adapter.complete({
      generationId: 'gen-1',
      characterName: 'Alice',
      locationName: 'Cafe',
      timeLabel: '09:00',
      prompt: 'hi',
      userInput: 'Good morning!',
      noLlmMode: true
    });
    expect(res.status).toBe('ok');
    expect(res.text).toContain('Alice');
    expect(res.text).toContain('Good morning!');
  });
});
