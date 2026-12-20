export interface PromptParts {
  /** 1. Most stable: character card & system instructions */
  characterCard: string;
  /** 2. Memory banks ordered monthly -> weekly -> daily */
  memoryBanks: {
    monthly?: string;
    weekly?: string;
    daily?: string;
  };
  /** 3. Today's verbatim log */
  todayVerbatimLog: string;
  /** 4. Most volatile: time, location, tracker JSON, soft reminders, current event */
  volatileContext: {
    timeLabel: string;
    locationLabel: string;
    trackerJson: string;
    softReminders?: string[];
    currentEvent: string;
  };
}

export interface BuiltPrompt {
  sections: Array<{ key: string; content: string }>;
  fullText: string;
  estimatedTokens: number;
}

/**
 * Builds prompts strictly from most stable to most volatile for optimal KV/prompt caching:
 * (1) Character card -> (2) Memory banks -> (3) Today's verbatim log -> (4) Volatile state/event
 */
export function buildCacheOrderedPrompt(parts: PromptParts): BuiltPrompt {
  const sections: Array<{ key: string; content: string }> = [
    { key: 'character_card', content: parts.characterCard }
  ];

  const banks = [
    parts.memoryBanks.monthly ? `[Monthly Memory]\n${parts.memoryBanks.monthly}` : '',
    parts.memoryBanks.weekly ? `[Weekly Memory]\n${parts.memoryBanks.weekly}` : '',
    parts.memoryBanks.daily ? `[Daily Memory]\n${parts.memoryBanks.daily}` : ''
  ].filter(Boolean);
  if (banks.length > 0) {
    sections.push({ key: 'memory_banks', content: banks.join('\n\n') });
  }

  if (parts.todayVerbatimLog.trim().length > 0) {
    sections.push({ key: 'today_log', content: `[Today's Log]\n${parts.todayVerbatimLog}` });
  }

  const reminders = parts.volatileContext.softReminders?.length
    ? `\nReminders: ${parts.volatileContext.softReminders.join('; ')}`
    : '';
  sections.push({
    key: 'volatile_state',
    content: [
      `Time: ${parts.volatileContext.timeLabel}`,
      `Location: ${parts.volatileContext.locationLabel}`,
      `Tracker: ${parts.volatileContext.trackerJson}${reminders}`,
      `Current Event: ${parts.volatileContext.currentEvent}`
    ].join('\n')
  });

  const fullText = sections.map((s) => s.content).join('\n\n---\n\n');
  return {
    sections,
    fullText,
    estimatedTokens: Math.ceil(fullText.length / 4)
  };
}
