// The changed-files table's right-click menu.
import type { FileChange } from '../src/types';
import { vscode, state, contextMenu } from './context';
import { renderFiles } from './files';
import { filterValues, dateFilterFrom, dateFilterTo } from './tables';
import { store } from './store';

// --- File context menu (shared) ---

export let contextFile: FileChange | null = null;

export function hasActiveFilters(): boolean {
    for (const v of Object.values(filterValues)) { if (v) return true; }
    for (const v of Object.values(dateFilterFrom)) { if (v) return true; }
    for (const v of Object.values(dateFilterTo)) { if (v) return true; }
    return false;
}

export function showContextMenuAt(e: MouseEvent, file: FileChange | null): void {
    e.preventDefault();
    e.stopPropagation();
    contextFile = file;
    contextMenu.style.display = 'block';
    contextMenu.style.left = `${e.clientX}px`;
    contextMenu.style.top = `${e.clientY}px`;

    const compareItem = document.getElementById('ctx-compare')!;
    const compareWorkingItem = document.getElementById('ctx-compare-working')!;
    const blameItem = document.getElementById('ctx-blame')!;
    const showLogItem = document.getElementById('ctx-show-file-log')!;
    const clearFiltersItem = document.getElementById('ctx-clear-filters');
    const viewContentsItem = document.getElementById('ctx-view-file-contents');
    const canViewContents = !!file && file.status !== 'D';

    if (file) {
        showLogItem.style.display = '';
        if (state.mode === 'log') {
            compareItem.style.display = store.selectedCommitShas.length >= 1 ? '' : 'none';
            compareWorkingItem.style.display = store.selectedCommitShas.length >= 1 ? '' : 'none';
            blameItem.style.display = store.selectedCommitShas.length >= 1 ? '' : 'none';
            if (viewContentsItem) viewContentsItem.style.display = (store.selectedCommitShas.length >= 1 && canViewContents) ? '' : 'none';
        } else if (state.mode === 'compare' && state.workingTree) {
            // These all resolve "the" commit via sha2, which a
            // working-tree compare doesn't have; double-click already
            // opens the diff against the working tree.
            compareItem.style.display = 'none';
            compareWorkingItem.style.display = 'none';
            blameItem.style.display = 'none';
            if (viewContentsItem) viewContentsItem.style.display = 'none';
        } else if (state.mode === 'compare') {
            compareItem.style.display = '';
            compareWorkingItem.style.display = '';
            blameItem.style.display = '';
            if (viewContentsItem) viewContentsItem.style.display = canViewContents ? '' : 'none';
        } else {
            // Unreachable in practice: this function is only ever invoked
            // from file-row/files-panel listeners (see call sites below),
            // and blame mode's HTML has neither, so state.mode is never
            // 'blame' here. Left in defensively rather than assuming the
            // call sites can never change.
            /* v8 ignore next 4 */
            compareItem.style.display = 'none';
            compareWorkingItem.style.display = 'none';
            blameItem.style.display = 'none';
            if (viewContentsItem) viewContentsItem.style.display = 'none';
        }
    } else {
        showLogItem.style.display = 'none';
        compareItem.style.display = 'none';
        compareWorkingItem.style.display = 'none';
        blameItem.style.display = 'none';
        if (viewContentsItem) viewContentsItem.style.display = 'none';
    }

    const openFileItem = document.getElementById('ctx-open-file');
    if (openFileItem) openFileItem.style.display = canViewContents ? '' : 'none';

    // ctx-copy-path/ctx-folder-view/ctx-clear-filters exist in both the log
    // and compare templates that actually reach this function (see above) -
    // same reasoning, the null case is blame-only and unreachable here.
    /* v8 ignore start */
    const copyPathItem = document.getElementById('ctx-copy-path');
    if (copyPathItem) copyPathItem.style.display = file ? '' : 'none';

    const folderViewItem = document.getElementById('ctx-folder-view');
    if (folderViewItem) {
        folderViewItem.style.display = '';
        folderViewItem.textContent = store.folderViewEnabled ? '✓ Folder View' : 'Folder View';
    }

    if (clearFiltersItem) {
        clearFiltersItem.style.display = '';
    }
    /* v8 ignore stop */

    // Log mode's own commit-list panel already has a Refresh entry
    // (ctx-commit-refresh, in #commit-context-menu) - this one is
    // redundant there, hence hidden. Compare mode has no commit-list
    // panel at all though, so this is its only one; hiding it
    // unconditionally (as this did before) left compare mode with no
    // working way to refresh from the menu at all - confirmed live, not
    // just inferred from the code, since the existing unit test for this
    // ('refreshes by re-requesting compare files') calls .click() on the
    // element directly, which fires regardless of its CSS display.
    const refreshItem = document.getElementById('ctx-refresh');
    const separator = contextMenu.querySelector('.context-menu-separator');
    if (refreshItem) refreshItem.style.display = state.mode === 'log' ? 'none' : '';
    if (separator) (separator as HTMLElement).style.display = '';

    clampMenu(contextMenu);
}

export function showFileContextMenu(e: MouseEvent, file: FileChange): void {
    showContextMenuAt(e, file);
}

export function hideFileContextMenu(): void {
    contextMenu.style.display = 'none';
    contextFile = null;
}

export function clampMenu(menu: HTMLElement): void {
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
        menu.style.left = `${window.innerWidth - rect.width}px`;
    }
    if (rect.bottom > window.innerHeight) {
        menu.style.top = `${window.innerHeight - rect.height}px`;
    }
}

// Resolves which commit's version of the selected file the file list is showing
export function resolveFileListSha(): string | null {
    return store.fileListCommitSha
        || (store.selectedCommitShas.length >= 1 ? store.selectedCommitShas[store.selectedCommitShas.length - 1] : null)
        || state.sha2
        || null;
}

export function initFileMenu(): void {
    // Compare with Previous
    document.getElementById('ctx-compare')!.addEventListener('click', () => {
        if (!contextFile) { hideFileContextMenu(); return; }
        const sha = resolveFileListSha();
        if (!sha) { hideFileContextMenu(); return; }

        // A compare's list covers a range, so its status and old path don't
        // describe this one commit; the extension looks them up.
        const ownFiles = state.mode === 'log';
        vscode.postMessage({
            type: 'compareWithPrevious',
            sha,
            parentSha: contextFile.parentSha,
            filePath: contextFile.path,
            oldPath: ownFiles ? contextFile.oldPath : undefined,
            status: ownFiles ? contextFile.status : undefined,
        });
        hideFileContextMenu();
    });

    // Compare with Working Tree
    document.getElementById('ctx-compare-working')!.addEventListener('click', () => {
        if (!contextFile) { hideFileContextMenu(); return; }
        const sha = resolveFileListSha();
        if (!sha) { hideFileContextMenu(); return; }

        vscode.postMessage({
            type: 'compareWithWorkingTree',
            sha,
            filePath: contextFile.path,
            oldPath: contextFile.oldPath,
            status: contextFile.status,
        });
        hideFileContextMenu();
    });

    // Blame
    document.getElementById('ctx-blame')!.addEventListener('click', () => {
        if (!contextFile) { hideFileContextMenu(); return; }
        const sha = resolveFileListSha();
        if (sha) {
            vscode.postMessage({
                type: 'blame',
                sha,
                filePath: contextFile.path,
            });
        }
        hideFileContextMenu();
    });

    // View File Contents
    const ctxViewFileContents = document.getElementById('ctx-view-file-contents');

    if (ctxViewFileContents) {
        ctxViewFileContents.addEventListener('click', () => {
            if (!contextFile) { hideFileContextMenu(); return; }
            const sha = resolveFileListSha();
            if (sha) {
                vscode.postMessage({
                    type: 'viewFileContents',
                    sha,
                    filePath: contextFile.path,
                });
            }
            hideFileContextMenu();
        });
    }

    // Open File (the working copy, not the file at that revision)
    document.getElementById('ctx-open-file')?.addEventListener('click', () => {
        if (contextFile) {
            vscode.postMessage({ type: 'openFile', filePath: contextFile.path });
        }
        hideFileContextMenu();
    });

    // Folder View toggle
    const ctxFolderView = document.getElementById('ctx-folder-view');

    if (ctxFolderView) {
        ctxFolderView.addEventListener('click', () => {
            store.folderViewEnabled = !store.folderViewEnabled;
            hideFileContextMenu();
            renderFiles();
        });
    }

    // Copy path
    const ctxCopyPath = document.getElementById('ctx-copy-path');

    if (ctxCopyPath) {
        ctxCopyPath.addEventListener('click', () => {
            if (contextFile) {
                navigator.clipboard.writeText(contextFile.path);
            }
            hideFileContextMenu();
        });
    }

    // Both modes: Show file log
    document.getElementById('ctx-show-file-log')!.addEventListener('click', () => {
        if (contextFile) {
            vscode.postMessage({
                type: 'showFileLog',
                filePath: contextFile.path,
            });
        }
        hideFileContextMenu();
    });
}
