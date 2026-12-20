export interface UiLayoutPreferences {
  rosterVisible: boolean;
  drawerVisible: boolean;
  compactMode: boolean;
  panelWidths: {
    roster: number;
    drawer: number;
  };
  shortcuts: {
    togglePause: string;
    toggleSayDo: string;
  };
}

export const DEFAULT_UI_LAYOUT: UiLayoutPreferences = {
  rosterVisible: true,
  drawerVisible: true,
  compactMode: false,
  panelWidths: {
    roster: 240,
    drawer: 300
  },
  shortcuts: {
    togglePause: 'Space',
    toggleSayDo: 'Tab'
  }
};

export function parseUiLayoutPreferences(raw: string | null): UiLayoutPreferences {
  if (!raw) return structuredClone(DEFAULT_UI_LAYOUT);
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return structuredClone(DEFAULT_UI_LAYOUT);
    const input = value as Partial<UiLayoutPreferences>;
    const widths = input.panelWidths;
    const shortcuts = input.shortcuts;
    return {
      rosterVisible: typeof input.rosterVisible === 'boolean' ? input.rosterVisible : DEFAULT_UI_LAYOUT.rosterVisible,
      drawerVisible: typeof input.drawerVisible === 'boolean' ? input.drawerVisible : DEFAULT_UI_LAYOUT.drawerVisible,
      compactMode: typeof input.compactMode === 'boolean' ? input.compactMode : DEFAULT_UI_LAYOUT.compactMode,
      panelWidths: {
        roster: typeof widths?.roster === 'number' && Number.isFinite(widths.roster) ? Math.min(420, Math.max(160, widths.roster)) : DEFAULT_UI_LAYOUT.panelWidths.roster,
        drawer: typeof widths?.drawer === 'number' && Number.isFinite(widths.drawer) ? Math.min(480, Math.max(200, widths.drawer)) : DEFAULT_UI_LAYOUT.panelWidths.drawer
      },
      shortcuts: {
        togglePause: typeof shortcuts?.togglePause === 'string' ? shortcuts.togglePause : DEFAULT_UI_LAYOUT.shortcuts.togglePause,
        toggleSayDo: typeof shortcuts?.toggleSayDo === 'string' ? shortcuts.toggleSayDo : DEFAULT_UI_LAYOUT.shortcuts.toggleSayDo
      }
    };
  } catch {
    return structuredClone(DEFAULT_UI_LAYOUT);
  }
}

export function serializeUiLayoutPreferences(preferences: UiLayoutPreferences): string {
  return JSON.stringify(preferences);
}
