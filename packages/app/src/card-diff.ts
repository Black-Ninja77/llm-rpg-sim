import type { ImportedCharacterCard } from '@rpg-sim/card-importer';

/**
 * Magic Wand Diff View — shows LLM review suggestions with accept/reject diff.
 * Follows the vanilla DOM pattern used throughout `packages/app`.
 */

export interface DiffHunk {
  field: string;
  original: string;
  suggested: string;
  reason: string;
  accepted?: boolean;
}

export interface MagicWandReview {
  card: ImportedCharacterCard;
  diffs: DiffHunk[];
  llmSuggestion: string;
}

export interface MagicWandState {
  review: MagicWandReview | null;
  onAccept: (card: ImportedCharacterCard, diffs: DiffHunk[]) => ImportedCharacterCard;
  onReject: (card: ImportedCharacterCard) => ImportedCharacterCard;
}

let state: MagicWandState = {
  review: null,
  onAccept: () => ({
    id: '', name: '', description: '', personality: '', scenario: '',
    firstMes: '', mesExample: '', systemPrompt: '', postHistoryInstructions: '',
    tags: [], appearanceTags: [], homeLocationId: '', scheduleHints: '',
    lorebookEntries: [], warnings: [], userControlWarnings: [], originalCopy: {}
  }),
  onReject: () => ({
    id: '', name: '', description: '', personality: '', scenario: '',
    firstMes: '', mesExample: '', systemPrompt: '', postHistoryInstructions: '',
    tags: [], appearanceTags: [], homeLocationId: '', scheduleHints: '',
    lorebookEntries: [], warnings: [], userControlWarnings: [], originalCopy: {}
  })
};

/** Initialize the Magic Wand diff view. */
export function initMagicWand(
  container: HTMLElement,
  review: MagicWandReview,
  onAcceptCallback: (card: ImportedCharacterCard, diffs: DiffHunk[]) => ImportedCharacterCard,
  onRejectCallback: (card: ImportedCharacterCard) => ImportedCharacterCard
): void {
  state = {
    review,
    onAccept: onAcceptCallback,
    onReject: onRejectCallback
  };
  render(container);
}

/** Apply accepted diffs to the card. */
export function applyAcceptedDiffs(): ImportedCharacterCard {
  if (!state.review) return state.review!.card;

  let card = { ...state.review.card };
  const accepted: DiffHunk[] = [];

  for (const diff of state.review.diffs) {
    if (diff.accepted) {
      (card as Record<string, unknown>)[diff.field] = diff.suggested;
      accepted.push(diff);
    }
  }

  // Also resolve warnings by applying fixes
  const resolvedWarnings = card.warnings.filter((w) => !accepted.some((a) => a.field === w.field));
  card = { ...card, warnings: resolvedWarnings, userControlWarnings: resolvedWarnings.filter((w) => w.code === 'USER_CONTROL_INSTRUCTION').map((w) => w.message) };

  return card;
}

/** Reject all diffs and return original card. */
export function rejectAllDiffs(): ImportedCharacterCard {
  return state.onReject(state.review!.card);
}

function render(container: HTMLElement): void {
  container.innerHTML = '';

  if (!state.review) {
    container.innerHTML = '<div style="padding:16px;text-align:center;color:#888;">No review available. Run Magic Wand review first.</div>';
    return;
  }

  const { card, diffs, llmSuggestion } = state.review;

  // Header
  const header = document.createElement('div');
  header.style.cssText = 'padding:8px 12px;border-bottom:1px solid #333;background:#1a1a2e;display:flex;justify-content:space-between;align-items:center;';
  header.innerHTML = `
    <strong style="color:#e0e0ff;">🪄 Magic Wand Review — ${card.name}</strong>
    <span style="font-size:11px;color:#888;">${diffs.length} suggestion${diffs.length !== 1 ? 's' : ''}</span>
  `;
  container.appendChild(header);

  // LLM suggestion summary
  const summary = document.createElement('div');
  summary.style.cssText = 'padding:8px 12px;background:#0d0d1a;border-bottom:1px solid #222;';
  summary.innerHTML = `
    <div style="font-size:12px;color:#c0c0ff;margin-bottom:4px;"><strong>LLM Suggestion:</strong></div>
    <div style="font-size:12px;color:#aaa;">${llmSuggestion}</div>
  `;
  container.appendChild(summary);

  // Diffs container
  const diffsContainer = document.createElement('div');
  diffsContainer.style.cssText = 'max-height:400px;overflow-y:auto;';

  for (let i = 0; i < diffs.length; i++) {
    const diff = diffs[i]!;
    const diffEl = document.createElement('div');
    diffEl.style.cssText = 'border-bottom:1px solid #222;';

    // Diff header
    const diffHeader = document.createElement('div');
    diffHeader.style.cssText = 'padding:6px 12px;background:#15152a;display:flex;justify-content:space-between;align-items:center;';
    diffHeader.innerHTML = `
      <span style="color:#c0c0ff;font-size:12px;font-weight:bold;">${diff.field}</span>
      <span style="font-size:10px;color:#888;">#${i + 1}</span>
    `;

    // Reason
    const reason = document.createElement('div');
    reason.style.cssText = 'padding:4px 12px;font-size:11px;color:#fa0;background:#1a1a2e;';
    reason.textContent = `💡 ${diff.reason}`;

    // Diff view
    const diffView = document.createElement('div');
    diffView.style.cssText = 'display:flex;font-size:12px;font-family:monospace;';

    // Original
    const origPanel = document.createElement('div');
    origPanel.style.cssText = 'flex:1;padding:8px;background:#1a0000;border-right:1px solid #333;overflow-x:auto;';
    origPanel.innerHTML = `<div style="color:#f66;font-size:10px;margin-bottom:4px;">Original</div><pre style="margin:0;white-space:pre-wrap;color:#e0e0ff;">${escapeHtml(diff.original.slice(0, 300))}${diff.original.length > 300 ? '\n...(truncated)' : ''}</pre>`;

    // Suggested
    const suggPanel = document.createElement('div');
    suggPanel.style.cssText = 'flex:1;padding:8px;background:#001a00;overflow-x:auto;';
    suggPanel.innerHTML = `<div style="color:#4f4;font-size:10px;margin-bottom:4px;">Suggested</div><pre style="margin:0;white-space:pre-wrap;color:#e0e0ff;">${escapeHtml(diff.suggested.slice(0, 300))}${diff.suggested.length > 300 ? '\n...(truncated)' : ''}</pre>`;

    diffView.appendChild(origPanel);
    diffView.appendChild(suggPanel);

    // Action buttons
    const actions = document.createElement('div');
    actions.style.cssText = 'padding:6px 12px;display:flex;gap:8px;justify-content:flex-end;background:#0d0d1a;';

    const acceptBtn = document.createElement('button');
    acceptBtn.textContent = '✓ Accept';
    acceptBtn.style.cssText = 'padding:4px 12px;background:#4a4;color:#fff;border:none;border-radius:4px;cursor:pointer;';
    acceptBtn.addEventListener('click', () => {
      diff.accepted = true;
      diffEl.style.opacity = '0.6';
      diffEl.style.borderLeft = '3px solid #4a4';
      acceptBtn.style.background = '#2a2';
      acceptBtn.textContent = '✓ Accepted';
      acceptBtn.disabled = true;
      rejectBtn.disabled = true;
    });

    const rejectBtn = document.createElement('button');
    rejectBtn.textContent = '✕ Reject';
    rejectBtn.style.cssText = 'padding:4px 12px;background:#a44;color:#fff;border:none;border-radius:4px;cursor:pointer;';
    rejectBtn.addEventListener('click', () => {
      diff.accepted = false;
      diffEl.style.opacity = '0.4';
      diffEl.style.borderLeft = '3px solid #a44';
      rejectBtn.style.background = '#822';
      rejectBtn.textContent = '✕ Rejected';
      rejectBtn.disabled = true;
      acceptBtn.disabled = true;
    });

    actions.appendChild(acceptBtn);
    actions.appendChild(rejectBtn);

    diffEl.appendChild(diffHeader);
    diffEl.appendChild(reason);
    diffEl.appendChild(diffView);
    diffEl.appendChild(actions);
    diffsContainer.appendChild(diffEl);
  }

  container.appendChild(diffsContainer);

  // Bottom action bar
  const bottomBar = document.createElement('div');
  bottomBar.style.cssText = 'padding:8px 12px;border-top:1px solid #333;display:flex;gap:8px;justify-content:flex-end;background:#1a1a2e;';

  const applyBtn = document.createElement('button');
  applyBtn.textContent = '🪄 Apply All Accepted';
  applyBtn.style.cssText = 'padding:6px 16px;background:#4a4;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:bold;';
  applyBtn.addEventListener('click', () => {
    const result = applyAcceptedDiffs();
    alert(`Applied ${diffs.filter((d) => d.accepted).length} suggestion(s) to "${card.name}"!`);
    render(container);
  });

  const discardBtn = document.createElement('button');
  discardBtn.textContent = '🗑 Discard Review';
  discardBtn.style.cssText = 'padding:6px 16px;background:#a44;color:#fff;border:none;border-radius:4px;cursor:pointer;';
  discardBtn.addEventListener('click', () => {
    if (confirm('Discard all review suggestions?')) {
      const result = rejectAllDiffs();
      alert('Review discarded. Original card restored.');
      render(container);
    }
  });

  bottomBar.appendChild(applyBtn);
  bottomBar.appendChild(discardBtn);
  container.appendChild(bottomBar);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
