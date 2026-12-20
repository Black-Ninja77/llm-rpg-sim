export type InterruptionMode = 'continue' | 'force_finish' | 'abort' | 'merge';

export interface ToolDefinition {
  name: string;
  durationMinutes: number;
  interruptionModes: InterruptionMode[];
  /** Resource locks held while running (e.g., 'hands', 'location', 'voice', 'body'). */
  resourceLocks: string[];
  /** Tags describing concurrency compatibility. */
  tags: string[];
  /** Whether aborting partway leaves partial effects. */
  partialAbort: boolean;
}

export const CORE_TOOLS: readonly ToolDefinition[] = [
  { name: 'move', durationMinutes: 5, interruptionModes: ['abort', 'merge'], resourceLocks: ['location', 'body'], tags: ['travel'], partialAbort: false },
  { name: 'eat', durationMinutes: 20, interruptionModes: ['continue', 'force_finish', 'abort', 'merge'], resourceLocks: ['hands'], tags: ['self_care'], partialAbort: true },
  { name: 'bathe', durationMinutes: 25, interruptionModes: ['force_finish', 'abort'], resourceLocks: ['body', 'location'], tags: ['self_care'], partialAbort: true },
  { name: 'change_outfit', durationMinutes: 5, interruptionModes: ['force_finish', 'abort'], resourceLocks: ['hands'], tags: ['self_care'], partialAbort: false },
  { name: 'interact_object', durationMinutes: 5, interruptionModes: ['continue', 'abort', 'merge'], resourceLocks: ['hands'], tags: ['world'], partialAbort: false },
  { name: 'knock', durationMinutes: 1, interruptionModes: ['continue', 'abort'], resourceLocks: ['hands'], tags: ['world', 'social'], partialAbort: false },
  { name: 'move_within_room', durationMinutes: 1, interruptionModes: ['abort', 'merge'], resourceLocks: ['location'], tags: ['movement'], partialAbort: false },
  { name: 'do_here', durationMinutes: 1, interruptionModes: ['abort', 'merge'], resourceLocks: [], tags: ['world'], partialAbort: false },
  { name: 'use_item', durationMinutes: 3, interruptionModes: ['force_finish', 'abort'], resourceLocks: ['hands'], tags: ['item'], partialAbort: false },
  { name: 'give_item', durationMinutes: 1, interruptionModes: ['force_finish', 'abort'], resourceLocks: ['hands'], tags: ['item', 'social'], partialAbort: false },
  { name: 'take_item', durationMinutes: 1, interruptionModes: ['force_finish', 'abort'], resourceLocks: ['hands'], tags: ['item'], partialAbort: false },
  { name: 'talk', durationMinutes: 0, interruptionModes: ['continue', 'merge', 'abort'], resourceLocks: ['voice'], tags: ['social'], partialAbort: false },
  { name: 'make_appointment', durationMinutes: 1, interruptionModes: ['force_finish', 'abort'], resourceLocks: ['voice'], tags: ['social', 'schedule'], partialAbort: false },
  { name: 'wake', durationMinutes: 1, interruptionModes: ['force_finish'], resourceLocks: ['body'], tags: ['state'], partialAbort: false },
  { name: 'wakeful', durationMinutes: 1, interruptionModes: ['merge', 'abort'], resourceLocks: [], tags: ['state', 'social'], partialAbort: false },
  { name: 'decide_follow', durationMinutes: 1, interruptionModes: ['merge', 'abort'], resourceLocks: ['voice'], tags: ['social'], partialAbort: false },
  { name: 'end_conversation', durationMinutes: 0, interruptionModes: ['force_finish'], resourceLocks: [], tags: ['social'], partialAbort: false },
  { name: 'update_schedule', durationMinutes: 1, interruptionModes: ['force_finish'], resourceLocks: [], tags: ['schedule'], partialAbort: false },
  { name: 'sleep', durationMinutes: 480, interruptionModes: ['abort', 'continue'], resourceLocks: ['body', 'voice', 'hands', 'location'], tags: ['state'], partialAbort: true },
  { name: 'wait', durationMinutes: 10, interruptionModes: ['abort', 'merge', 'continue'], resourceLocks: [], tags: ['idle'], partialAbort: true }
];

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  constructor(initial: readonly ToolDefinition[] = CORE_TOOLS) {
    for (const tool of initial) {
      this.tools.set(tool.name, {
        ...tool,
        interruptionModes: [...tool.interruptionModes],
        resourceLocks: [...tool.resourceLocks],
        tags: [...tool.tags]
      });
    }
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  /**
   * Returns true if two tools can run concurrently without conflicting resource locks.
   */
  canRunConcurrently(toolA: string, toolB: string): boolean {
    const a = this.tools.get(toolA);
    const b = this.tools.get(toolB);
    if (!a || !b) return false;
    const locksA = new Set(a.resourceLocks);
    return b.resourceLocks.every((lock) => !locksA.has(lock));
  }
}
