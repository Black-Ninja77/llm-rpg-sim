import { describe, expect, it } from 'vitest';
import { DEFAULT_UI_LAYOUT, parseUiLayoutPreferences, serializeUiLayoutPreferences } from './layout-persistence.js';

describe('UI layout preferences', () => {
  it('round trips panel and compact preferences', () => {
    const preferences = { ...DEFAULT_UI_LAYOUT, rosterVisible: false, compactMode: true, panelWidths: { roster: 320, drawer: 360 } };
    expect(parseUiLayoutPreferences(serializeUiLayoutPreferences(preferences))).toEqual(preferences);
  });

  it('falls back safely and clamps invalid widths', () => {
    expect(parseUiLayoutPreferences('{')).toEqual(DEFAULT_UI_LAYOUT);
    expect(parseUiLayoutPreferences(JSON.stringify({ panelWidths: { roster: 9999, drawer: 20 } })).panelWidths).toEqual({ roster: 420, drawer: 200 });
  });
});
