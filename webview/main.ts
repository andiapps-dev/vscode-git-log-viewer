// Entry point: wires up the modules and handles messages from the extension.
import type { Commit } from '../src/types';
import { vscode, state, loadMore } from './context';
import { commitRefsCache, inFlightRefsRequests, currentTooltipSha, renderGraphTooltipContent, initGraphTooltip } from './graphView';
import { renderCommits, selectFirstVisibleCommit, clearDetailPanels, autoLoadIfNeeded, requestMoreCommits, reloadCommits, initInfiniteScroll } from './commitList';
import { renderBranchesSubmenu, initCommitMenu } from './commitMenu';
import { renderCommitDetail, renderCompareDetail, renderWorkingTreePane } from './detail';
import { renderFiles } from './files';
import { initFileMenu } from './fileMenu';
import { initViewActions } from './viewActions';
import { updateSortArrows, initSortHandlers, initResizingAndFilters } from './tables';
import { renderBlame, showError } from './blame';
import { store } from './store';

// --- Init ---
initGraphTooltip();
initCommitMenu();
initFileMenu();
initViewActions();
initSortHandlers();
initInfiniteScroll();
initResizingAndFilters();

window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.type) {
        case 'commitsLoaded': {
            // A filter or branch change may have superseded this request.
            if (msg.requestId !== undefined && msg.requestId !== store.requestId) break;
            const newCommits: Commit[] = msg.commits;
            store.allCommits = store.allCommits.concat(newCommits);
            if (msg.graphEdges) store.graphEdges = msg.graphEdges;
            store.hasMore = msg.hasMore;
            store.loading = false;
            renderCommits();
            if (!store.hasMore && loadMore) {
                loadMore.style.display = 'none';
            } else if (loadMore) {
                loadMore.textContent = 'Scroll for more...';
            }
            if (store.allCommits.length > 0 && store.selectedCommitShas.length === 0) {
                selectFirstVisibleCommit();
            } else if (store.allCommits.length === 0) {
                clearDetailPanels();
            }
            autoLoadIfNeeded();
            break;
        }
        case 'commitDetailsLoaded': {
            if (msg.detail.hash !== store.latestRequestedDetailSha) {
                break;
            }
            renderCommitDetail(msg.detail);
            store.fileListCommitSha = msg.detail.hash;
            store.allFiles = msg.files;
            store.fileSortColumn = 'path';
            store.fileSortAsc = true;
            updateSortArrows('files-table', 'path', true);
            renderFiles();
            break;
        }
        case 'compareFilesLoaded': {
            if (msg.detail1) renderCompareDetail('compare-detail-1', msg.detail1);
            if (msg.detail2) renderCompareDetail('compare-detail-2', msg.detail2);
            else if (state.workingTree) renderWorkingTreePane('compare-detail-2');
            store.allFiles = msg.files;
            store.fileSortColumn = 'path';
            store.fileSortAsc = true;
            updateSortArrows('files-table', 'path', true);
            renderFiles();
            break;
        }
        case 'blameDataLoaded': {
            renderBlame(msg.lines, msg.commits);
            break;
        }
        case 'branchesLoaded': {
            store.branchList = msg.branches;
            store.tagList = msg.tags || [];
            renderBranchesSubmenu();
            break;
        }
        case 'commitRefsLoaded': {
            inFlightRefsRequests.delete(msg.sha);
            commitRefsCache.set(msg.sha, { branches: msg.branches, tags: msg.tags });
            // Only touch the visible tooltip if it's still showing (or
            // still pending) for this exact commit - the user may have
            // moved to a different dot, or away entirely, by the time this
            // round trip comes back.
            if (currentTooltipSha === msg.sha) {
                renderGraphTooltipContent(msg.sha);
            }
            break;
        }
        case 'error': {
            if (msg.requestId !== undefined && msg.requestId !== store.requestId) break;
            showError(msg.message);
            if (msg.request === 'requestCommits') {
                // Otherwise the list believes a page is still on its way and
                // never asks again. Scrolling to the bottom retries.
                store.loading = false;
                if (loadMore) loadMore.textContent = 'Loading failed - scroll to retry';
            }
            break;
        }
        case 'refresh': {
            // Sent by the F5 keybinding (gitLogViewer.refresh, handled
            // extension-side in gitLogPanel.ts - see its comment on
            // refreshActivePanel for why it's a real contributed keybinding
            // rather than a hardcoded listener here). Same logic as the
            // ctx-refresh/ctx-commit-refresh context-menu items below -
            // blame mode has no refresh of its own either, so this is a
            // no-op there too, matching their existing behavior.
            if (state.mode === 'log') {
                reloadCommits();
            } else if (state.mode === 'compare') {
                vscode.postMessage({ type: 'requestCompareFiles' });
            }
            break;
        }
    }
});

if (state.mode === 'log') {
    requestMoreCommits();
} else if (state.mode === 'compare') {
    vscode.postMessage({ type: 'requestCompareFiles' });
} else if (state.mode === 'blame') {
    vscode.postMessage({ type: 'requestBlameData' });
}
