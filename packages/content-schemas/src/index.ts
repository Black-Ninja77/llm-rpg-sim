import { z } from 'zod';
import { parse as parseYaml } from 'yaml';

export const DateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export const TimeStringSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');

export const CapabilityStateSchema = z.enum(['untested', 'supported', 'unsupported']);

export const EndpointProfileSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    baseUrl: z.string().min(1),
    model: z.string().min(1),
    maxConcurrentRequests: z.number().int().min(1).default(2),
    timeoutMs: z.number().int().min(1000).default(30000),
    maxRetries: z.number().int().min(0).default(2),
    capabilities: z
      .object({
        toolCalling: CapabilityStateSchema,
        parallelToolCalls: CapabilityStateSchema,
        streaming: CapabilityStateSchema,
        structuredOutput: CapabilityStateSchema,
        cancellation: CapabilityStateSchema,
        usageReporting: CapabilityStateSchema,
        multimodal: CapabilityStateSchema
      })
      .catchall(CapabilityStateSchema),
    fallbackProtocol: z.enum(['none', 'schema_json', 'delimited_text'])
  })
  .strict();

export type EndpointProfile = z.infer<typeof EndpointProfileSchema>;

export const AppointmentSchema = z
  .object({
    id: z.string().min(1),
    date: DateStringSchema,
    time: TimeStringSchema,
    locationId: z.string().min(1),
    participantIds: z.array(z.string().min(1)).min(1),
    note: z.string(),
    priority: z.number().int().min(1).max(5).default(3),
    status: z.enum(['scheduled', 'completed', 'missed', 'cancelled'])
  })
  .strict();

export type Appointment = z.infer<typeof AppointmentSchema>;

export const ScheduleItemSchema = z
  .object({
    time: TimeStringSchema,
    location: z.string().min(1),
    activity: z
      .object({
        tool: z.string().min(1),
        args: z.record(z.string(), z.unknown()).default({})
      })
      .strict(),
    note: z.string().optional()
  })
  .strict();

export type ScheduleItem = z.infer<typeof ScheduleItemSchema>;

export const DailyScheduleSchema = z
  .object({
    day: DateStringSchema,
    characterId: z.string().min(1).optional(),
    items: z.array(ScheduleItemSchema)
  })
  .strict();

export type DailySchedule = z.infer<typeof DailyScheduleSchema>;

export const RelationshipStateSchema = z
  .object({
    summary: z.string(),
    tags: z.array(z.string())
  })
  .strict();

export const MotivationsSchema = z
  .object({
    goals: z.array(z.string()).optional(),
    priorities: z.array(z.string()).optional(),
    commitments: z.array(z.string()).optional(),
    avoidances: z.array(z.string()).optional(),
    intentions: z.array(z.string()).optional(),
    aspirations: z.array(z.string()).optional()
  })
  .strict();

export const InventoryItemSchema = z.object({
  itemId: z.string().min(1),
  quantity: z.number().int().min(1),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const InTransitStateSchema = z.object({
  fromLocationId: z.string().min(1),
  toLocationId: z.string().min(1),
  departureSimMinutes: z.number(),
  arrivalSimMinutes: z.number()
});

export const CharacterTrackerSchema = z
  .object({
    characterId: z.string().min(1),
    version: z.number().int().min(0),
    locationId: z.string().min(1),
    inTransit: InTransitStateSchema.nullable().optional(),
    outfit: z.string(),
    inventory: z.array(InventoryItemSchema),
    keys: z.array(z.string()),
    status: z.enum(['awake', 'asleep', 'busy', 'wakeful', 'following', 'in_transit']),
    followingTargetId: z.string().nullable().optional(),
    relationships: z.record(z.string(), RelationshipStateSchema),
    motivations: MotivationsSchema.optional(),
    dailyRewriteCount: z.number().int().min(0).default(0),
    scheduleOverrides: z.array(z.record(z.string(), z.unknown())).default([]),
    lastSleepSummarizedAt: z.number().nullable().optional()
  })
  .strict();

export type CharacterTracker = z.infer<typeof CharacterTrackerSchema>;

export const LockScheduleEntrySchema = z.object({
  startTime: TimeStringSchema,
  endTime: TimeStringSchema,
  isLocked: z.boolean()
});

export const LockStateSchema = z.object({
  isLocked: z.boolean(),
  allowedKeyIds: z.array(z.string()),
  schedule: z.array(LockScheduleEntrySchema).optional()
});

export const DoorSchema = z
  .object({
    id: z.string().min(1).optional(),
    toLocationId: z.string().min(1).optional(),
    wall: z.enum(['north', 'south', 'east', 'west']).optional(),
    position: z.number().min(0).max(1).optional(),
    label: z.string().optional()
  })
  .passthrough();

export const WorldObjectSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    state: z.string().optional(),
    position: z
      .object({
        x: z.number(),
        y: z.number()
      })
      .optional()
  })
  .passthrough();

export const LocationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  shortDescription: z.string().optional(),
  access: z.enum(['public', 'private']),
  gridPosition: z.object({ x: z.number(), y: z.number() }).optional(),
  roomOutline: z.object({ width: z.number(), height: z.number() }).optional(),
  doors: z.array(DoorSchema).optional(),
  populationSchedule: z.array(z.number().int().min(0).max(10)).length(24),
  lock: LockStateSchema,
  objects: z.array(WorldObjectSchema)
});

export type LocationDef = z.infer<typeof LocationSchema>;

export const ConnectionTypeSchema = z.enum([
  'interior',
  'building',
  'outdoor',
  'long_distance',
  'special'
]);

export const ConnectionSchema = z.object({
  id: z.string().min(1),
  fromLocationId: z.string().min(1),
  toLocationId: z.string().min(1),
  bidirectional: z.boolean(),
  type: ConnectionTypeSchema,
  travelMinutes: z.number().int().min(1)
});

export type ConnectionDef = z.infer<typeof ConnectionSchema>;

export const LorebookEntrySchema = z
  .object({
    id: z.string().min(1),
    title: z.string().optional(),
    content: z.string(),
    category: z.enum(['world', 'location', 'character']).optional(),
    keywords: z.array(z.string()).default([]),
    aliases: z.array(z.string()).optional(),
    exclusions: z.array(z.string()).optional(),
    accessTags: z.array(z.string()).optional(),
    classified: z.boolean().optional()
  })
  .passthrough();

export type LorebookEntry = z.infer<typeof LorebookEntrySchema>;

export const WorldSettingsSchema = z.object({
  softLagMinutes: z.number().min(1),
  criticalLagMinutes: z.number().min(1),
  baseSpeed: z.number().min(1),
  autoPauseOnInput: z.boolean(),
  softRemindersEnabled: z.boolean(),
  autosaveRealHours: z.number().min(0.1).optional(),
  dailyAutosaveHour: z.number().int().min(0).max(23).optional(),
  maxWakefulPerLocation: z.number().int().min(1).optional(),
  sleepSummarizationCooldownHours: z.number().min(1).optional()
});

export const WorldPackageSchema = z.object({
  formatVersion: z.string().min(1),
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  revision: z.number().int().min(1),
  settings: WorldSettingsSchema,
  locations: z.array(LocationSchema).min(1),
  connections: z.array(ConnectionSchema),
  items: z.array(z.record(z.string(), z.unknown())),
  characters: z.array(z.record(z.string(), z.unknown())),
  worldNpcs: z.array(z.record(z.string(), z.unknown())).optional(),
  lorebook: z.array(LorebookEntrySchema).optional(),
  weeklySchedules: z.record(z.string(), z.array(z.string())).optional(),
  memoryBanks: z.record(z.string(), z.object({ daily: z.string().optional(), weekly: z.string().optional(), monthly: z.string().optional() }).strict()).optional()
});

export type WorldPackage = z.infer<typeof WorldPackageSchema>;

export function parseWorldPackage(input: unknown): WorldPackage {
  return WorldPackageSchema.parse(input);
}

export function parseSchedule(input: unknown): DailySchedule {
  return DailyScheduleSchema.parse(input);
}

export function parseScheduleYaml(yamlText: string): DailySchedule {
  const raw: unknown = parseYaml(yamlText);
  return DailyScheduleSchema.parse(raw);
}

export function parseCharacterTracker(input: unknown): CharacterTracker {
  return CharacterTrackerSchema.parse(input);
}

export function parseAppointment(input: unknown): Appointment {
  return AppointmentSchema.parse(input);
}

export function parseEndpointProfile(input: unknown): EndpointProfile {
  return EndpointProfileSchema.parse(input);
}

export * from './package-io.js';
