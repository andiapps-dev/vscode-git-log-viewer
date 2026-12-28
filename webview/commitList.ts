// The commit table: rendering, selection and paging (log mode).
import { sortArray, formatDate } from './utils';
import { vscode, state, commitTbody, commitDetailPanel, filesTbody, loadMore } from './context';
import { renderCommitGraph } from './graphView';
import { showCommitContextMenu } from './commitMenu';
import { hasActiveFilters } from './fileMenu';
import { dateFilterFrom, dateFilterTo, applyFilters } from './tables';
import { store } from './store';

// --- Commit list rendering (log mode only) ---

export function renderCommits(): void {
    if (!commitTbody) return;
    const sorted = store.commitSortColumn
        ? sortArray(store.allCommits, store.commitSortColumn, store.commitSortAsc)
        : store.allCommits;
    commitTbody.innerHTML = '';
    for (const commit of sorted) {
        const tr = document.createElement('tr');
        tr.className = 'data-row';
        if (store.selectedCommitShas.includes(commit.hash)) {
            tr.classList.add('selected');
        }
        tr.dataset.sha = commit.hash;

        // Populated by renderCommitGraph() below, after this loop and after
        // any active filter has been (re)applied - it needs to know which
        // rows ended up filtered-out before it can decide what's "included"
        // for the graph, and that's DOM state this loop hasn't produced yet.
        const tdGraph = document.createElement('td');
        tdGraph.className = 'col-graph';
        tr.appendChild(tdGraph);

        const tdSha = document.createElement('td');
        tdSha.className = 'col-sha';
        tdSha.textContent = commit.shortHash;
        tr.appendChild(tdSha);

        const tdMsg = document.createElement('td');
        tdMsg.className = 'col-message';
        if (commit.refs) {
            commit.refs.split(', ').forEach(ref => {
                const badge = document.createElement('span');
                const trimmed = ref.trim();
                if (trimmed.startsWith('tag:')) {
                    badge.className = 'ref-pill ref-tag';
                    badge.textContent = trimmed.substring(5);
                } else if (trimmed.startsWith('HEAD')) {
                    badge.className = 'ref-pill ref-head';
                    badge.textContent = trimmed;
                } else {
                    badge.className = 'ref-pill ref-branch';
                    badge.textContent = trimmed;
                }
                tdMsg.appendChild(badge);
            });
        }
        const msgText = document.createElement('span');
        msgText.textContent = commit.subject;
        tdMsg.appendChild(msgText);
        tdMsg.title = commit.subject;
        tr.appendChild(tdMsg);

        const tdAuthor = document.createElement('td');
        tdAuthor.className = 'col-author';
        tdAuthor.textContent = commit.authorName;
        tr.appendChild(tdAuthor);

        const tdDate = document.createElement('td');
        tdDate.className = 'col-date';
        tdDate.textContent = formatDate(commit.authorDate);
        tdDate.dataset.rawDate = commit.authorDate;
        tr.appendChild(tdDate);

        tr.addEventListener('click', (e) => onCommitClick(commit.hash, e));
        tr.addEventListener('contextmenu', (e) => {
            // The menu acts on the selection, so a right-click on an
            // unselected row has to select it first - or "Copy SHA" and the
            // compare items would silently act on some other commit.
            if (!store.selectedCommitShas.includes(commit.hash)) {
                onCommitClick(commit.hash, { ctrlKey: false, metaKey: false } as MouseEvent);
            }
            showCommitContextMenu(e);
        });
        commitTbody.appendChild(tr);
    }
    if (hasActiveFilters()) {
        applyFilters(false);
    } else {
        // applyFilters() (below) is what calls renderCommitGraph() after it
        // updates filtered-out state - with no active filter it never runs
        // above, so the graph still needs building here.
        renderCommitGraph(sorted);
    }
}

export function selectFirstVisibleCommit(): void {
    if (!commitTbody) return;
    const firstVisible = commitTbody.querySelector('tr.data-row:not(.filtered-out)') as HTMLElement | null;
    if (firstVisible && firstVisible.dataset.sha) {
        onCommitClick(firstVisible.dataset.sha, new MouseEvent('click'));
    } else {
        clearDetailPanels();
    }
}

export function clearDetailPanels(): void {
    store.selectedCommitShas.length = 0;
    store.fileListCommitSha = null;
    if (commitTbody) {
        commitTbody.querySelectorAll('tr').forEach(tr => tr.classList.remove('selected'));
    }
    if (commitDetailPanel) {
        commitDetailPanel.innerHTML = '<div class="empty-state">No commits to display</div>';
    }
    store.allFiles = [];
    if (filesTbody) filesTbody.innerHTML = '';
}

export function onCommitClick(sha: string, e: MouseEvent): void {
    if (e.ctrlKey || e.metaKey) {
        const idx = store.selectedCommitShas.indexOf(sha);
        if (idx >= 0) {
            store.selectedCommitShas.splice(idx, 1);
        } else {
            if (store.selectedCommitShas.length >= 2) {
                store.selectedCommitShas.shift();
            }
            store.selectedCommitShas.push(sha);
        }
    } else {
        store.selectedCommitShas.length = 0;
        store.selectedCommitShas.push(sha);
    }

    if (commitTbody) {
        commitTbody.querySelectorAll('tr').forEach(tr => {
            tr.classList.toggle('selected', store.selectedCommitShas.includes(tr.dataset.sha || ''));
        });
    }

    if (store.selectedCommitShas.length === 1) {
        store.latestRequestedDetailSha = sha;
        vscode.postMessage({ type: 'requestCommitDetails', sha });
    }
}

export function autoLoadIfNeeded(): void {
    if (!store.hasMore || store.loading || !commitTbody || !hasActiveFilters()) return;
    const total = commitTbody.querySelectorAll('tr.data-row').length;
    const hidden = commitTbody.querySelectorAll('tr.data-row.filtered-out').length;
    const visible = total - hidden;
    if (visible < 20) {
        requestMoreCommits();
    }
}

export const PAGE_SIZE = state.pageSize || 100;

export function requestMoreCommits(): void {
    store.loading = true;
    if (loadMore) loadMore.textContent = 'Loading...';
    const msg: Record<string, unknown> = {
        type: 'requestCommits',
        offset: store.allCommits.length,
        count: PAGE_SIZE,
        requestId: ++store.requestId,
    };
    if (store.allBranchesSelected) {
        msg.branches = 'all';
    } else if (store.selectedBranches.length > 0) {
        msg.branches = store.selectedBranches;
    }
    if (dateFilterFrom['authorDate']) {
        msg.after = dateFilterFrom['authorDate'] + 'T00:00:00';
    }
    if (dateFilterTo['authorDate']) {
        msg.before = dateFilterTo['authorDate'] + 'T23:59:59';
    }
    vscode.postMessage(msg);
}

export function reloadCommits(): void {
    store.allCommits = [];
    store.graphEdges = [];
    store.selectedCommitShas.length = 0;
    store.hasMore = true;
    if (commitTbody) commitTbody.innerHTML = '';
    if (commitDetailPanel) commitDetailPanel.innerHTML = '<div class="empty-state">Select a commit to view details</div>';
    if (filesTbody) filesTbody.innerHTML = '';
    if (loadMore) loadMore.style.display = '';
    requestMoreCommits();
}

export function initInfiniteScroll(): void {
    // --- Infinite scroll (log mode only) ---

    if (loadMore) {
        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting && store.hasMore && !store.loading) {
                requestMoreCommits();
            }
        });
        observer.observe(loadMore);
    }
}
