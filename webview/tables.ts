// Sorting, filtering and resizing for the tables and panels.
import { sortArray } from './utils';
import type { Commit, FileChange } from '../src/types';
import { state, commitTbody } from './context';
import { renderCommitGraph } from './graphView';
import { renderCommits, selectFirstVisibleCommit, autoLoadIfNeeded, reloadCommits } from './commitList';
import { renderFiles } from './files';
import { store } from './store';

// --- Sorting ---

export function updateSortArrows(tableId: string, column: string, asc: boolean): void {
    const table = document.getElementById(tableId);
    if (!table) return;
    table.querySelectorAll('th .sort-arrow').forEach(el => el.textContent = '');
    const th = table.querySelector(`th[data-col="${column}"]`);
    if (th) {
        const arrow = th.querySelector('.sort-arrow');
        if (arrow) {
            arrow.textContent = asc ? ' ▲' : ' ▼';
        }
    }
}

export function initColumnResizers(): void {
    document.querySelectorAll('th[data-col]').forEach(th => {
        const resizer = document.createElement('div');
        resizer.className = 'col-resizer';
        th.appendChild(resizer);

        let startX = 0;
        let startWidth = 0;

        resizer.addEventListener('mousedown', (e: Event) => {
            const me = e as MouseEvent;
            me.stopPropagation();
            me.preventDefault();
            store.columnResizing = true;
            startX = me.clientX;
            startWidth = (th as HTMLElement).offsetWidth;
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        });

        resizer.addEventListener('dblclick', (e: Event) => {
            e.stopPropagation();
            autoExpandColumn(th as HTMLElement);
        });

        function onMouseMove(e: MouseEvent): void {
            const delta = e.clientX - startX;
            const newWidth = Math.max(40, startWidth + delta);
            (th as HTMLElement).style.width = `${newWidth}px`;
        }

        function onMouseUp(): void {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            setTimeout(() => { store.columnResizing = false; }, 0);
        }
    });
}

export function autoExpandColumn(th: HTMLElement): void {
    const table = th.closest('table');
    if (!table) return;
    const colIndex = Array.from(th.parentElement!.children).indexOf(th);
    let maxWidth = th.scrollWidth;
    table.querySelectorAll('tbody tr').forEach(row => {
        const cell = row.children[colIndex] as HTMLElement;
        if (cell) {
            maxWidth = Math.max(maxWidth, cell.scrollWidth + 16);
        }
    });
    th.style.width = `${Math.min(maxWidth, 600)}px`;
}

initColumnResizers();

// --- Column filtering ---

export const filterValues: Record<string, string> = {};

export const dateFilterFrom: Record<string, string> = {};

export const dateFilterTo: Record<string, string> = {};

export const dateColumns = ['authorDate'];

export const noFilterColumns = ['additions', 'deletions'];

export function initColumnFilters(): void {
    document.querySelectorAll('thead').forEach(thead => {
        const headerRow = thead.querySelector('tr');
        if (!headerRow) return;
        const filterRow = document.createElement('tr');
        filterRow.className = 'filter-row';
        headerRow.querySelectorAll('th').forEach(th => {
            const td = document.createElement('td');
            td.className = 'filter-cell';
            const col = (th as HTMLElement).dataset.col || '';
            if (col && noFilterColumns.includes(col)) {
                // no filter for these columns
            } else if (col && dateColumns.includes(col)) {
                const wrapper = document.createElement('div');
                wrapper.className = 'date-filter-wrapper';
                const fromInput = document.createElement('input');
                fromInput.type = 'date';
                fromInput.className = 'filter-input filter-date';
                fromInput.title = 'From date';
                fromInput.addEventListener('input', () => {
                    dateFilterFrom[col] = fromInput.value;
                    if (state.mode === 'log') reloadCommits();
                    else applyFilters();
                });
                fromInput.addEventListener('click', (e) => e.stopPropagation());
                const toInput = document.createElement('input');
                toInput.type = 'date';
                toInput.className = 'filter-input filter-date';
                toInput.title = 'To date';
                toInput.addEventListener('input', () => {
                    dateFilterTo[col] = toInput.value;
                    if (state.mode === 'log') reloadCommits();
                    else applyFilters();
                });
                toInput.addEventListener('click', (e) => e.stopPropagation());
                wrapper.appendChild(fromInput);
                wrapper.appendChild(toInput);
                td.appendChild(wrapper);
            } else if (col) {
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'filter-input';
                input.placeholder = 'Filter...';
                input.dataset.col = col;
                input.addEventListener('input', () => {
                    filterValues[col] = input.value.toLowerCase();
                    const isCommitFilter = input.closest('#commit-table') !== null;
                    applyFilters(isCommitFilter);
                    if (isCommitFilter) autoLoadIfNeeded();
                });
                input.addEventListener('click', (e) => e.stopPropagation());
                td.appendChild(input);
            }
            filterRow.appendChild(td);
        });
        thead.appendChild(filterRow);
    });
}

export function applyFilters(autoSelect: boolean = true): void {
    document.querySelectorAll('tbody').forEach(tbody => {
        const id = tbody.id;
        if (id === 'blame-gutter-tbody' || id === 'blame-code-tbody') return;
        tbody.querySelectorAll('tr.data-row').forEach(row => {
            const cells = row.querySelectorAll('td');
            const thead = row.closest('table')?.querySelector('thead tr');
            if (!thead) return;
            let visible = true;
            // Every <th> (not just ones with data-col) - `i` has to stay
            // aligned with `cells`' real DOM position for cells[i] below to
            // read the right column. The graph column has no data-col (it's
            // not filterable) but is still a real cell each row has, so
            // querying th[data-col] here would skip it and shift every
            // following index left by one - filtering the wrong columns
            // against each other's values.
            const ths = thead.querySelectorAll('th');
            ths.forEach((th, i) => {
                const col = (th as HTMLElement).dataset.col || '';
                if (!col) {
                    // No filter applies to this column (graph, or any
                    // future non-data column) - never hides a row on its
                    // own.
                    return;
                }
                if (dateColumns.includes(col)) {
                    // In log mode, date filtering is handled server-side via --since/--until.
                    // dateColumns is just ['authorDate'], and that column only ever exists on
                    // the commit table, which only ever exists in log mode - so this branch
                    // is unreachable with the current HTML templates. Left in as a guard
                    // against future non-log tables gaining a date column, rather than
                    // deleted, but that also means it can't be exercised by any real test.
                    /* v8 ignore next 12 */
                    if (state.mode !== 'log') {
                        const rawDate = (cells[i] as HTMLElement)?.dataset.rawDate || '';
                        const cellDate = rawDate ? new Date(rawDate) : null;
                        if (!cellDate || isNaN(cellDate.getTime())) return;
                        const from = dateFilterFrom[col];
                        const to = dateFilterTo[col];
                        if (from) {
                            const fromDate = new Date(from + 'T00:00:00');
                            if (cellDate < fromDate) visible = false;
                        }
                        if (to) {
                            const toDate = new Date(to + 'T23:59:59');
                            if (cellDate > toDate) visible = false;
                        }
                    }
                } else {
                    const filter = filterValues[col];
                    if (filter && cells[i]) {
                        const text = (cells[i] as HTMLElement).textContent?.toLowerCase() || '';
                        if (!text.includes(filter)) {
                            visible = false;
                        }
                    }
                }
            });
            row.classList.toggle('filtered-out', !visible);
        });
    });

    if (autoSelect && commitTbody) {
        store.selectedCommitShas.length = 0;
        selectFirstVisibleCommit();
    }

    // renderCommits() calls this itself when there's an active filter to
    // reapply, so it already re-renders the graph afterward in that path -
    // but applyFilters() also runs on its own on every filter keystroke
    // (see initColumnFilters()'s text-input listener), which never goes
    // through renderCommits() at all. Without this, typing into a filter
    // would leave the graph showing the previous filtered-out state until
    // the next full re-render.
    if (state.mode === 'log') {
        const sorted = store.commitSortColumn
            ? sortArray(store.allCommits, store.commitSortColumn, store.commitSortAsc)
            : store.allCommits;
        renderCommitGraph(sorted);
    }
}

initColumnFilters();

export function initSortHandlers(): void {
    // --- Column sorting handlers ---

    document.querySelectorAll('#commit-table th[data-col]').forEach(th => {
        th.addEventListener('click', () => {
            if (store.columnResizing) return;
            const col = (th as HTMLElement).dataset.col as keyof Commit;
            if (store.commitSortColumn === col) {
                store.commitSortAsc = !store.commitSortAsc;
            } else {
                store.commitSortColumn = col;
                store.commitSortAsc = true;
            }
            updateSortArrows('commit-table', col, store.commitSortAsc);
            renderCommits();
        });
    });

    document.querySelectorAll('#files-table th[data-col]').forEach(th => {
        th.addEventListener('click', () => {
            if (store.columnResizing) return;
            const col = (th as HTMLElement).dataset.col as keyof FileChange;
            if (store.fileSortColumn === col) {
                store.fileSortAsc = !store.fileSortAsc;
            } else {
                store.fileSortColumn = col;
                store.fileSortAsc = true;
            }
            updateSortArrows('files-table', col, store.fileSortAsc);
            renderFiles();
        });
    });
}

export function initResizingAndFilters(): void {
    // --- Panel resizing ---

    document.querySelectorAll('.resizer').forEach(resizer => {
        let startY = 0;
        let startRows: number[] = [];

        const el = resizer as HTMLElement;
        const app = document.getElementById('app')!;

        el.addEventListener('mousedown', (e: Event) => {
            const me = e as MouseEvent;
            startY = me.clientY;
            const computed = getComputedStyle(app);
            startRows = computed.gridTemplateRows.split(' ').map(v => parseFloat(v));
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
            e.preventDefault();
        });

        function onMouseMove(e: MouseEvent): void {
            const resizerIndex = Array.from(app.children).indexOf(el);
            const panelAbove = resizerIndex - 1;
            const panelBelow = resizerIndex + 1;
            const delta = e.clientY - startY;
            const newRows = [...startRows];
            newRows[panelAbove] = Math.max(50, startRows[panelAbove] + delta);
            newRows[panelBelow] = Math.max(50, startRows[panelBelow] - delta);
            app.style.gridTemplateRows = newRows.map(v => `${v}px`).join(' ');
        }

        function onMouseUp(): void {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        }
    });

    // --- Column (vertical) panel resizing ---

    document.querySelectorAll('.resizer-col').forEach(resizer => {
        let startX = 0;
        let startCols: number[] = [];

        const el = resizer as HTMLElement;
        const parent = el.parentElement!;

        el.addEventListener('mousedown', (e: Event) => {
            const me = e as MouseEvent;
            startX = me.clientX;
            const computed = getComputedStyle(parent);
            startCols = computed.gridTemplateColumns.split(' ').map(v => parseFloat(v));
            document.addEventListener('mousemove', onColMove);
            document.addEventListener('mouseup', onColUp);
            e.preventDefault();
        });

        function onColMove(e: MouseEvent): void {
            const resizerIndex = Array.from(parent.children).indexOf(el);
            const panelLeft = resizerIndex - 1;
            const panelRight = resizerIndex + 1;
            const delta = e.clientX - startX;
            const newCols = [...startCols];
            newCols[panelLeft] = Math.max(50, startCols[panelLeft] + delta);
            newCols[panelRight] = Math.max(50, startCols[panelRight] - delta);
            parent.style.gridTemplateColumns = newCols.map(v => `${v}px`).join(' ');
        }

        function onColUp(): void {
            document.removeEventListener('mousemove', onColMove);
            document.removeEventListener('mouseup', onColUp);
        }
    });
}
