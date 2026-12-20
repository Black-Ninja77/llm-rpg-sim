import type { ImportedCharacterCard } from '@rpg-sim/card-importer';

/**
 * Card Library UI component — lists imported cards, allows selection, editing, and deletion.
 * Follows the vanilla DOM pattern used throughout `packages/app`.
 */

export interface CardLibraryState {
  cards: ImportedCharacterCard[];
  selectedCardId: string | null;
  onImport: (card: ImportedCharacterCard) => void;
  onSelect: (card: ImportedCharacterCard) => void;
  onDelete: (cardId: string) => void;
}

let state: CardLibraryState = {
  cards: [],
  selectedCardId: null,
  onImport: () => {},
  onSelect: () => {},
  onDelete: () => {}
};

/** Initialize the card library with callbacks. */
export function initCardLibrary(
  container: HTMLElement,
  callbacks: Pick<CardLibraryState, 'onImport' | 'onSelect' | 'onDelete'>
): void {
  state = { ...state, ...callbacks };
  render(container);
}

/** Add a card to the library. Returns the card's generated ID. */
export function addCard(card: ImportedCharacterCard): string {
  const id = `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  state.cards.push({ ...card, name: card.name || `Card ${state.cards.length + 1}` });
  render(document.getElementById('card-library') ?? document.body);
  return id;
}

/** Select a card by ID. */
export function selectCard(cardId: string): void {
  state.selectedCardId = cardId;
  const card = state.cards.find((c) => c.id === cardId);
  if (card) state.onSelect(card);
  render(document.getElementById('card-library') ?? document.body);
}

/** Delete a card by ID. */
export function deleteCard(cardId: string): void {
  state.cards = state.cards.filter((c) => c.id !== cardId);
  if (state.selectedCardId === cardId) state.selectedCardId = null;
  state.onDelete(cardId);
  render(document.getElementById('card-library') ?? document.body);
}

/** Get the currently selected card. */
export function getSelectedCard(): ImportedCharacterCard | undefined {
  return state.cards.find((c) => c.id === state.selectedCardId);
}

/** Get all cards. */
export function getAllCards(): ImportedCharacterCard[] {
  return [...state.cards];
}

function render(container: HTMLElement): void {
  container.innerHTML = '';

  // Header
  const header = document.createElement('div');
  header.className = 'card-library-header';
  header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid #333;background:#1a1a2e;';
  header.innerHTML = `<strong style="color:#e0e0ff;">📚 Card Library (${state.cards.length})</strong>`;
  container.appendChild(header);

  // Import button
  const importBtn = document.createElement('button');
  importBtn.textContent = '📥 Import Card';
  importBtn.style.cssText = 'margin:8px 12px;padding:6px 12px;background:#4a4; color:#fff;border:none;border-radius:4px;cursor:pointer;';
  importBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.png';
    input.multiple = true;
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (!files) return;
      for (const file of Array.from(files)) {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          let card: ImportedCharacterCard;
          if (file.name.endsWith('.png')) {
            const { importSillyTavernPng } = await import('@rpg-sim/card-importer');
            card = await importSillyTavernPng(bytes, { userName: 'Player' });
          } else {
            const { importSillyTavernCard } = await import('@rpg-sim/card-importer');
            const json = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
            card = importSillyTavernCard(json, { userName: 'Player' });
          }
          card.id = `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          state.onImport(card);
          addCard(card);
        } catch (err) {
          alert(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    };
    input.click();
  });
  container.appendChild(importBtn);

  // Card list
  const list = document.createElement('div');
  list.style.cssText = 'max-height:300px;overflow-y:auto;';

  if (state.cards.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:16px;text-align:center;color:#888;';
    empty.textContent = 'No cards imported yet. Click "Import Card" to add one!';
    list.appendChild(empty);
  } else {
    for (const card of state.cards) {
      const item = document.createElement('div');
      item.style.cssText = `padding:8px 12px;cursor:pointer;border-bottom:1px solid #222;display:flex;justify-content:space-between;align-items:center;${card.id === state.selectedCardId ? 'background:#2a2a4e;' : 'background:#111;'}`;
      item.onmouseover = () => { if (card.id !== state.selectedCardId) item.style.background = '#1a1a3e'; };
      item.onmouseout = () => { if (card.id !== state.selectedCardId) item.style.background = '#111'; };

      const info = document.createElement('span');
      info.style.cssText = 'color:#e0e0ff;';
      info.textContent = card.name;
      item.appendChild(info);

      // Warning badge
      if (card.warnings.length > 0) {
        const badge = document.createElement('span');
        badge.style.cssText = 'font-size:11px;color:#fa0;padding:2px 6px;border-radius:3px;background:#332200;';
        badge.textContent = `${card.warnings.length} warning${card.warnings.length > 1 ? 's' : ''}`;
        item.appendChild(badge);
      }

      // Delete button
      const delBtn = document.createElement('button');
      delBtn.textContent = '✕';
      delBtn.style.cssText = 'background:none;border:none;color:#f66;cursor:pointer;font-size:14px;margin-left:8px;';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Delete "${card.name}"?`)) deleteCard(card.id);
      });
      item.appendChild(delBtn);

      item.addEventListener('click', () => selectCard(card.id));
      list.appendChild(item);
    }
  }

  container.appendChild(list);

  // Selected card info
  const selected = getSelectedCard();
  if (selected) {
    const info = document.createElement('div');
    info.style.cssText = 'padding:8px 12px;border-top:1px solid #333;background:#0d0d1a;';
    info.innerHTML = `
      <div style="color:#aaa;font-size:12px;">
        <strong style="color:#e0e0ff;">${selected.name}</strong><br>
        Tags: ${selected.tags.length ? selected.tags.slice(0, 5).join(', ') : '(none)'}<br>
        Lorebook entries: ${selected.lorebookEntries.length}<br>
        ${selected.warnings.length ? `<span style="color:#fa0;">⚠ ${selected.warnings.length} warning(s)</span>` : '<span style="color:#4a4;">✓ No warnings</span>'}
      </div>
    `;
    container.appendChild(info);
  }
}
