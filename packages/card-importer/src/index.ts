export const CARD_IMPORTER_VERSION = '0.2.0';

export type CardImportWarningCode = 'USER_CONTROL_INSTRUCTION' | 'UNRESOLVED_MACRO' | 'MISSING_FIELD';

export interface CardImportWarning {
  code: CardImportWarningCode;
  field: string;
  message: string;
  excerpt?: string;
}

export type DiffChangeType = 'added' | 'changed' | 'removed';

export interface CardDiffEntry {
  field: string;
  change: DiffChangeType;
  from?: string;
  to?: string;
}

export interface ImportedCharacterCard {
  /** Unique identifier for this card instance (assigned by the library). */
  id: string;
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMes: string;
  mesExample: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  tags: string[];
  appearanceTags: string[];
  homeLocationId: string;
  scheduleHints: string;
  referenceImage?: string;
  lorebookEntries: Array<{ keys: string[]; content: string; enabled: boolean }>;
  warnings: CardImportWarning[];
  /** Backward-compatible list for callers that only show user-control warnings. */
  userControlWarnings: string[];
  /** Unmodified hidden copy preserving all original fields and lorebook metadata. */
  originalCopy: Record<string, unknown>;
}

const USER_CONTROL_PATTERNS = [
  /describe how\s+\{\{user\}\}/i,
  /speak for\s+\{\{user\}\}/i,
  /control\s+\{\{user\}\}/i,
  /\{\{user\}\}\s+(feels|decides|says|walks|thinks|acts)/i,
  /you\s+(feel|decide|say|think|act)\s+for\s+(the\s+)?user/i
];

export function resolveCardMacros(text: string, userName: string, charName: string): string {
  return text.replace(/\{\{char\}\}/gi, charName).replace(/\{\{user\}\}/gi, userName);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function stringField(data: Record<string, unknown>, key: string): string {
  return typeof data[key] === 'string' ? data[key] as string : '';
}

/** Imports a SillyTavern V2 JSON card, preserving source data and reporting review warnings. */
export function importSillyTavernCard(raw: Record<string, unknown>, options?: { userName?: string }): ImportedCharacterCard {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Card JSON must be an object.');
  const data = asRecord(raw['data']) ?? raw;
  const name = stringField(data, 'name').trim() || 'Unnamed';
  const userName = options?.userName ?? 'Player';
  const warnings: CardImportWarning[] = [];
  const fields = ['name', 'description', 'personality', 'scenario', 'first_mes'];
  for (const field of fields) if (!stringField(data, field).trim()) warnings.push({ code: 'MISSING_FIELD', field, message: `Card field "${field}" is empty or missing.` });

  const textFields = ['creator_notes', 'system_prompt', 'post_history_instructions', 'scenario', 'description', 'personality', 'first_mes', 'mes_example'];
  for (const field of textFields) {
    const source = stringField(data, field);
    if (USER_CONTROL_PATTERNS.some((pattern) => pattern.test(source))) {
      warnings.push({ code: 'USER_CONTROL_INSTRUCTION', field, message: `Potential user-controlling instruction found in "${field}".`, excerpt: source.slice(0, 180) });
    }
    const resolved = resolveCardMacros(source, userName, name);
    if (/\{\{[^{}]+\}\}/.test(resolved)) warnings.push({ code: 'UNRESOLVED_MACRO', field, message: `Unresolved macro remains in "${field}".`, excerpt: resolved.slice(0, 180) });
  }

  const book = asRecord(data['character_book']);
  const entries = Array.isArray(book?.['entries']) ? book['entries'] : [];
  const lorebookEntries = entries.map((value) => {
    const entry = asRecord(value) ?? {};
    const content = resolveCardMacros(stringField(entry, 'content'), userName, name);
    if (/\{\{[^{}]+\}\}/.test(content)) warnings.push({ code: 'UNRESOLVED_MACRO', field: 'character_book.entries', message: 'Unresolved macro remains in a lorebook entry.', excerpt: content.slice(0, 180) });
    return { keys: Array.isArray(entry['keys']) ? entry['keys'].map(String) : [], content, enabled: entry['enabled'] !== false };
  });
  const extensions = asRecord(data['extensions']) ?? {};
  const avatar = typeof data['avatar'] === 'string' ? data['avatar'] : undefined;
  const rawAppearance = extensions['appearance_tags'];
  const appearanceTags = Array.isArray(rawAppearance) ? rawAppearance.map(String) : Array.isArray(data['tags']) ? data['tags'].map(String) : [];
  const userControlWarnings = warnings.filter((warning) => warning.code === 'USER_CONTROL_INSTRUCTION').map((warning) => warning.message);

  return {
    id: crypto.randomUUID(),
    name,
    description: resolveCardMacros(stringField(data, 'description'), userName, name),
    personality: resolveCardMacros(stringField(data, 'personality'), userName, name),
    scenario: resolveCardMacros(stringField(data, 'scenario'), userName, name),
    firstMes: resolveCardMacros(stringField(data, 'first_mes'), userName, name),
    mesExample: resolveCardMacros(stringField(data, 'mes_example'), userName, name),
    systemPrompt: resolveCardMacros(stringField(data, 'system_prompt'), userName, name),
    postHistoryInstructions: resolveCardMacros(stringField(data, 'post_history_instructions'), userName, name),
    tags: Array.isArray(data['tags']) ? data['tags'].map(String) : [],
    appearanceTags,
    homeLocationId: stringField(data, 'homeLocationId') || stringField(extensions, 'home_location_id'),
    scheduleHints: stringField(data, 'scheduleHints') || stringField(extensions, 'schedule_hints'),
    ...(avatar ? { referenceImage: avatar } : {}),
    lorebookEntries,
    warnings,
    userControlWarnings,
    originalCopy: structuredClone(raw)
  };
}

/** Reads the standard SillyTavern PNG tEXt `chara` chunk (base64 encoded JSON). */
export async function importSillyTavernPng(bytes: Uint8Array, options?: { userName?: string }): Promise<ImportedCharacterCard> {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 8 || signature.some((value, index) => bytes[index] !== value)) throw new Error('File is not a valid PNG.');
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const end = dataStart + length;
    if (end + 4 > bytes.length) throw new Error('PNG contains a truncated chunk.');
    const type = new TextDecoder('ascii').decode(bytes.subarray(typeStart, typeStart + 4));
    if (type === 'tEXt') {
      const payload = bytes.subarray(dataStart, end);
      const separator = payload.indexOf(0);
      if (separator >= 0) {
        const keyword = new TextDecoder('latin1').decode(payload.subarray(0, separator));
        if (keyword.toLowerCase() === 'chara') {
          const encoded = new TextDecoder('latin1').decode(payload.subarray(separator + 1)).trim();
          let decoded: string;
          try { decoded = new TextDecoder().decode(Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))); }
          catch { throw new Error('PNG chara metadata is not valid base64.'); }
          let json: unknown;
          try { json = JSON.parse(decoded); }
          catch { throw new Error('PNG chara metadata does not contain valid JSON.'); }
          const record = asRecord(json);
          if (!record) throw new Error('PNG chara metadata must contain a JSON object.');
          return importSillyTavernCard(record, options);
        }
      }
    }
    if (type === 'zTXt') {
      const payload = bytes.subarray(dataStart, end);
      const separator = payload.indexOf(0);
      if (separator >= 0) {
        const keyword = new TextDecoder('latin1').decode(payload.subarray(0, separator));
        if (keyword.toLowerCase() === 'chara') {
          const compressionMethod = payload[separator + 1];
          if (compressionMethod !== 0) {
            offset = end + 4;
            continue;
          }
          const compressed = payload.subarray(separator + 2);
          let decompressed: Uint8Array;
          try { decompressed = await decompressZlib(compressed); }
          catch {
            offset = end + 4;
            continue;
          }
          let json: unknown;
          try { json = JSON.parse(new TextDecoder().decode(decompressed)); }
          catch { throw new Error('PNG chara metadata (zTXt) does not contain valid JSON.'); }
          const record = asRecord(json);
          if (!record) throw new Error('PNG chara metadata (zTXt) must contain a JSON object.');
          return importSillyTavernCard(record, options);
        }
      }
    }
    offset = end + 4;
    if (type === 'IEND') break;
  }
  throw new Error('PNG does not contain a SillyTavern "chara" metadata chunk.');
}

/** Decompress zlib data using the browser's DecompressionStream API. */
function decompressZlib(data: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    if (typeof DecompressionStream === 'undefined') {
      reject(new Error('zTXt decompression requires DecompressionStream'));
      return;
    }
    const ds = new DecompressionStream('deflate-raw');
    const reader = ds.readable.getReader();
    const writer = ds.writable.getWriter();
    const chunks: Uint8Array[] = [];
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    writer.write(buffer).then(() => writer.close()).catch(reject);
    function readChunk(): Promise<void> {
      return reader.read().then(({ done, value }) => {
        if (done) {
          const total = chunks.reduce((a, b) => a + b.length, 0) + (value?.length ?? 0);
          const result = new Uint8Array(total);
          let pos = 0;
          for (const chunk of chunks) { result.set(chunk, pos); pos += chunk.length; }
          if (value) { result.set(value, pos); }
          resolve(result);
          return;
        }
        chunks.push(value);
        return readChunk();
      }).catch(reject);
    }
    readChunk().catch(reject);
  });
}

/** Compares two character cards and returns a list of field-level differences. */
export function diffCards(a: ImportedCharacterCard, b: ImportedCharacterCard): CardDiffEntry[] {
  const fields: Array<keyof ImportedCharacterCard> = [
    'name', 'description', 'personality', 'scenario', 'firstMes',
    'mesExample', 'systemPrompt', 'postHistoryInstructions',
    'tags', 'appearanceTags', 'homeLocationId', 'scheduleHints',
    'lorebookEntries'
  ];
  const diffs: CardDiffEntry[] = [];
  for (const field of fields) {
    const valA = a[field];
    const valB = b[field];
    const strA = typeof valA === 'string' ? valA : JSON.stringify(valA);
    const strB = typeof valB === 'string' ? valB : JSON.stringify(valB);
    if (strA !== strB) {
      diffs.push({ field: String(field), change: strA === '' ? 'added' : strB === '' ? 'removed' : 'changed', from: strA, to: strB });
    }
  }
  return diffs;
}
