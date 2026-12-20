import { parseWorldPackage, type WorldPackage } from './index.js';

export interface ShareablePreset {
  formatVersion: string;
  name: string;
  modelAssignments: Record<string, string>;
  baseSpeed: number;
  autoPauseOnInput: boolean;
}

export function exportWorldPackageJson(world: WorldPackage): string {
  return JSON.stringify(parseWorldPackage(world), null, 2);
}

export function importWorldPackageJson(jsonText: string): WorldPackage {
  return parseWorldPackage(JSON.parse(jsonText));
}

export function exportPresetJson(preset: ShareablePreset): string {
  return JSON.stringify(preset, null, 2);
}

export function importPresetJson(jsonText: string): ShareablePreset {
  const parsed = JSON.parse(jsonText) as Partial<ShareablePreset>;
  if (!parsed.formatVersion || !parsed.name) {
    throw new Error('Invalid preset: missing formatVersion or name.');
  }
  return parsed as ShareablePreset;
}
