// The commit detail panes, used by all three modes.
import { escapeHtml, formatDate } from './utils';
import type { CommitDetail } from '../src/types';
import { commitDetailPanel } from './context';

// --- Commit detail rendering (shared by all three modes) ---

// Appends the SHA / Author / Date lines every view shows for a commit; the
// message below them differs per view, so the caller adds that.
export function renderCommitHeader(panel: HTMLElement, sha: string, detail: CommitDetail): void {
    panel.innerHTML = '';
    const line = (label: string, valueHtml: string) => {
        const div = document.createElement('div');
        div.innerHTML = `<span class="detail-label">${label}: </span>${valueHtml}`;
        panel.appendChild(div);
    };
    line('SHA-1', `<span class="detail-sha">${escapeHtml(sha)}</span>`);
    line('Author', `${escapeHtml(detail.authorName)} &lt;${escapeHtml(detail.authorEmail)}&gt;`);
    line('Date', escapeHtml(formatDate(detail.authorDate)));
}

export function appendMessageBody(panel: HTMLElement, text: string): void {
    if (!text) return;
    const div = document.createElement('div');
    div.className = 'detail-body';
    div.textContent = text;
    panel.appendChild(div);
}

export function renderCommitDetail(detail: CommitDetail): void {
    if (!commitDetailPanel) return;
    renderCommitHeader(commitDetailPanel, detail.hash, detail);
    appendMessageBody(commitDetailPanel, detail.body);
}

// --- Compare detail panes (compare mode) ---

export function renderCompareDetail(panelId: string, detail: CommitDetail): void {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    renderCommitHeader(panel, detail.shortHash, detail);
    appendMessageBody(panel, detail.body);
}

export function renderWorkingTreePane(panelId: string): void {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    panel.innerHTML = '';
    const line = document.createElement('div');
    line.innerHTML = '<span class="detail-label">Working Tree</span>';
    panel.appendChild(line);
    const note = document.createElement('div');
    note.className = 'detail-body';
    note.textContent = 'Your files on disk, including uncommitted and untracked changes.';
    panel.appendChild(note);
}
