export interface Commit {
    hash: string;
    shortHash: string;
    subject: string;
    authorName: string;
    authorDate: string;
    refs: string;
    // Full parent hashes (git %P), space-separated in raw git output - empty
    // for a root commit, 2+ entries for a merge. Feeds the commit-graph lane
    // layout in webview/graph.ts; unrelated to the flat log-list rendering.
    parentHashes: string[];
}

export interface CommitDetail {
    hash: string;
    shortHash: string;
    authorName: string;
    authorEmail: string;
    authorDate: string;
    body: string;
}

export interface FileChange {
    path: string;
    oldPath?: string;
    status: string;
    additions: number;
    deletions: number;
    parentGroup?: string;
    /** Merge commits only: the parent this entry is a diff against. */
    parentSha?: string;
}

export type WebviewMode = 'log' | 'compare' | 'blame';

export interface InitialState {
    mode: WebviewMode;
    targetPath?: string;
    isFile?: boolean;
    sha1?: string;
    sha2?: string;
    /** Repo-relative path the compare is scoped to (compare mode only). */
    comparePath?: string;
    /** Compare mode: sha1 against the working tree instead of against sha2. */
    workingTree?: boolean;
    /** Compare mode + workingTree: the branch/tag name the user picked, for display. */
    refLabel?: string;
    /** Compare mode + workingTree: refLabel is the checked-out branch. */
    currentBranch?: boolean;
    /** Compare mode + workingTree: sha1 is the merge-base of refLabel and HEAD. */
    mergeBase?: boolean;
    blameSha?: string;
    blameFilePath?: string;
    lineStart?: number;
    lineEnd?: number;
    pageSize?: number;
}

export interface BlameLineData {
    sha: string;
    shortSha: string;
    author: string;
    authorEmail: string;
    timestamp: number;
    date: string;
    summary: string;
    lineNo: number;
    content: string;
}

export interface RequestCommitsMessage {
    type: 'requestCommits';
    offset: number;
    count: number;
    after?: string;
    before?: string;
    branches?: 'all' | string[];
    /** Echoed in the reply, so one for a superseded request can be dropped. */
    requestId?: number;
}

export interface RequestBranchesMessage {
    type: 'requestBranches';
}

export interface RequestCommitRefsMessage {
    type: 'requestCommitRefs';
    sha: string;
}

export interface RequestCommitDetailsMessage {
    type: 'requestCommitDetails';
    sha: string;
}

export interface CompareWithPreviousMessage {
    type: 'compareWithPrevious';
    sha: string;
    parentSha?: string;
    filePath: string;
    oldPath?: string;
    /** Absent when the file list isn't the commit's own, as in a compare. */
    status?: string;
}

export interface CompareWithWorkingTreeMessage {
    type: 'compareWithWorkingTree';
    sha: string;
    filePath: string;
    oldPath?: string;
    status: string;
}

export interface ViewFileContentsMessage {
    type: 'viewFileContents';
    sha: string;
    filePath: string;
}

export interface BlameMessage {
    type: 'blame';
    sha: string;
    filePath: string;
}

export interface CompareRevisionsMessage {
    type: 'compareRevisions';
    sha1: string;
    sha2: string;
}

export interface RequestCompareFilesMessage {
    type: 'requestCompareFiles';
}

export interface CompareFileMessage {
    type: 'compareFile';
    filePath: string;
    oldPath?: string;
    status: string;
}

export interface CompareCommitWithWorkingTreeMessage {
    type: 'compareCommitWithWorkingTree';
    sha: string;
}

export interface CompareBranchWithWorkingTreeMessage {
    type: 'compareBranchWithWorkingTree';
    ref: string;
}

export interface CopyCommitMessageMessage {
    type: 'copyCommitMessage';
    sha: string;
}

export interface OpenFileMessage {
    type: 'openFile';
    filePath: string;
}

export interface ShowFileLogMessage {
    type: 'showFileLog';
    filePath: string;
}

export interface RequestBlameDataMessage {
    type: 'requestBlameData';
}

export interface CommitsLoadedMessage {
    type: 'commitsLoaded';
    commits: Commit[];
    hasMore: boolean;
    // Only present for a path-scoped request's first page (File Log,
    // Folder View) - real, unscoped parent-hash data the commit graph
    // needs to connect around commits `commits` itself never returns (git
    // log -- path never includes commits that didn't touch that path,
    // even though they're real intermediate parents of ones that did).
    // Absent entirely for the main (unscoped) log, which never needs it.
    graphEdges?: Commit[];
}

export interface BranchesLoadedMessage {
    type: 'branchesLoaded';
    branches: string[];
    tags: string[];
}

export interface CommitRefsLoadedMessage {
    type: 'commitRefsLoaded';
    sha: string;
    branches: string[];
    tags: string[];
}

export interface CommitDetailsLoadedMessage {
    type: 'commitDetailsLoaded';
    detail: CommitDetail;
    files: FileChange[];
}

export interface CompareFilesLoadedMessage {
    type: 'compareFilesLoaded';
    files: FileChange[];
    detail1: CommitDetail;
    /** Absent when comparing against the working tree. */
    detail2?: CommitDetail;
}

export interface BlameDataLoadedMessage {
    type: 'blameDataLoaded';
    lines: BlameLineData[];
    commits: Record<string, CommitDetail>;
}

export interface ErrorMessage {
    type: 'error';
    message: string;
    /** The webview request that failed, when one did. */
    request?: string;
}

export interface RefreshMessage {
    type: 'refresh';
}
