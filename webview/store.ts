// State shared between the webview modules. An object rather than exported
// `let`s, which other modules could read but not assign.
import type { Commit, FileChange } from '../src/types';

export const store = {
    allCommits: [] as Commit[],
    // Only ever populated for a path-scoped view's first page (see
    // renderCommitGraph()'s use of it) - real, unscoped parent-hash data the
    // commit graph needs to connect around commits `allCommits` itself never
    // returns. Stays empty for the main (unscoped) log, which never needs it.
    graphEdges: [] as Commit[],
    allFiles: [] as FileChange[],
    selectedCommitShas: [] as string[],
    fileListCommitSha: null as string | null,
    hasMore: true,
    loading: false,
    // Id of the newest requestCommits; replies to older ones are dropped.
    requestId: 0,
    // Tracks the sha of the most recent requestCommitDetails call, so a
    // commitDetailsLoaded response can be dropped if it's not for the current
    // selection. Typing quickly into a commit-list filter re-selects the first
    // visible row on every keystroke, firing one request per keystroke; without
    // this guard, an intermediate row's response arriving after the final one
    // silently overwrites the detail panel/file list with the wrong commit.
    latestRequestedDetailSha: null as string | null,
    folderViewEnabled: false,
    commitSortColumn: null as keyof Commit | null,
    commitSortAsc: false,
    fileSortColumn: 'path' as keyof FileChange,
    fileSortAsc: true,
    // --- Branches submenu (log mode) ---
    allBranchesSelected: false,
    selectedBranches: [] as string[],
    branchList: null as string[] | null,
    tagList: [] as string[],
    // --- Column resizing ---
    columnResizing: false,
};
