import type { EndpointProfile } from '@rpg-sim/content-schemas';
import { generateNoLlmReply } from './no-llm-generator.js';

export interface LlmCallRequest {
  generationId: string;
  characterName: string;
  locationName: string;
  timeLabel: string;
  prompt: string;
  userInput?: string;
  apiKey?: string;
  noLlmMode?: boolean;
}

export interface LlmCallResult {
  status: 'ok' | 'stale' | 'fallback';
  generationId: string;
  text: string;
  error?: string;
}

/**
 * OpenAI-compatible client with generation-ID stale-response discarding,
 * timeout, and automatic no-LLM fallback.
 */
export class OpenAiCompatibleAdapter {
  private activeGenerationId: string | null = null;

  constructor(private readonly profile: EndpointProfile) {}

  setActiveGenerationId(id: string): void {
    this.activeGenerationId = id;
  }

  async complete(req: LlmCallRequest): Promise<LlmCallResult> {
    if (req.noLlmMode) {
      return {
        status: 'ok',
        generationId: req.generationId,
        text: generateNoLlmReply({
          characterName: req.characterName,
          locationName: req.locationName,
          timeLabel: req.timeLabel,
          userInput: req.userInput
        })
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.profile.timeoutMs);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (req.apiKey) headers['Authorization'] = `Bearer ${req.apiKey}`;

      const url = `${this.profile.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      const res = await fetch(url, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: this.profile.model,
          messages: [{ role: 'user', content: req.prompt }]
        })
      });

      if (this.activeGenerationId && req.generationId !== this.activeGenerationId) {
        return { status: 'stale', generationId: req.generationId, text: '' };
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error('Empty response content');
      }

      return { status: 'ok', generationId: req.generationId, text: content };
    } catch (err) {
      if (this.activeGenerationId && req.generationId !== this.activeGenerationId) {
        return { status: 'stale', generationId: req.generationId, text: '' };
      }
      return {
        status: 'fallback',
        generationId: req.generationId,
        text: generateNoLlmReply({
          characterName: req.characterName,
          locationName: req.locationName,
          timeLabel: req.timeLabel,
          userInput: req.userInput
        }),
        error: err instanceof Error ? err.message : String(err)
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
