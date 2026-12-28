// The <body> markup for each webview mode. Kept free of any `vscode` import so
// the webview tests render exactly what the extension ships rather than a
// hand-copied version that can drift from it.

export const LOG_BODY = `
    <div id="app">
        <div id="commit-list-panel" class="panel">
            <table id="commit-table">
                <thead><tr>
                    <th class="col-graph"></th>
                    <th class="col-sha" data-col="shortHash">SHA-1<span class="sort-arrow"></span></th>
                    <th class="col-message" data-col="subject">Message<span class="sort-arrow"></span></th>
                    <th class="col-author" data-col="authorName">Author<span class="sort-arrow"></span></th>
                    <th class="col-date" data-col="authorDate">Date<span class="sort-arrow"></span></th>
                </tr></thead>
                <tbody id="commit-tbody"></tbody>
            </table>
            <div id="load-more">Loading...</div>
        </div>
        <div class="resizer"></div>
        <div id="commit-detail-panel" class="panel">
            <div class="empty-state">Select a commit to view details</div>
        </div>
        <div class="resizer"></div>
        <div id="files-changed-panel" class="panel">
            <table id="files-table">
                <thead><tr>
                    <th class="col-path" data-col="path">Path<span class="sort-arrow"> ▲</span></th>
                    <th class="col-status" data-col="status">Status<span class="sort-arrow"></span></th>
                    <th class="col-additions" data-col="additions">+<span class="sort-arrow"></span></th>
                    <th class="col-deletions" data-col="deletions">-<span class="sort-arrow"></span></th>
                </tr></thead>
                <tbody id="files-tbody"></tbody>
            </table>
        </div>
    </div>
    <div id="context-menu" class="context-menu" style="display:none;">
        <div class="context-menu-item" id="ctx-show-file-log">Show File Log</div>
        <div class="context-menu-item" id="ctx-open-file">Open File</div>
        <div class="context-menu-item" id="ctx-compare">Compare with Previous</div>
        <div class="context-menu-item" id="ctx-compare-working">Compare with Working Tree</div>
        <div class="context-menu-item" id="ctx-view-file-contents">View File Contents</div>
        <div class="context-menu-item" id="ctx-blame">Blame</div>
        <div class="context-menu-item" id="ctx-copy-path">Copy Path</div>
        <div class="context-menu-separator"></div>
        <div class="context-menu-item" id="ctx-folder-view">Folder View</div>
        <div class="context-menu-separator"></div>
        <div class="context-menu-item" id="ctx-clear-filters" style="display:none;">Clear Filters</div>
        <div class="context-menu-item" id="ctx-refresh"><span>Refresh</span><span class="context-menu-hotkey">F5</span></div>
    </div>
    <div id="commit-context-menu" class="context-menu" style="display:none;">
        <div class="context-menu-item" id="ctx-compare-revisions">Compare Selected Commits</div>
        <div class="context-menu-item" id="ctx-compare-commit-working">Compare Commit with Working Tree</div>
        <div class="context-menu-item" id="ctx-compare-branch">Compare Branch with Working Tree ▸</div>
        <div class="context-menu-item" id="ctx-copy-sha">Copy SHA</div>
        <div class="context-menu-item" id="ctx-copy-message">Copy Commit Message</div>
        <div class="context-menu-separator" id="ctx-compare-separator"></div>
        <div class="context-menu-item" id="ctx-branches">Branches</div>
        <div class="context-menu-separator"></div>
        <div class="context-menu-item" id="ctx-commit-clear-filters" style="display:none;">Clear Filters</div>
        <div class="context-menu-item" id="ctx-commit-refresh"><span>Refresh</span><span class="context-menu-hotkey">F5</span></div>
    </div>
    <div id="branches-submenu" class="context-menu" style="display:none;"></div>
    <div id="commit-graph-tooltip" style="display:none;"></div>
`;

// `headline` is inserted as HTML - the caller escapes anything that came from
// the repository.
export function compareBody(headline: string): string {
    return `
    <div id="app" class="compare-mode">
        <div id="compare-header" class="compare-header">
            ${headline}
        </div>
        <div id="compare-details" class="compare-details">
            <div id="compare-detail-1" class="compare-detail-pane">
                <div class="empty-state">Loading...</div>
            </div>
            <div class="resizer-col" id="compare-resizer-col"></div>
            <div id="compare-detail-2" class="compare-detail-pane">
                <div class="empty-state">Loading...</div>
            </div>
        </div>
        <div class="resizer"></div>
        <div id="files-changed-panel" class="panel">
            <table id="files-table">
                <thead><tr>
                    <th class="col-path" data-col="path">Path<span class="sort-arrow"> ▲</span></th>
                    <th class="col-status" data-col="status">Status<span class="sort-arrow"></span></th>
                    <th class="col-additions" data-col="additions">+<span class="sort-arrow"></span></th>
                    <th class="col-deletions" data-col="deletions">-<span class="sort-arrow"></span></th>
                </tr></thead>
                <tbody id="files-tbody"></tbody>
            </table>
        </div>
    </div>
    <div id="context-menu" class="context-menu" style="display:none;">
        <div class="context-menu-item" id="ctx-show-file-log">Show File Log</div>
        <div class="context-menu-item" id="ctx-open-file">Open File</div>
        <div class="context-menu-item" id="ctx-compare" style="display:none;">Compare with Previous</div>
        <div class="context-menu-item" id="ctx-compare-working" style="display:none;">Compare with Working Tree</div>
        <div class="context-menu-item" id="ctx-view-file-contents">View File Contents</div>
        <div class="context-menu-item" id="ctx-blame">Blame</div>
        <div class="context-menu-item" id="ctx-copy-path">Copy Path</div>
        <div class="context-menu-separator"></div>
        <div class="context-menu-item" id="ctx-folder-view">Folder View</div>
        <div class="context-menu-separator"></div>
        <div class="context-menu-item" id="ctx-clear-filters" style="display:none;">Clear Filters</div>
        <div class="context-menu-item" id="ctx-refresh"><span>Refresh</span><span class="context-menu-hotkey">F5</span></div>
    </div>
`;
}

export const BLAME_BODY = `
    <div id="app" class="blame-mode">
        <div id="blame-main">
            <div id="blame-gutter-panel" class="panel">
                <table id="blame-gutter-table">
                    <tbody id="blame-gutter-tbody"></tbody>
                </table>
            </div>
            <div id="blame-code-panel" class="panel">
                <table id="blame-code-table">
                    <tbody id="blame-code-tbody"></tbody>
                </table>
            </div>
        </div>
        <div class="resizer-col" id="blame-resizer-col"></div>
        <div id="blame-commit-info" class="panel">
            <div class="empty-state">Hover over a revision to see commit details</div>
        </div>
    </div>
    <div id="context-menu" class="context-menu" style="display:none;">
        <div class="context-menu-item" id="ctx-show-file-log" style="display:none;">Show File Log</div>
        <div class="context-menu-item" id="ctx-open-file">Open File</div>
        <div class="context-menu-item" id="ctx-compare" style="display:none;">Compare with Previous</div>
        <div class="context-menu-item" id="ctx-compare-working" style="display:none;">Compare with Working Tree</div>
        <div class="context-menu-item" id="ctx-blame" style="display:none;">Blame</div>
        <div class="context-menu-item" id="ctx-copy-path" style="display:none;">Copy Path</div>
    </div>
`;
