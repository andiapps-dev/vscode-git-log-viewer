// Blame mode.
import { escapeHtml, formatTimeAgo } from './utils';
import type { CommitDetail, BlameLineData } from '../src/types';
import { state, commitDetailPanel } from './context';
import { renderCommitHeader, appendMessageBody } from './detail';

// --- Blame mode rendering ---

export let blameCommits: Record<string, CommitDetail> = {};

export let blameLockedSha: string | null = null;

export function renderBlame(lines: BlameLineData[], commits: Record<string, CommitDetail>): void {
    blameCommits = commits;
    const gutterTbody = document.getElementById('blame-gutter-tbody') as HTMLTableSectionElement;
    const codeTbody = document.getElementById('blame-code-tbody') as HTMLTableSectionElement;
    if (!gutterTbody || !codeTbody) return;

    const shaColors = new Map<string, string>();
    const uniqueShas = [...new Set(lines.map(l => l.sha))];
    for (let i = 0; i < uniqueShas.length; i++) {
        const hue = (i * 47) % 360;
        shaColors.set(uniqueShas[i], `hsla(${hue}, 40%, 50%, 0.12)`);
    }

    let prevSha = '';
    for (const line of lines) {
        const isNewBlock = line.sha !== prevSha;
        const bgColor = shaColors.get(line.sha) || 'transparent';

        const gutterRow = document.createElement('tr');
        gutterRow.className = 'blame-row';
        gutterRow.dataset.sha = line.sha;
        gutterRow.style.backgroundColor = bgColor;

        const tdSha = document.createElement('td');
        tdSha.className = 'blame-sha';
        tdSha.textContent = isNewBlock ? line.shortSha : '';
        gutterRow.appendChild(tdSha);

        const tdAuthor = document.createElement('td');
        tdAuthor.className = 'blame-author';
        tdAuthor.textContent = isNewBlock ? line.author : '';
        gutterRow.appendChild(tdAuthor);

        const tdDate = document.createElement('td');
        tdDate.className = 'blame-date';
        tdDate.textContent = isNewBlock ? formatTimeAgo(line.timestamp) : '';
        gutterRow.appendChild(tdDate);

        gutterRow.addEventListener('mouseenter', () => onBlameHover(line.sha));
        gutterRow.addEventListener('click', () => onBlameClick(line.sha));
        gutterTbody.appendChild(gutterRow);

        const codeRow = document.createElement('tr');
        codeRow.className = 'blame-row';
        codeRow.dataset.sha = line.sha;
        codeRow.style.backgroundColor = bgColor;

        const tdLineNo = document.createElement('td');
        tdLineNo.className = 'blame-line-no';
        tdLineNo.textContent = String(line.lineNo);
        codeRow.appendChild(tdLineNo);

        const tdCode = document.createElement('td');
        tdCode.className = 'blame-code';
        tdCode.textContent = line.content;
        codeRow.appendChild(tdCode);

        codeRow.addEventListener('mouseenter', () => onBlameHover(line.sha));
        codeRow.addEventListener('click', () => onBlameClick(line.sha));
        codeTbody.appendChild(codeRow);

        prevSha = line.sha;
    }

    // Sync scroll between gutter and code
    const gutterPanel = document.getElementById('blame-gutter-panel');
    const codePanel = document.getElementById('blame-code-panel');
    if (gutterPanel && codePanel) {
        let syncing = false;
        gutterPanel.addEventListener('scroll', () => {
            if (syncing) return;
            syncing = true;
            codePanel.scrollTop = gutterPanel.scrollTop;
            syncing = false;
        });
        codePanel.addEventListener('scroll', () => {
            if (syncing) return;
            syncing = true;
            gutterPanel.scrollTop = codePanel.scrollTop;
            syncing = false;
        });
    }
}

export function onBlameHover(sha: string): void {
    if (blameLockedSha) return;
    highlightBlameSha(sha);
    showBlameCommitInfo(sha);
}

export function onBlameClick(sha: string): void {
    if (blameLockedSha === sha) {
        blameLockedSha = null;
        highlightBlameSha('');
        const infoPanel = document.getElementById('blame-commit-info');
        if (infoPanel) {
            infoPanel.innerHTML = '<div class="empty-state">Hover over a revision to see commit details</div>';
        }
    } else {
        blameLockedSha = sha;
        highlightBlameSha(sha);
        showBlameCommitInfo(sha);
    }
}

export function highlightBlameSha(sha: string): void {
    document.querySelectorAll('.blame-row').forEach(row => {
        const el = row as HTMLElement;
        if (sha && el.dataset.sha === sha) {
            el.classList.add('blame-highlight');
        } else {
            el.classList.remove('blame-highlight');
        }
    });
}

export function showBlameCommitInfo(sha: string): void {
    const infoPanel = document.getElementById('blame-commit-info');
    if (!infoPanel) return;
    const detail = blameCommits[sha];
    if (!detail) return;

    renderCommitHeader(infoPanel, detail.hash, detail);

    const [subject, ...rest] = detail.body.split('\n');
    const subjectLine = document.createElement('div');
    subjectLine.innerHTML = `<span class="detail-label">Subject: </span>${escapeHtml(subject)}`;
    infoPanel.appendChild(subjectLine);
    appendMessageBody(infoPanel, rest.join('\n').trim());
}

// --- Message handling ---

// Each view has its own place for this - only log mode has a commit detail
// pane, so reporting there alone left compare and blame stuck on "Loading...".
export function showError(message: string): void {
    const html = `<div class="empty-state">${escapeHtml(message)}</div>`;
    if (state.mode === 'compare') {
        const first = document.getElementById('compare-detail-1');
        const second = document.getElementById('compare-detail-2');
        if (first) first.innerHTML = html;
        if (second) second.innerHTML = '';
    } else if (state.mode === 'blame') {
        const info = document.getElementById('blame-commit-info');
        if (info) info.innerHTML = html;
    } else if (commitDetailPanel) {
        commitDetailPanel.innerHTML = html;
    }
}
