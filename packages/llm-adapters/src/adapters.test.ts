import { describe, it, expect, vi } from 'vitest';
import { buildCacheOrderedPrompt } from './prompt-builder.js';
import { normalizeAgentTurn, OpenAiCompatibleAdapter, type LlmPromptLogger } from './openai-adapter.js';
import type { EndpointProfile } from '@rpg-sim/content-schemas';

function makeProfile(overrides: Partial<EndpointProfile> = {}): EndpointProfile {
  return {
    id: 'test-endpoint',
    name: 'Test',
    baseUrl: 'http://127.0.0.1:1/v1',
    model: 'test-model',
    maxConcurrentRequests: 1,
    timeoutMs: 1000,
    maxRetries: 1,
    capabilities: {
      toolCalling: 'untested',
      parallelToolCalls: 'unsupported',
      streaming: 'untested',
      structuredOutput: 'untested',
      cancellation: 'supported',
      usageReporting: 'untested',
      multimodal: 'unsupported'
    },
    fallbackProtocol: 'none',
    ...overrides
  };
}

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

  it('retries with the exact failure reason before succeeding', async () => {
    const prompts: string[] = [];
    const fakeFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
      prompts.push(body.messages[0]!.content);
      if (prompts.length === 1) {
        return { ok: false, status: 500, json: async () => ({}) } as Response;
      }
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'Hello from endpoint' } }] })
      } as Response;
    });
    vi.stubGlobal('fetch', fakeFetch);
    try {
      const adapter = new OpenAiCompatibleAdapter(makeProfile());
      const res = await adapter.complete({
        generationId: 'gen-retry',
        characterName: 'Alice',
        locationName: 'Cafe',
        timeLabel: '09:00',
        prompt: 'Say hello'
      });
      expect(res.status).toBe('ok');
      expect(res.text).toBe('Hello from endpoint');
      expect(prompts).toHaveLength(2);
      expect(prompts[1]).toContain('Retry reason: HTTP 500');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('normalizes schema_json and delimited_text agent output', () => {
    const jsonTurn = normalizeAgentTurn(
      '{"think":"private","toolProposals":[{"name":"eat","args":{}}],"speech":"Hi"}',
      'g-json',
      'schema_json'
    );
    expect(jsonTurn.think).toBe('private');
    expect(jsonTurn.toolProposals[0]?.name).toBe('eat');
    expect(jsonTurn.speech).toBe('Hi');

    const delimited = normalizeAgentTurn(
      'THINK: secret\nTOOL: {"name":"wait","args":{}}\nSPEECH: Hello there',
      'g-text',
      'delimited_text'
    );
    expect(delimited.think).toBe('secret');
    expect(delimited.toolProposals[0]?.name).toBe('wait');
    expect(delimited.speech).toBe('Hello there');
  });

  it('logs every prompt and response through the inspector hook', async () => {
    const entries: Array<{ status: string; response: string }> = [];
    const logger: LlmPromptLogger = { log: (entry) => entries.push({ status: entry.status, response: entry.response }) };
    const adapter = new OpenAiCompatibleAdapter(makeProfile(), logger);
    await adapter.complete({
      generationId: 'gen-log',
      characterName: 'Alice',
      locationName: 'Cafe',
      timeLabel: '09:00',
      prompt: 'hi',
      noLlmMode: true
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.status).toBe('no_llm');
    expect(entries[0]?.response).toContain('Alice');
  });
});
