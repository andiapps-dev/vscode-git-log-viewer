// Refresh, Clear Filters and dismissing menus.
import { vscode, state } from './context';
import { reloadCommits } from './commitList';
import { showCommitContextMenu, hideCommitContextMenu } from './commitMenu';
import { renderFiles } from './files';
import { showContextMenuAt, hideFileContextMenu } from './fileMenu';
import { updateSortArrows, filterValues, dateFilterFrom, dateFilterTo } from './tables';
import { store } from './store';

export function clearAllFilters(): void {
    Object.keys(filterValues).forEach(k => delete filterValues[k]);
    Object.keys(dateFilterFrom).forEach(k => delete dateFilterFrom[k]);
    Object.keys(dateFilterTo).forEach(k => delete dateFilterTo[k]);
    document.querySelectorAll<HTMLInputElement>('.filter-input').forEach(input => {
        input.value = '';
    });
}

export function resetCommitSort(): void {
    store.commitSortColumn = null;
    store.commitSortAsc = false;
    document.getElementById('commit-table')?.querySelectorAll('th .sort-arrow')
        .forEach(el => { el.textContent = ''; });
}

export function resetFileSort(): void {
    store.fileSortColumn = 'path';
    store.fileSortAsc = true;
    updateSortArrows('files-table', 'path', true);
}

export function initViewActions(): void {
    const ctxRefresh = document.getElementById('ctx-refresh');

    if (ctxRefresh) {
        ctxRefresh.addEventListener('click', () => {
            hideFileContextMenu();
            if (state.mode === 'log') {
                reloadCommits();
            } else if (state.mode === 'compare') {
                vscode.postMessage({ type: 'requestCompareFiles' });
            }
        });
    }

    const ctxClearFilters = document.getElementById('ctx-clear-filters');

    if (ctxClearFilters) {
        ctxClearFilters.addEventListener('click', () => {
            hideFileContextMenu();
            clearAllFilters();
            resetCommitSort();
            resetFileSort();
            if (state.mode === 'log') {
                reloadCommits();
            } else if (state.mode === 'compare') {
                renderFiles();
            }
        });
    }

    // Panel-level right-click for Refresh/Clear Filters
    const commitListPanel = document.getElementById('commit-list-panel');

    if (commitListPanel) {
        commitListPanel.addEventListener('contextmenu', (e) => {
            if ((e.target as HTMLElement).closest('tr.data-row')) return;
            showCommitContextMenu(e as MouseEvent);
        });
    }

    const filesPanel = document.getElementById('files-changed-panel');

    if (filesPanel) {
        filesPanel.addEventListener('contextmenu', (e) => {
            if ((e.target as HTMLElement).closest('tr.data-row')) return;
            showContextMenuAt(e as MouseEvent, null);
        });
    }

    document.addEventListener('click', () => {
        hideFileContextMenu();
        hideCommitContextMenu();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            hideFileContextMenu();
            hideCommitContextMenu();
        }
    });
}
