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
  /** Optional external cancellation signal (load, interrupt, restart). */
  signal?: AbortSignal;
}

export interface LlmCallResult {
  status: 'ok' | 'stale' | 'fallback';
  generationId: string;
  text: string;
  error?: string;
}

/** Normalized agent output — think stays private and never becomes a witnessed event. */
export interface NormalizedAgentTurn {
  generationId: string;
  think?: string;
  toolProposals: Array<{ name: string; args: Record<string, unknown> }>;
  speech?: string;
  usage?: { promptTokens: number; completionTokens: number; estimated: boolean };
  rawResponse: string;
}

export interface LlmTurnRequest extends LlmCallRequest {
  fallbackProtocol?: EndpointProfile['fallbackProtocol'];
}

export interface LlmAdapter {
  readonly id: string;
  readonly profile: EndpointProfile;
  runTurn(request: LlmTurnRequest, signal: AbortSignal): Promise<NormalizedAgentTurn>;
  streamSpeech?(
    request: LlmTurnRequest,
    onChunk: (text: string) => void,
    signal: AbortSignal
  ): Promise<string>;
}

export interface PromptLogRecord {
  generationId: string;
  endpointId: string;
  model: string;
  prompt: string;
  response: string;
  status: string;
  atMs: number;
  error?: string;
}

/** Every prompt/response is logged outside save files (invariant 7). */
export interface LlmPromptLogger {
  log(entry: PromptLogRecord): void;
}

export function normalizeAgentTurn(
  text: string,
  generationId: string,
  protocol: EndpointProfile['fallbackProtocol']
): NormalizedAgentTurn {
  if (protocol === 'schema_json') {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const proposals = Array.isArray(parsed['toolProposals'])
        ? (parsed['toolProposals'] as Array<Record<string, unknown>>).map((p) => ({
            name: String(p['name'] ?? ''),
            args: (p['args'] ?? {}) as Record<string, unknown>
          }))
        : [];
      const usage = parsed['usage'] as Record<string, unknown> | undefined;
      return {
        generationId,
        think: typeof parsed['think'] === 'string' ? parsed['think'] : undefined,
        toolProposals: proposals,
        speech: typeof parsed['speech'] === 'string' ? parsed['speech'] : undefined,
        usage: usage
          ? {
              promptTokens: Number(usage['promptTokens'] ?? 0),
              completionTokens: Number(usage['completionTokens'] ?? 0),
              estimated: Boolean(usage['estimated'])
            }
          : undefined,
        rawResponse: text
      };
    } catch {
      // Malformed JSON falls through to a plain speech turn.
    }
  }

  if (protocol === 'delimited_text') {
    let think: string | undefined;
    const toolProposals: NormalizedAgentTurn['toolProposals'] = [];
    const speechParts: string[] = [];
    for (const line of text.split('\n')) {
      if (line.startsWith('THINK:')) think = `${think ?? ''}${line.slice(6).trim()}`.trim();
      else if (line.startsWith('TOOL:')) {
        try {
          const parsed = JSON.parse(line.slice(5).trim()) as Record<string, unknown>;
          toolProposals.push({
            name: String(parsed['name'] ?? ''),
            args: (parsed['args'] ?? {}) as Record<string, unknown>
          });
        } catch {
          /* ignore malformed tool line */
        }
      } else if (line.startsWith('SPEECH:')) speechParts.push(line.slice(7).trim());
      else if (line.trim()) speechParts.push(line.trim());
    }
    return {
      generationId,
      think,
      toolProposals,
      speech: speechParts.join(' ').trim() || undefined,
      rawResponse: text
    };
  }

  return { generationId, toolProposals: [], speech: text, rawResponse: text };
}

/**
 * OpenAI-compatible client with generation-ID stale-response discarding,
 * timeout, retry-with-reason, streaming, output normalization and no-LLM fallback.
 */
export class OpenAiCompatibleAdapter implements LlmAdapter {
  readonly id: string;
  readonly profile: EndpointProfile;
  private activeGenerationId: string | null = null;

  constructor(profile: EndpointProfile, private readonly logger?: LlmPromptLogger) {
    this.profile = profile;
    this.id = profile.id;
  }

  setActiveGenerationId(id: string): void {
    this.activeGenerationId = id;
  }

  private isStale(generationId: string): boolean {
    return Boolean(this.activeGenerationId && generationId !== this.activeGenerationId);
  }

  private log(record: PromptLogRecord): void {
    this.logger?.log(record);
  }

  private fallbackText(req: LlmCallRequest): string {
    return generateNoLlmReply({
      characterName: req.characterName,
      locationName: req.locationName,
      timeLabel: req.timeLabel,
      userInput: req.userInput
    });
  }

  private headers(req: LlmCallRequest): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (req.apiKey) headers['Authorization'] = `Bearer ${req.apiKey}`;
    return headers;
  }

  private endpointUrl(): string {
    return `${this.profile.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  }

  async complete(req: LlmCallRequest): Promise<LlmCallResult> {
    if (req.noLlmMode) {
      const text = this.fallbackText(req);
      this.log({
        generationId: req.generationId,
        endpointId: this.profile.id,
        model: this.profile.model,
        prompt: req.prompt,
        response: text,
        status: 'no_llm',
        atMs: Date.now()
      });
      return { status: 'ok', generationId: req.generationId, text };
    }

    const attempts = Math.max(1, this.profile.maxRetries + 1);
    let lastReason = 'Unknown failure';

    for (let attempt = 0; attempt < attempts; attempt++) {
      if (req.signal?.aborted || this.isStale(req.generationId)) {
        return { status: 'stale', generationId: req.generationId, text: '' };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.profile.timeoutMs);
      const onExternalAbort = (): void => controller.abort();
      req.signal?.addEventListener('abort', onExternalAbort, { once: true });

      const retrySuffix = attempt === 0 ? '' : `\n\nRetry reason: ${lastReason}`;
      try {
        const res = await fetch(this.endpointUrl(), {
          method: 'POST',
          headers: this.headers(req),
          signal: controller.signal,
          body: JSON.stringify({
            model: this.profile.model,
            messages: [{ role: 'user', content: `${req.prompt}${retrySuffix}` }]
          })
        });

        if (this.isStale(req.generationId)) {
          return { status: 'stale', generationId: req.generationId, text: '' };
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content?.trim();
        if (!content) throw new Error('Empty response content');

        this.log({
          generationId: req.generationId,
          endpointId: this.profile.id,
          model: this.profile.model,
          prompt: `${req.prompt}${retrySuffix}`,
          response: content,
          status: attempt > 0 ? `ok_after_${attempt}_retries` : 'ok',
          atMs: Date.now()
        });
        return { status: 'ok', generationId: req.generationId, text: content };
      } catch (error) {
        lastReason = error instanceof Error ? error.message : String(error);
        if (this.isStale(req.generationId)) {
          return { status: 'stale', generationId: req.generationId, text: '' };
        }
      } finally {
        clearTimeout(timer);
        req.signal?.removeEventListener('abort', onExternalAbort);
      }
    }

    const text = this.fallbackText(req);
    this.log({
      generationId: req.generationId,
      endpointId: this.profile.id,
      model: this.profile.model,
      prompt: req.prompt,
      response: text,
      status: 'fallback',
      atMs: Date.now(),
      error: `${lastReason} (after ${attempts} attempt(s))`
    });
    return {
      status: 'fallback',
      generationId: req.generationId,
      text,
      error: `${lastReason} (after ${attempts} attempt(s))`
    };
  }

  async runTurn(request: LlmTurnRequest, signal: AbortSignal): Promise<NormalizedAgentTurn> {
    const result = await this.complete({ ...request, signal });
    const protocol = request.fallbackProtocol ?? this.profile.fallbackProtocol;
    if (result.status === 'stale') {
      return { generationId: result.generationId, toolProposals: [], rawResponse: '' };
    }
    return normalizeAgentTurn(result.text, result.generationId, protocol);
  }

  async streamSpeech(
    request: LlmTurnRequest,
    onChunk: (text: string) => void,
    signal: AbortSignal
  ): Promise<string> {
    if (request.noLlmMode || this.profile.capabilities.streaming === 'unsupported') {
      const text = this.fallbackText(request);
      onChunk(text);
      return text;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.profile.timeoutMs);
    const onAbort = (): void => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    let accumulated = '';

    try {
      const res = await fetch(this.endpointUrl(), {
        method: 'POST',
        headers: this.headers(request),
        signal: controller.signal,
        body: JSON.stringify({
          model: this.profile.model,
          stream: true,
          messages: [{ role: 'user', content: request.prompt }]
        })
      });
      if (!res.ok || !res.body) throw new Error(`Streaming HTTP ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            accumulated += delta;
            onChunk(delta);
          }
        }
      }
      if (this.isStale(request.generationId)) return '';
      this.log({
        generationId: request.generationId,
        endpointId: this.profile.id,
        model: this.profile.model,
        prompt: request.prompt,
        response: accumulated,
        status: 'stream_ok',
        atMs: Date.now()
      });
      return accumulated;
    } catch (error) {
      if (this.isStale(request.generationId)) return '';
      const text = this.fallbackText(request);
      onChunk(text);
      this.log({
        generationId: request.generationId,
        endpointId: this.profile.id,
        model: this.profile.model,
        prompt: request.prompt,
        response: text,
        status: 'stream_fallback',
        atMs: Date.now(),
        error: error instanceof Error ? error.message : String(error)
      });
      return text;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }
}
