import type { ImportedCharacterCard } from '@rpg-sim/card-importer';

/**
 * Section Editor UI component — allows editing individual card sections
 * with live preview and save functionality.
 * Follows the vanilla DOM pattern used throughout `packages/app`.
 */

export type CardSectionKey = 'description' | 'personality' | 'scenario' | 'firstMes' | 'mesExample' | 'systemPrompt' | 'postHistoryInstructions' | 'creatorNotes';

export interface CardSection {
  key: CardSectionKey;
  label: string;
  value: string;
  placeholder?: string;
}

export interface CardEditorState {
  card: ImportedCharacterCard;
  sections: CardSection[];
  onSave: (card: ImportedCharacterCard) => void;
}

let state: CardEditorState = {
  card: {
    id: '',
    name: '',
    description: '',
    personality: '',
    scenario: '',
    firstMes: '',
    mesExample: '',
    systemPrompt: '',
    postHistoryInstructions: '',
    tags: [],
    appearanceTags: [],
    homeLocationId: '',
    scheduleHints: '',
    lorebookEntries: [],
    warnings: [],
    userControlWarnings: [],
    originalCopy: {}
  },
  sections: [],
  onSave: () => {}
};

/** Initialize the section editor with a card. */
export function initCardEditor(
  container: HTMLElement,
  card: ImportedCharacterCard,
  onSaveCallback: (card: ImportedCharacterCard) => void
): void {
  state = {
    card,
    sections: buildSections(card),
    onSave: onSaveCallback
  };
  render(container);
}

/** Build the list of editable sections from a card. */
export function buildSections(card: ImportedCharacterCard): CardSection[] {
  return [
    { key: 'description', label: 'Description', value: card.description, placeholder: 'General description of the character...' },
    { key: 'personality', label: 'Personality', value: card.personality, placeholder: 'Personality traits and behaviors...' },
    { key: 'scenario', label: 'Scenario', value: card.scenario, placeholder: 'Scenario and context for interactions...' },
    { key: 'firstMes', label: 'First Message', value: card.firstMes, placeholder: 'The first message the character sends...' },
    { key: 'mesExample', label: 'Message Examples', value: card.mesExample, placeholder: 'Example dialogue format...' },
    { key: 'systemPrompt', label: 'System Prompt', value: card.systemPrompt, placeholder: 'System-level instructions...' },
    { key: 'postHistoryInstructions', label: 'Post-History Instructions', value: card.postHistoryInstructions, placeholder: 'Instructions for post-history behavior...' },
    { key: 'creatorNotes', label: 'Creator Notes', value: typeof (card.originalCopy['data'] as Record<string, unknown>)?.creator_notes === 'string' ? (card.originalCopy['data'] as Record<string, unknown>)?.creator_notes as string : '', placeholder: 'Creator notes (from original card)...' }
  ];
}

/** Update a section value and trigger save. */
export function updateSection(key: CardSectionKey, value: string): void {
  const section = state.sections.find((s) => s.key === key);
  if (section) section.value = value;

  // Update the card
  const card = { ...state.card };
  (card as Record<string, unknown>)[key] = value;
  state.card = card;
  state.onSave(card);
}

/** Get the current card state. */
export function getCardState(): ImportedCharacterCard {
  return { ...state.card };
}

function render(container: HTMLElement): void {
  container.innerHTML = '';

  // Header
  const header = document.createElement('div');
  header.style.cssText = 'padding:8px 12px;border-bottom:1px solid #333;background:#1a1a2e;display:flex;justify-content:space-between;align-items:center;';
  header.innerHTML = `
    <strong style="color:#e0e0ff;">✏️ Editor — ${state.card.name}</strong>
    <button id="editor-save-btn" style="padding:4px 12px;background:#4a4;color:#fff;border:none;border-radius:4px;cursor:pointer;">💾 Save</button>
  `;
  container.appendChild(header);

  // Save button handler
  header.querySelector('#editor-save-btn')?.addEventListener('click', () => {
    state.onSave(state.card);
    const btn = header.querySelector('#editor-save-btn') as HTMLElement | null;
    if (btn) {
      btn.textContent = '✓ Saved!';
      btn.style.background = '#2a2';
      setTimeout(() => { btn.textContent = '💾 Save'; btn.style.background = '#4a4'; }, 1500);
    }
  });

  // Sections container
  const sectionsContainer = document.createElement('div');
  sectionsContainer.style.cssText = 'max-height:400px;overflow-y:auto;';

  for (const section of state.sections) {
    const sectionEl = document.createElement('div');
    sectionEl.style.cssText = 'border-bottom:1px solid #222;';

    // Section header
    const sectionHeader = document.createElement('div');
    sectionHeader.style.cssText = 'padding:6px 12px;background:#15152a;cursor:pointer;display:flex;justify-content:space-between;align-items:center;';
    sectionHeader.innerHTML = `<span style="color:#c0c0ff;font-size:13px;font-weight:bold;">${section.label}</span><span style="color:#666;font-size:11px;">${section.value.length} chars</span>`;

    // Textarea
    const textarea = document.createElement('textarea');
    textarea.style.cssText = 'width:100%;min-height:80px;padding:8px 12px;background:#0d0d1a;color:#e0e0ff;border:none;border-top:1px solid #222;font-family:inherit;font-size:13px;resize:vertical;box-sizing:border-box;';
    textarea.placeholder = section.placeholder || '';
    textarea.value = section.value;

    // Character count
    const charCount = document.createElement('div');
    charCount.style.cssText = 'padding:2px 12px;font-size:10px;color:#666;text-align:right;';
    charCount.textContent = `${section.value.length} characters`;

    // Expand/collapse
    let expanded = false;
    sectionHeader.addEventListener('click', () => {
      expanded = !expanded;
      textarea.style.display = expanded ? 'block' : 'none';
      charCount.style.display = expanded ? 'block' : 'none';
      sectionHeader.style.background = expanded ? '#1a1a3e' : '#15152a';
    });

    // Live update
    textarea.addEventListener('input', () => {
      updateSection(section.key, textarea.value);
      charCount.textContent = `${textarea.value.length} characters`;
      sectionHeader.querySelector('span:last-child')!.textContent = `${textarea.value.length} chars`;
    });

    sectionEl.appendChild(sectionHeader);
    sectionEl.appendChild(textarea);
    sectionEl.appendChild(charCount);
    sectionsContainer.appendChild(sectionEl);
  }

  container.appendChild(sectionsContainer);

  // Lorebook section
  const lorebookEl = document.createElement('div');
  lorebookEl.style.cssText = 'border-top:1px solid #333;';
  const lorebookHeader = document.createElement('div');
  lorebookHeader.style.cssText = 'padding:8px 12px;background:#1a1a2e;cursor:pointer;display:flex;justify-content:space-between;align-items:center;';
  lorebookHeader.innerHTML = `<span style="color:#c0c0ff;font-size:13px;font-weight:bold;">📖 Lorebook (${state.card.lorebookEntries.length} entries)</span>`;

  const lorebookList = document.createElement('div');
  lorebookList.style.cssText = 'display:none;padding:8px 12px;max-height:200px;overflow-y:auto;';

  for (const entry of state.card.lorebookEntries) {
    const entryEl = document.createElement('div');
    entryEl.style.cssText = 'padding:6px;margin:4px 0;background:#0d0d1a;border-radius:4px;border-left:3px solid #4a4;';
    entryEl.innerHTML = `
      <div style="font-size:11px;color:#888;">Keys: ${entry.keys.length ? entry.keys.join(', ') : '(none)'}</div>
      <div style="font-size:12px;color:#e0e0ff;margin-top:4px;">${entry.content.slice(0, 200)}${entry.content.length > 200 ? '...' : ''}</div>
      <div style="font-size:10px;color:${entry.enabled ? '#4a4' : '#f66'};">${entry.enabled ? 'Enabled' : 'Disabled'}</div>
    `;
    lorebookList.appendChild(entryEl);
  }

  lorebookHeader.addEventListener('click', () => {
    const visible = lorebookList.style.display !== 'none';
    lorebookList.style.display = visible ? 'none' : 'block';
  });

  lorebookEl.appendChild(lorebookHeader);
  lorebookEl.appendChild(lorebookList);
  container.appendChild(lorebookEl);

  // Warnings section
  if (state.card.warnings.length > 0) {
    const warningsEl = document.createElement('div');
    warningsEl.style.cssText = 'border-top:1px solid #333;padding:8px 12px;';
    const warningsHeader = document.createElement('div');
    warningsHeader.style.cssText = 'cursor:pointer;display:flex;justify-content:space-between;align-items:center;color:#fa0;font-size:13px;font-weight:bold;';
    warningsHeader.textContent = `⚠ Warnings (${state.card.warnings.length})`;

    const warningsList = document.createElement('div');
    warningsList.style.cssText = 'display:none;margin-top:8px;';

    for (const warning of state.card.warnings) {
      const wEl = document.createElement('div');
      wEl.style.cssText = 'padding:6px;margin:4px 0;background:#221100;border-radius:4px;border-left:3px solid #fa0;';
      wEl.innerHTML = `
        <div style="font-size:12px;color:#e0e0ff;"><strong>${warning.code}</strong> in "${warning.field}"</div>
        <div style="font-size:11px;color:#ccc;margin-top:2px;">${warning.message}</div>
        ${warning.excerpt ? `<div style="font-size:10px;color:#888;margin-top:4px;font-style:italic;">"${warning.excerpt.slice(0, 100)}..."</div>` : ''}
      `;
      warningsList.appendChild(wEl);
    }

    warningsHeader.addEventListener('click', () => {
      const visible = warningsList.style.display !== 'none';
      warningsList.style.display = visible ? 'none' : 'block';
    });

    warningsEl.appendChild(warningsHeader);
    warningsEl.appendChild(warningsList);
    container.appendChild(warningsEl);
  }

  // Original copy toggle
  const origEl = document.createElement('div');
  origEl.style.cssText = 'border-top:1px solid #333;padding:8px 12px;';
  const origHeader = document.createElement('div');
  origHeader.style.cssText = 'cursor:pointer;display:flex;justify-content:space-between;align-items:center;color:#888;font-size:12px;';
  origHeader.textContent = '📄 Original Card Copy (hidden)';

  const origPreview = document.createElement('div');
  origPreview.style.cssText = 'display:none;margin-top:8px;padding:8px;background:#0d0d1a;border-radius:4px;font-size:11px;color:#666;max-height:150px;overflow-y:auto;';
  origPreview.textContent = JSON.stringify(state.card.originalCopy, null, 2).slice(0, 500) + '...';

  origHeader.addEventListener('click', () => {
    const visible = origPreview.style.display !== 'none';
    origPreview.style.display = visible ? 'none' : 'block';
  });

  origEl.appendChild(origHeader);
  origEl.appendChild(origPreview);
  container.appendChild(origEl);
}
