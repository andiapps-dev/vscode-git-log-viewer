// The changed-files table (log and compare modes).
import { sortArray, statusClass, statusLabel } from './utils';
import type { FileChange } from '../src/types';
import { vscode, state, filesTbody } from './context';
import { hasActiveFilters, showFileContextMenu } from './fileMenu';
import { applyFilters } from './tables';
import { store } from './store';

// --- Files list rendering (shared between both modes) ---

export function dirOf(filePath: string): string {
    const idx = filePath.lastIndexOf('/');
    return idx === -1 ? '(root)' : filePath.substring(0, idx);
}

export function baseNameOf(filePath: string): string {
    const idx = filePath.lastIndexOf('/');
    return idx === -1 ? filePath : filePath.substring(idx + 1);
}

export function groupKeyFor(file: FileChange, hasParentGroups: boolean): string {
    if (hasParentGroups && store.folderViewEnabled) return `${file.parentGroup || ''} — ${dirOf(file.path)}`;
    if (hasParentGroups) return file.parentGroup || '';
    return dirOf(file.path);
}

export function renderFiles(): void {
    const hasParentGroups = store.allFiles.some(f => f.parentGroup);
    const useGroups = hasParentGroups || store.folderViewEnabled;
    let sorted: FileChange[];
    if (useGroups) {
        const groups = new Map<string, FileChange[]>();
        for (const f of store.allFiles) {
            const key = groupKeyFor(f, hasParentGroups);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(f);
        }
        sorted = [];
        for (const files of groups.values()) {
            sorted.push(...sortArray(files, store.fileSortColumn, store.fileSortAsc));
        }
    } else {
        sorted = sortArray(store.allFiles, store.fileSortColumn, store.fileSortAsc);
    }
    filesTbody.innerHTML = '';
    // A blank table reads as "still loading" or "broken"; say it's neither.
    if (state.mode === 'compare' && store.allFiles.length === 0) {
        const row = document.createElement('tr');
        row.className = 'empty-row';
        const cell = document.createElement('td');
        cell.colSpan = 4;
        cell.className = 'empty-state';
        if (!state.workingTree) {
            cell.textContent = 'No differences between these commits';
        } else if (state.currentBranch) {
            // Against your own branch, "no differences" just means everything
            // is committed - not that it matches what's been pushed.
            cell.textContent = 'No uncommitted changes';
        } else {
            cell.textContent = `No differences from ${state.refLabel || 'this commit'}`;
        }
        row.appendChild(cell);
        filesTbody.appendChild(row);
        return;
    }
    let currentGroup: string | null = null;
    for (const file of sorted) {
        const key = useGroups ? groupKeyFor(file, hasParentGroups) : null;
        if (useGroups && key !== currentGroup) {
            currentGroup = key;
            const groupRow = document.createElement('tr');
            groupRow.className = 'group-header-row';
            const groupCell = document.createElement('td');
            groupCell.colSpan = 4;
            groupCell.className = 'group-header';
            groupCell.textContent = currentGroup || '';
            groupRow.appendChild(groupCell);
            filesTbody.appendChild(groupRow);
        }
        const tr = document.createElement('tr');
        tr.className = 'data-row';
        tr.dataset.path = file.path;
        tr.dataset.status = file.status;
        if (file.oldPath) {
            tr.dataset.oldPath = file.oldPath;
        }

        const tdPath = document.createElement('td');
        tdPath.className = 'col-path';
        const fullDisplayPath = file.status === 'R' && file.oldPath
            ? `${file.oldPath} → ${file.path}`
            : file.path;
        const shortDisplayPath = file.status === 'R' && file.oldPath
            ? `${baseNameOf(file.oldPath)} → ${baseNameOf(file.path)}`
            : baseNameOf(file.path);
        tdPath.textContent = store.folderViewEnabled ? shortDisplayPath : fullDisplayPath;
        tdPath.title = fullDisplayPath;
        tr.appendChild(tdPath);

        const tdStatus = document.createElement('td');
        tdStatus.className = `col-status status-${statusClass(file.status)}`;
        tdStatus.textContent = statusLabel(file.status);
        tr.appendChild(tdStatus);

        const tdAdd = document.createElement('td');
        tdAdd.className = 'col-additions';
        tdAdd.textContent = file.additions > 0 ? `+${file.additions}` : '0';
        tr.appendChild(tdAdd);

        const tdDel = document.createElement('td');
        tdDel.className = 'col-deletions';
        tdDel.textContent = file.deletions > 0 ? `-${file.deletions}` : '0';
        tr.appendChild(tdDel);

        tr.addEventListener('contextmenu', (e) => showFileContextMenu(e, file));
        tr.addEventListener('dblclick', () => {
            if (state.mode === 'compare') {
                vscode.postMessage({
                    type: 'compareFile',
                    filePath: file.path,
                    oldPath: file.oldPath,
                    status: file.status,
                });
            } else if (store.selectedCommitShas.length >= 1) {
                vscode.postMessage({
                    type: 'compareWithPrevious',
                    sha: store.selectedCommitShas[store.selectedCommitShas.length - 1],
                    parentSha: file.parentSha,
                    filePath: file.path,
                    oldPath: file.oldPath,
                    status: file.status,
                });
            }
        });
        filesTbody.appendChild(tr);
    }
    if (hasActiveFilters()) {
        applyFilters(false);
    }
}
