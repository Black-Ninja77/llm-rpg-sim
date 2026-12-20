# Module Contracts & Interfaces

This document specifies the primary TypeScript interfaces each package should expose so agents implement compatible boundaries across tasks.

## `@rpg-sim/sim-core`

```ts
export type InterruptionMode = 'continue' | 'force_finish' | 'abort' | 'merge';

export type ResourceTag = 'hands' | 'body' | 'voice' | string;

export interface ToolDefinition<TArgs = unknown> {
  name: string;
  durationMinutes: number;
  interruptionModes: InterruptionMode[];
  concurrencyTags: ResourceTag[];
  /** Explicit resource locks (e.g. door ID, item ID, character hands). */
  getResourceLocks?: (args: TArgs, actorId: string) => Array<{ resource: string; mode: 'read' | 'write' }>;
  /** Validates proposal against current world state without mutating it. */
  validate: (ctx: SimulationReadContext, actorId: string, args: TArgs) => ValidationResult;
  /** Produces state mutations and emitted events for atomic commit. */
  apply: (ctx: SimulationReadContext, actorId: string, args: TArgs, txId: string) => ToolApplyResult;
  /** Optional partial effect when aborted mid-action. */
  abort?: (ctx: SimulationReadContext, actorId: string, args: TArgs, progress: number, txId: string) => ToolApplyResult;
}

export interface SimulationEngine {
  tick(realDeltaMs: number): TickResult;
  pause(): void;
  resume(): void;
  setSpeed(multiplier: 1 | 2 | 3 | 4): void;
  submitProposal(proposal: TurnProposal): TransactionResult;
  getSceneSnapshot(locationId: string, viewerCharacterId?: string): PerceptionFilteredScene;
  getObserverSnapshot(locationId: string): UnfilteredScene;
  invalidateGeneration(scope: 'all' | string): void;
  serializeState(): SerializedWorldState;
  restoreState(state: SerializedWorldState): void;
}
```

## `@rpg-sim/llm-adapters`

```ts
export type LlmTaskKind =
  | 'background'
  | 'userChat'
  | 'sleepCompaction'
  | 'narrator'
  | 'cardReview'
  | 'imagePrompt';

export interface NormalizedAgentTurn {
  generationId: string;
  think?: string; // private — never logged as witnessed event
  toolProposals: Array<{ name: string; args: Record<string, unknown> }>;
  speech?: string;
  usage?: { promptTokens: number; completionTokens: number; estimated: boolean };
  rawResponse: string;
}

export interface LlmAdapter {
  readonly id: string;
  readonly profile: EndpointProfile;
  runTurn(request: LlmTurnRequest, signal: AbortSignal): Promise<NormalizedAgentTurn>;
  streamSpeech?(request: SpeechStreamRequest, onChunk: (text: string) => void, signal: AbortSignal): Promise<string>;
}
```

### Prompt Cache Ordering Builder
```ts
export interface OrderedPromptSegments {
  /** 1. Rarely changes */
  characterCard: string;
  /** 2. Changes at sleep (monthly -> weekly -> daily) */
  memoryBanks: { monthly: string[]; weekly: string[]; daily: string[] };
  /** 3. Append-only during the day */
  todayVerbatimLog: string[];
  /** 4. Changes every call */
  volatileContext: {
    simTime: string;
    location: string;
    trackerJson: string;
    softReminders: string[];
    currentEvent: string;
  };
}
```

## `@rpg-sim/persistence`

```ts
export interface PersistenceStore {
  appendEvents(events: WorldEvent[]): void;
  searchEvents(query: { text: string; witnessId: string; locationId?: string; personId?: string; limit?: number }): WorldEvent[];
  saveSlot(meta: SaveMetadata, state: SerializedWorldState): string;
  loadSlot(saveId: string): SerializedWorldState;
  createBranch(fromSaveId: string, branchName: string): BranchMetadata;
  listBranches(): BranchMetadata[];
  writePromptLog(entry: PromptLogEntry): void;
  prunePromptLogs(olderThanRealMs: number): number;
}
```

## `@rpg-sim/card-importer`

```ts
export interface ImportedCardResult {
  card: CharacterCard;
  /** Preserves all unused original fields and lorebook verbatim. */
  rawOriginalCopy: Record<string, unknown>;
  extractedLorebook?: LorebookEntry[];
  warnings: Array<{
    code: 'USER_CONTROL_INSTRUCTION' | 'UNRESOLVED_MACRO' | 'MISSING_FIELD';
    message: string;
    excerpt?: string;
  }>;
}

export interface CardImporter {
  importJson(jsonText: string, options?: { userName?: string }): ImportedCardResult;
  importPng(pngBytes: Uint8Array, options?: { userName?: string }): ImportedCardResult;
}
```
