import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { GitService } from './gitService';
import { DiffDocProvider } from './diffDocProvider';
import { safeJsonStringify, nearestExistingDir } from './utils';
import { escapeHtml } from './escapeHtml';
import { LOG_BODY, BLAME_BODY, compareBody } from './webviewHtml';
import { MessageHandler } from './messageHandler';
import { InitialState } from './types';

const openPanels = new Map<string, GitLogPanel>();

export function useMergeBaseSetting(): boolean {
    return vscode.workspace.getConfiguration('gitLogViewer').get<boolean>('compareWithBranch.useMergeBase', true);
}

function getPageSize(): number {
    return vscode.workspace.getConfiguration('gitLogViewer').get<number>('pageSize', 100);
}

export class GitLogPanel {
    // The dev copy overrides this (see extension.ts).
    static viewType = 'gitLogViewer';

    private panel: vscode.WebviewPanel;
    private disposables: vscode.Disposable[] = [];
    private repoRoot: string = '';
    private initialState: InitialState;
    private ready: Promise<void> = Promise.resolve();
    private disposed = false;

    private constructor(
        private extensionUri: vscode.Uri,
        private gitService: GitService,
        panelTitle: string,
        initState: InitialState,
        private panelKey: string,
    ) {
        this.initialState = initState;
        this.panel = vscode.window.createWebviewPanel(
            GitLogPanel.viewType,
            panelTitle,
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist', 'webview')],
            },
        );

        this.panel.iconPath = new vscode.ThemeIcon('git-commit');
        this.panel.webview.html = this.getHtml();
        this.panel.webview.onDidReceiveMessage(
            msg => this.handleMessage(msg),
            null,
            this.disposables,
        );
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    }

    static createLogPanel(
        extensionUri: vscode.Uri,
        targetPath: string,
        gitService: GitService,
    ): void {
        const key = `log:${targetPath}`;
        const existing = openPanels.get(key);
        if (existing) {
            existing.panel.reveal();
            return;
        }
        const label = path.basename(targetPath);
        let isFile = false;
        try { isFile = fs.statSync(targetPath).isFile(); } catch { /* */ }
        const initState: InitialState = { mode: 'log', targetPath, isFile, pageSize: getPageSize() };
        const panel = new GitLogPanel(extensionUri, gitService, `Git Log: ${label}`, initState, key);
        openPanels.set(key, panel);
        panel.ready = panel.initRepoRoot(targetPath);
    }

    static createComparePanel(
        extensionUri: vscode.Uri,
        repoRoot: string,
        sha1: string,
        sha2: string,
        gitService: GitService,
        comparePath?: string,
    ): void {
        const key = `compare:${sha1}:${sha2}:${comparePath ?? ''}`;
        const existing = openPanels.get(key);
        if (existing) {
            existing.panel.reveal();
            return;
        }
        const short1 = sha1.substring(0, 8);
        const short2 = sha2.substring(0, 8);
        const title = `Compare: ${short1} ↔ ${short2}`;
        const initState: InitialState = { mode: 'compare', sha1, sha2, comparePath };
        const panel = new GitLogPanel(extensionUri, gitService, title, initState, key);
        panel.repoRoot = repoRoot;
        openPanels.set(key, panel);
    }

    // Resolve a branch/tag the user picked into the commit to diff against
    // (honouring the merge-base setting) and open the working-tree compare
    // panel for it. Throws if the ref doesn't resolve - callers surface it.
    static async compareRefWithWorkingTree(
        extensionUri: vscode.Uri,
        repoRoot: string,
        ref: string,
        gitService: GitService,
        comparePath?: string,
    ): Promise<void> {
        const useMergeBase = useMergeBaseSetting();
        const baseSha = await gitService.resolveCompareBase(repoRoot, ref, useMergeBase);
        GitLogPanel.createWorkingTreeComparePanel(
            extensionUri, repoRoot, baseSha, ref, gitService, comparePath, useMergeBase,
            ref === await gitService.getCurrentBranch(repoRoot),
        );
    }

    static createWorkingTreeComparePanel(
        extensionUri: vscode.Uri,
        repoRoot: string,
        baseSha: string,
        label: string,
        gitService: GitService,
        comparePath?: string,
        mergeBase = false,
        currentBranch = false,
    ): void {
        const key = `compare-wt:${baseSha}:${comparePath ?? ''}:${label}:${mergeBase}:${currentBranch}`;
        const existing = openPanels.get(key);
        if (existing) {
            existing.panel.reveal();
            return;
        }
        const scope = comparePath ? ` (${path.basename(comparePath)})` : '';
        const title = `Compare: ${label} ↔ Working Tree${scope}`;
        const initState: InitialState = {
            mode: 'compare', sha1: baseSha, workingTree: true, refLabel: label, mergeBase, comparePath, currentBranch,
        };
        const panel = new GitLogPanel(extensionUri, gitService, title, initState, key);
        panel.repoRoot = repoRoot;
        openPanels.set(key, panel);
    }

    static createFileLogPanel(
        extensionUri: vscode.Uri,
        repoRoot: string,
        filePath: string,
        gitService: GitService,
    ): void {
        const fullPath = path.join(repoRoot, filePath);
        const key = `log:${fullPath}`;
        const existing = openPanels.get(key);
        if (existing) {
            existing.panel.reveal();
            return;
        }
        const label = path.basename(filePath);
        const initState: InitialState = { mode: 'log', targetPath: fullPath, isFile: true, pageSize: getPageSize() };
        const panel = new GitLogPanel(extensionUri, gitService, `Git Log: ${label}`, initState, key);
        panel.repoRoot = repoRoot;
        openPanels.set(key, panel);
    }

    static createLineHistoryPanel(
        extensionUri: vscode.Uri,
        repoRoot: string,
        filePath: string,
        lineStart: number,
        lineEnd: number,
        gitService: GitService,
    ): void {
        const fullPath = path.join(repoRoot, filePath);
        const key = `lineHistory:${fullPath}:${lineStart}:${lineEnd}`;
        const existing = openPanels.get(key);
        if (existing) {
            existing.panel.reveal();
            return;
        }
        const label = path.basename(filePath);
        const rangeLabel = lineStart === lineEnd ? `${lineStart}` : `${lineStart}-${lineEnd}`;
        const initState: InitialState = {
            mode: 'log', targetPath: fullPath, isFile: true, lineStart, lineEnd, pageSize: getPageSize(),
        };
        const panel = new GitLogPanel(extensionUri, gitService, `Line History: ${label}:${rangeLabel}`, initState, key);
        panel.repoRoot = repoRoot;
        openPanels.set(key, panel);
    }

    static createBlamePanel(
        extensionUri: vscode.Uri,
        repoRoot: string,
        sha: string,
        filePath: string,
        gitService: GitService,
    ): void {
        const key = `blame:${sha}:${filePath}`;
        const existing = openPanels.get(key);
        if (existing) {
            existing.panel.reveal();
            return;
        }
        const label = path.basename(filePath);
        const initState: InitialState = { mode: 'blame', blameSha: sha, blameFilePath: filePath };
        const panel = new GitLogPanel(extensionUri, gitService, `Blame: ${label}`, initState, key);
        panel.repoRoot = repoRoot;
        openPanels.set(key, panel);
    }

    // Backs the F5 keybinding (contributes.keybindings in package.json,
    // scoped to `activeWebviewPanelId == 'gitLogViewer'` so it only fires
    // while one of this extension's own panels is focused, never
    // interfering with VS Code's own F5/debugging binding elsewhere -
    // and, being a real contributed keybinding rather than a hardcoded
    // listener inside the webview, it's rebindable by the user like any
    // other command, via Keyboard Shortcuts or keybindings.json). Several
    // panels can be open at once (File Log, Folder View, a Compare tab,
    // ...), so this finds whichever one is actually active rather than
    // assuming there's only one.
    static refreshActivePanel(): void {
        for (const panel of openPanels.values()) {
            if (panel.panel.active) {
                panel.panel.webview.postMessage({ type: 'refresh' });
                return;
            }
        }
    }

    private async initRepoRoot(targetPath: string): Promise<void> {
        try {
            this.repoRoot = await this.gitService.getRepoRoot(nearestExistingDir(targetPath));
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            this.postError(`Failed to find git repository: ${msg}`);
        }
    }

    private async handleMessage(msg: unknown): Promise<void> {
        await this.ready;
        await this.getMessageHandler().handle(msg);
    }

    private messageHandler?: MessageHandler;

    private getMessageHandler(): MessageHandler {
        if (!this.messageHandler) {
            this.messageHandler = new MessageHandler(
                this.gitService,
                { postMessage: msg => this.send(msg) },
                {
                    openDiff: (leftSha, rightSha, filePath, oldPath, status) =>
                        this.openDiff(leftSha, rightSha, filePath, oldPath, status),
                    openDiffWithWorkingTree: (sha, filePath, status) =>
                        this.openDiffWithWorkingTree(sha, filePath, status),
                    openFileContents: (sha, filePath) =>
                        this.openFileContents(sha, filePath),
                    openWorkingFile: filePath => this.openWorkingFile(filePath),
                    copyText: async text => { await vscode.env.clipboard.writeText(text); },
                },
                {
                    createBlamePanel: (sha, filePath) =>
                        GitLogPanel.createBlamePanel(this.extensionUri, this.repoRoot, sha, filePath, this.gitService),
                    createComparePanel: (sha1, sha2, comparePath) =>
                        GitLogPanel.createComparePanel(this.extensionUri, this.repoRoot, sha1, sha2, this.gitService, comparePath),
                    createWorkingTreeComparePanel: (sha, label, comparePath) =>
                        GitLogPanel.createWorkingTreeComparePanel(this.extensionUri, this.repoRoot, sha, label, this.gitService, comparePath),
                    createRefWorkingTreeComparePanel: (ref, comparePath) =>
                        GitLogPanel.compareRefWithWorkingTree(this.extensionUri, this.repoRoot, ref, this.gitService, comparePath)
                            .catch((e: unknown) => this.postError(e instanceof Error ? e.message : String(e))),
                    createFileLogPanel: filePath =>
                        GitLogPanel.createFileLogPanel(this.extensionUri, this.repoRoot, filePath, this.gitService),
                },
                this.repoRoot,
                this.initialState,
            );
        }
        return this.messageHandler;
    }

    private async openDiff(
        leftSha: string,
        rightSha: string,
        filePath: string,
        oldPath?: string,
        status?: string,
    ): Promise<void> {
        const leftPath = status === 'R' && oldPath ? oldPath : filePath;
        const leftUri = status === 'A'
            ? vscode.Uri.parse(`${DiffDocProvider.scheme}:empty`)
            : DiffDocProvider.encodeUri(this.repoRoot, leftSha, leftPath);
        const rightUri = status === 'D'
            ? vscode.Uri.parse(`${DiffDocProvider.scheme}:empty`)
            : DiffDocProvider.encodeUri(this.repoRoot, rightSha, filePath);

        const short1 = leftSha.substring(0, 8);
        const short2 = rightSha.substring(0, 8);
        const title = `${path.basename(filePath)} (${short1} ↔ ${short2})`;

        await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
    }

    private async openDiffWithWorkingTree(
        sha: string,
        filePath: string,
        status?: string,
    ): Promise<void> {
        const leftUri = status === 'D'
            ? vscode.Uri.parse(`${DiffDocProvider.scheme}:empty`)
            : DiffDocProvider.encodeUri(this.repoRoot, sha, filePath);
        const fullPath = path.join(this.repoRoot, filePath);
        const rightUri = fs.existsSync(fullPath)
            ? vscode.Uri.file(fullPath)
            : vscode.Uri.parse(`${DiffDocProvider.scheme}:empty`);

        const shortSha = sha.substring(0, 8);
        const title = `${path.basename(filePath)} (${shortSha} ↔ Working Tree)`;

        await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
    }

    private async openFileContents(sha: string, filePath: string): Promise<void> {
        const uri = DiffDocProvider.encodeUri(this.repoRoot, sha, filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: false });
    }

    private async openWorkingFile(filePath: string): Promise<void> {
        const fullPath = path.join(this.repoRoot, filePath);
        if (!fs.existsSync(fullPath)) {
            vscode.window.showInformationMessage(`Git Log Viewer: ${filePath} is not in your working tree any more.`);
            return;
        }
        await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(fullPath));
    }

    private postError(message: string): void {
        this.send({ type: 'error', message });
    }

    // Git can still be working when the user closes the tab, and touching a
    // disposed webview throws.
    private send(message: unknown): void {
        if (!this.disposed) this.panel.webview.postMessage(message);
    }

    private dispose(): void {
        this.disposed = true;
        openPanels.delete(this.panelKey);
        for (const d of this.disposables) {
            d.dispose();
        }
    }

    private getHtml(): string {
        const webview = this.panel.webview;
        const asset = (name: string) => webview.asWebviewUri(
            vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', name),
        );
        const nonce = getNonce();

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy"
          content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
    <link rel="stylesheet" href="${asset('styles.css')}">
</head>
<body>${this.getBody()}    <script nonce="${nonce}">var initialState = ${safeJsonStringify(this.initialState)};</script>
    <script nonce="${nonce}" src="${asset('main.js')}"></script>
</body>
</html>`;
    }

    private getBody(): string {
        switch (this.initialState.mode) {
            case 'compare':
                return compareBody(this.getCompareHeadline());
            case 'blame':
                return BLAME_BODY;
            default:
                return LOG_BODY;
        }
    }

    private getCompareHeadline(): string {
        const short1 = this.initialState.sha1?.substring(0, 8) || '';
        const short2 = this.initialState.sha2?.substring(0, 8) || '';
        const headline = this.initialState.workingTree
            ? `Comparing ${this.initialState.mergeBase ? 'merge-base with ' : ''}<span class="detail-sha">${escapeHtml(this.initialState.refLabel || short1)}</span>${this.initialState.refLabel && this.initialState.refLabel !== short1 ? ` (<span class="detail-sha">${short1}</span>)` : ''} ↔ <span class="detail-sha">Working Tree</span>`
            : `Comparing <span class="detail-sha">${short1}</span> ↔ <span class="detail-sha">${short2}</span>`;
        return headline;
    }
}

function getNonce(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
        text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
}
