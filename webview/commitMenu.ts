// The commit list's right-click menu and its branch submenu (log mode).
import { vscode, state, commitContextMenu } from './context';
import { reloadCommits } from './commitList';
import { clampMenu } from './fileMenu';
import { clearAllFilters, resetCommitSort, resetFileSort } from './viewActions';
import { store } from './store';

// --- Commit context menu (log mode) ---

export function showCommitContextMenu(e: MouseEvent): void {
    if (!commitContextMenu) return;
    e.preventDefault();
    e.stopPropagation();

    const compareRevItem = document.getElementById('ctx-compare-revisions');
    const compareSeparator = document.getElementById('ctx-compare-separator');
    const commitClearFilters = document.getElementById('ctx-commit-clear-filters');
    const branchesItem = document.getElementById('ctx-branches');

    // compareRevItem/branchesItem/commitClearFilters are all static siblings
    // within the same log-mode-only #commit-context-menu template (see
    // LOG_BODY in src/webviewHtml.ts) - this function only ever runs when that
    // template is the one on the page (guarded by the !commitContextMenu
    // check above), so they're always present together or not at all. The
    // `if (xxxItem)` guards exist for TypeScript's strict-null-checks on
    // getElementById's return type, not because any of them can actually be
    // null here in practice - there's no realistic DOM state that isolates
    // just one.
    /* v8 ignore start */
    const showCompareRev = store.selectedCommitShas.length === 2;
    if (compareRevItem) {
        compareRevItem.style.display = showCompareRev ? '' : 'none';
    }
    const compareBranchItem = document.getElementById('ctx-compare-branch');
    if (compareBranchItem) {
        // Same restriction as Branches: a single line range's history is
        // its own thing, not a path to diff.
        compareBranchItem.style.display = state.lineStart ? 'none' : '';
    }
    const compareCommitWorking = document.getElementById('ctx-compare-commit-working');
    const showCompareWorking = store.selectedCommitShas.length === 1;
    for (const id of ['ctx-copy-sha', 'ctx-copy-message']) {
        const item = document.getElementById(id);
        if (item) item.style.display = showCompareWorking ? '' : 'none';
    }
    if (compareCommitWorking) {
        compareCommitWorking.style.display = showCompareWorking ? '' : 'none';
    }
    // Without this, hiding Compare Selected Revisions (not exactly two
    // commits selected - the common case) leaves this separator sitting at
    // the very top of the menu with nothing above it - a stray-looking
    // line before Branches instead of a clean start to the menu.
    if (compareSeparator) {
        compareSeparator.style.display = (showCompareRev || showCompareWorking || !state.lineStart) ? '' : 'none';
    }
    if (branchesItem) {
        // -L walks a single line range's history in one shot; combining that
        // with --all or explicit branch args isn't supported, so hide it.
        branchesItem.style.display = state.lineStart ? 'none' : '';
        branchesItem.textContent = branchesMenuLabel();
    }
    hideBranchesSubmenu();
    if (commitClearFilters) {
        commitClearFilters.style.display = '';
    }
    /* v8 ignore stop */

    commitContextMenu.style.display = 'block';
    commitContextMenu.style.left = `${e.clientX}px`;
    commitContextMenu.style.top = `${e.clientY}px`;
    clampMenu(commitContextMenu);
}

export function hideCommitContextMenu(): void {
    if (commitContextMenu) {
        commitContextMenu.style.display = 'none';
    }
    hideBranchesSubmenu();
}

// The one #branches-submenu element serves two menu items: "Branches" (the
// multi-select log filter) and "Compare Working Tree with Branch" (pick one
// to compare against). Both list the same branches.
export let branchSubmenuMode: 'filter' | 'compare' = 'filter';

export function branchesMenuLabel(): string {
    if (store.allBranchesSelected) return 'Branches: All';
    if (store.selectedBranches.length > 0) return `Branches: ${store.selectedBranches.length} selected`;
    return 'Branches';
}

export function hideBranchesSubmenu(): void {
    const submenu = document.getElementById('branches-submenu');
    if (submenu) submenu.style.display = 'none';
}

export function renderBranchesSubmenu(): void {
    const submenu = document.getElementById('branches-submenu');
    if (!submenu || !store.branchList) return;
    submenu.innerHTML = '';

    if (branchSubmenuMode === 'compare') {
        const refs: (string | null)[] = store.tagList.length ? [...store.branchList, null, ...store.tagList] : store.branchList;
        for (const branch of refs) {
            const item = document.createElement('div');
            if (branch === null) {
                item.className = 'context-menu-separator';
                submenu.appendChild(item);
                continue;
            }
            item.className = 'context-menu-item';
            item.textContent = branch;
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                vscode.postMessage({ type: 'compareBranchWithWorkingTree', ref: branch });
                hideCommitContextMenu();
            });
            submenu.appendChild(item);
        }
        return;
    }

    const allItem = document.createElement('div');
    allItem.className = 'context-menu-item';
    allItem.textContent = store.allBranchesSelected ? '✓ All' : 'All';
    allItem.addEventListener('click', (e) => {
        e.stopPropagation();
        store.allBranchesSelected = true;
        store.selectedBranches = [];
        updateBranchesMenu();
        reloadCommits();
        hideCommitContextMenu();
    });
    submenu.appendChild(allItem);

    const sep = document.createElement('div');
    sep.className = 'context-menu-separator';
    submenu.appendChild(sep);

    for (const branch of store.branchList) {
        const item = document.createElement('div');
        item.className = 'context-menu-item';
        const checked = !store.allBranchesSelected && store.selectedBranches.includes(branch);
        item.textContent = checked ? `✓ ${branch}` : branch;
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            store.allBranchesSelected = false;
            const idx = store.selectedBranches.indexOf(branch);
            if (idx >= 0) store.selectedBranches.splice(idx, 1);
            else store.selectedBranches.push(branch);
            updateBranchesMenu();
            reloadCommits();
        });
        submenu.appendChild(item);
    }
}

// Re-renders both the "Branches" label on the parent menu and the submenu's
// checkmarks after a selection change, without closing either menu.
export function updateBranchesMenu(): void {
    const branchesItem = document.getElementById('ctx-branches');
    if (branchesItem) branchesItem.textContent = branchesMenuLabel();
    renderBranchesSubmenu();
}

export function toggleBranchesSubmenu(anchorEl: HTMLElement, mode: 'filter' | 'compare' = 'filter'): void {
    const submenu = document.getElementById('branches-submenu');
    if (!submenu) return;
    if (submenu.style.display === 'block' && branchSubmenuMode === mode) {
        hideBranchesSubmenu();
        return;
    }
    branchSubmenuMode = mode;
    if (store.branchList === null) {
        vscode.postMessage({ type: 'requestBranches' });
    } else {
        renderBranchesSubmenu();
    }
    const rect = anchorEl.getBoundingClientRect();
    submenu.style.display = 'block';
    submenu.style.left = `${rect.right}px`;
    submenu.style.top = `${rect.top}px`;
    clampMenu(submenu);
}

export function initCommitMenu(): void {
    if (document.getElementById('ctx-compare-revisions')) {
        document.getElementById('ctx-compare-revisions')!.addEventListener('click', () => {
            if (store.selectedCommitShas.length === 2) {
                // allCommits is in git log order, newest first, however the
                // table happens to be sorted.
                const [a, b] = store.selectedCommitShas;
                const indexOf = (sha: string) => store.allCommits.findIndex(c => c.hash === sha);
                const [olderSha, newerSha] = indexOf(a) > indexOf(b) ? [a, b] : [b, a];
                vscode.postMessage({
                    type: 'compareRevisions',
                    sha1: olderSha,
                    sha2: newerSha,
                });
            }
            hideCommitContextMenu();
        });
    }

    if (document.getElementById('ctx-compare-commit-working')) {
        document.getElementById('ctx-compare-commit-working')!.addEventListener('click', () => {
            if (store.selectedCommitShas.length === 1) {
                vscode.postMessage({ type: 'compareCommitWithWorkingTree', sha: store.selectedCommitShas[0] });
            }
            hideCommitContextMenu();
        });
    }

    document.getElementById('ctx-copy-sha')?.addEventListener('click', () => {
        if (store.selectedCommitShas.length === 1) {
            navigator.clipboard.writeText(store.selectedCommitShas[0]);
        }
        hideCommitContextMenu();
    });

    // The list only holds subjects, so the extension reads the full message.
    document.getElementById('ctx-copy-message')?.addEventListener('click', () => {
        if (store.selectedCommitShas.length === 1) {
            vscode.postMessage({ type: 'copyCommitMessage', sha: store.selectedCommitShas[0] });
        }
        hideCommitContextMenu();
    });

    const ctxBranches = document.getElementById('ctx-branches');

    if (ctxBranches) {
        ctxBranches.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleBranchesSubmenu(ctxBranches);
        });
    }

    const ctxCompareBranch = document.getElementById('ctx-compare-branch');

    if (ctxCompareBranch) {
        ctxCompareBranch.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleBranchesSubmenu(ctxCompareBranch, 'compare');
        });
    }

    const ctxCommitClearFilters = document.getElementById('ctx-commit-clear-filters');

    if (ctxCommitClearFilters) {
        ctxCommitClearFilters.addEventListener('click', () => {
            hideCommitContextMenu();
            clearAllFilters();
            resetCommitSort();
            resetFileSort();
            reloadCommits();
        });
    }

    const ctxCommitRefresh = document.getElementById('ctx-commit-refresh');

    if (ctxCommitRefresh) {
        ctxCommitRefresh.addEventListener('click', () => {
            hideCommitContextMenu();
            reloadCommits();
        });
    }
}
