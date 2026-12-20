export interface MockLlmRequest {
  characterId: string;
  prompt: string;
  simMinutes: number;
}

export interface MockLlmResponse {
  text: string;
  toolProposal?: {
    tool: string;
    args: Record<string, unknown>;
  };
  usage: {
    promptTokens: number;
    completionTokens: number;
  };
}

export type MockResponseHandler = (req: MockLlmRequest) => MockLlmResponse;

/**
 * Deterministic Mock LLM for zero-network, reproducible unit & integration tests.
 */
export class MockLlmClient {
  private readonly handlers = new Map<string, MockResponseHandler>();
  private callCount = 0;

  registerHandler(characterId: string, handler: MockResponseHandler): void {
    this.handlers.set(characterId, handler);
  }

  getCallCount(): number {
    return this.callCount;
  }

  async generate(req: MockLlmRequest): Promise<MockLlmResponse> {
    this.callCount += 1;
    const handler = this.handlers.get(req.characterId);
    if (handler) {
      return handler(req);
    }
    return {
      text: `[Mock ${req.characterId}] Acknowledged at t=${req.simMinutes}.`,
      usage: { promptTokens: Math.ceil(req.prompt.length / 4), completionTokens: 10 }
    };
  }
}
