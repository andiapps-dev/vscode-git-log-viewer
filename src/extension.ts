import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { GitLogPanel, useMergeBaseSetting } from './gitLogPanel';
import { DiffDocProvider } from './diffDocProvider';
import { GitService } from './gitService';
import { commonDirectory, nearestExistingDir } from './utils';

type CommandArg = vscode.Uri | { resourceUri?: vscode.Uri } | { rootUri?: vscode.Uri };

export function activate(context: vscode.ExtensionContext) {
    // install.sh side-loads a dev copy under another name, with its own ids in
    // the manifest (scripts/make-dev-manifest.js). It can't rewrite this code,
    // so work out which copy is running: each must register only its own ids.
    const isDev = context.extension.packageJSON.name === 'git-log-viewer-dev';
    const prefix = isDev ? 'gitLogViewerLocal' : 'gitLogViewer';
    if (isDev) {
        DiffDocProvider.scheme = 'git-log-viewer-local';
        GitLogPanel.viewType = 'gitLogViewerLocal';
    }
    const register = (suffix: string, handler: (...args: never[]) => unknown) => {
        context.subscriptions.push(vscode.commands.registerCommand(`${prefix}.${suffix}`, handler));
    };

    const gitService = new GitService();
    const diffProvider = new DiffDocProvider(gitService);

    // What a menu click was aimed at. Explorer and editor menus pass a Uri
    // (Explorer adds the whole selection as a second argument, ignored here);
    // Source Control passes resource states or the repository itself. The
    // Source Control folder menu passes one resource state per changed file
    // inside the folder rather than the folder, so several of them resolve to
    // the directory they share.
    const clickedUri = (args: (CommandArg | undefined)[]): vscode.Uri | undefined => {
        const [first] = args;
        if (first instanceof vscode.Uri) {
            return first;
        }
        const resources = args
            .map(a => (a as { resourceUri?: vscode.Uri } | undefined)?.resourceUri)
            .filter((u): u is vscode.Uri => !!u);
        if (resources.length > 1) {
            return vscode.Uri.file(commonDirectory(resources.map(u => u.fsPath)));
        }
        return resources[0] ?? (first as { rootUri?: vscode.Uri } | undefined)?.rootUri;
    };

    const handler = (...args: CommandArg[]) => {
        const target = clickedUri(args) || vscode.window.activeTextEditor?.document.uri;
        if (!target) {
            return;
        }
        GitLogPanel.createLogPanel(
            context.extensionUri,
            target.fsPath,
            gitService,
        );
    };

    // Root of the repository for a command run from the Command Palette, with
    // nothing clicked. Asks only when there's more than one workspace folder.
    const paletteRepoRoot = async (): Promise<vscode.Uri | undefined> => {
        const folders = vscode.workspace.workspaceFolders;
        const folder = folders && folders.length > 1
            ? await vscode.window.showWorkspaceFolderPick()
            : folders?.[0];
        if (folders?.length && !folder) {
            return undefined;
        }
        const start = folder?.uri.fsPath
            ?? (vscode.window.activeTextEditor && path.dirname(vscode.window.activeTextEditor.document.uri.fsPath));
        return start ? vscode.Uri.file(await gitService.getRepoRoot(start)) : undefined;
    };

    // Explorer/editor "Git Log > Compare with ..." commands: resolve a ref
    // (a fixed shortcut or the user's quick-pick choice), then diff it
    // against the working tree - scoped to the clicked folder (a compare
    // panel) or file (a plain diff editor).
    type RefPicker = (repoRoot: string, target: vscode.Uri) => Promise<string | undefined>;
    const makeCompareHandler = (pickRef: RefPicker) => async (...args: CommandArg[]) => {
        try {
            const target = args.length ? clickedUri(args) : await paletteRepoRoot();
            if (!target || target.scheme !== 'file') {
                return;
            }
            // A path that's gone from disk is one the user deleted (the
            // usual way to get here is right-clicking it in Source Control).
            const exists = fs.existsSync(target.fsPath);
            let isFile = exists && fs.statSync(target.fsPath).isFile();
            const repoRoot = await gitService.getRepoRoot(nearestExistingDir(target.fsPath));
            const ref = await pickRef(repoRoot, target);
            if (!ref) {
                return;
            }
            const relative = path.relative(repoRoot, target.fsPath);

            const useMergeBase = useMergeBaseSetting();
            const baseSha = await gitService.resolveCompareBase(repoRoot, ref, useMergeBase);
            if (!exists) {
                isFile = await gitService.getObjectType(repoRoot, baseSha, relative) !== 'tree';
            }

            if (isFile) {
                const leftUri = DiffDocProvider.encodeUri(repoRoot, baseSha, relative);
                const rightUri = exists ? target : vscode.Uri.parse(`${DiffDocProvider.scheme}:empty`);
                const suffix = useMergeBase ? ' (merge-base)' : '';
                await vscode.commands.executeCommand(
                    'vscode.diff', leftUri, rightUri,
                    `${path.basename(target.fsPath)} (${ref}${suffix} ↔ Working Tree)`,
                );
                return;
            }
            await GitLogPanel.compareRefWithWorkingTree(
                context.extensionUri, repoRoot, ref, gitService, relative || undefined,
            );
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            vscode.window.showErrorMessage(`Git Log Viewer: ${msg}`);
        }
    };

    const compareWithBranchHandler = makeCompareHandler(async (repoRoot, target) => {
        const [branches, tags, current] = await Promise.all([
            gitService.listBranches(repoRoot),
            gitService.listTags(repoRoot),
            gitService.getCurrentBranch(repoRoot),
        ]);
        const items: vscode.QuickPickItem[] = [
            { label: 'Branches', kind: vscode.QuickPickItemKind.Separator },
            // Comparing against the branch you're on can only ever show
            // uncommitted work - say so before it's picked.
            ...[...branches].sort((a, b) => Number(b === current) - Number(a === current)).map(b => ({
                label: b,
                iconPath: new vscode.ThemeIcon('git-branch'),
                description: b === current ? 'current branch: uncommitted changes only' : undefined,
            })),
            ...(tags.length ? [{ label: 'Tags', kind: vscode.QuickPickItemKind.Separator } as vscode.QuickPickItem] : []),
            ...tags.map(t => ({ label: t, iconPath: new vscode.ThemeIcon('tag') })),
        ];
        const pick = await vscode.window.showQuickPick(items, {
            title: `Compare ${path.basename(target.fsPath)} with Working Tree`,
            placeHolder: 'Select a branch or tag to compare against',
        });
        return pick?.label;
    });

    const compareWithDefaultBranchHandler = makeCompareHandler(async repoRoot => {
        const ref = await gitService.getDefaultBranch(repoRoot);
        if (!ref) {
            vscode.window.showWarningMessage(
                "Git Log Viewer: couldn't determine this repository's default branch (no origin/HEAD, and no main/master/develop/trunk). Use Compare with Branch or Tag… instead.",
            );
        }
        return ref ?? undefined;
    });

    const compareWithLatestTagHandler = makeCompareHandler(async repoRoot => {
        const tag = await gitService.getLatestTag(repoRoot);
        if (!tag) {
            vscode.window.showWarningMessage('Git Log Viewer: no tag is reachable from HEAD in this repository.');
        }
        return tag ?? undefined;
    });

    // In a single-folder workspace (the common case), the repo root has no
    // right-clickable row in the Explorer at all - it's only shown as the
    // panel's own title text, so explorer/context (which only ever fires on
    // an actual tree item) can never reach it. A multi-root workspace does
    // show each root as its own row with a working right-click already (the
    // handler above resolves it via resourceUri there), so this exists
    // specifically to cover the single-folder gap. VS Code has no supported
    // way to contribute a button into the built-in Explorer's own title bar
    // (a standing feature request - microsoft/vscode#108271 - never
    // shipped; contributes.menus["view/title"] silently does nothing for
    // workbench.explorer.fileView, confirmed live), so this is reachable
    // via the Command Palette and the status bar item set up below instead.
    const showRepoLogHandler = async () => {
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
            return;
        }
        const folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick();
        if (!folder) {
            return;
        }
        GitLogPanel.createLogPanel(
            context.extensionUri,
            folder.uri.fsPath,
            gitService,
        );
    };

    const lineHistoryHandler = async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.scheme !== 'file') {
            return;
        }
        const uri = editor.document.uri;
        const lineStart = editor.selection.start.line + 1;
        const lineEnd = editor.selection.end.line + 1;
        let repoRoot: string;
        try {
            repoRoot = await gitService.getRepoRoot(path.dirname(uri.fsPath));
        } catch {
            return;
        }
        const relativePath = path.relative(repoRoot, uri.fsPath);
        GitLogPanel.createLineHistoryPanel(
            context.extensionUri,
            repoRoot,
            relativePath,
            lineStart,
            lineEnd,
            gitService,
        );
    };

    // Always-visible, one-click way to reach the repo root's log regardless
    // of which panel is focused (Explorer, an editor, Source Control, ...) -
    // the actual fix for the single-folder Explorer gap described above,
    // since a status bar item is the standard, VS Code-supported
    // alternative to a (non-existent) Explorer title-bar button. Shown
    // whenever a workspace folder is open; showRepoLogHandler itself
    // degrades gracefully (via GitLogPanel's existing postError path) if
    // that folder turns out not to be a git repo, so this doesn't need to
    // duplicate the config.git.enabled/gitOpenRepositoryCount checks the
    // static menu contributions use.
    const repoLogStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    repoLogStatusBarItem.text = isDev ? '$(git-commit) Git Log (Dev)' : '$(git-commit) Git Log';
    repoLogStatusBarItem.tooltip = `Show Git Log for Repository Root${isDev ? ' (Dev)' : ''}`;
    repoLogStatusBarItem.command = `${prefix}.showRepoLog`;
    if (vscode.workspace.workspaceFolders?.length) {
        repoLogStatusBarItem.show();
    }

    register('showLog', handler);
    register('compareWithBranch', compareWithBranchHandler);
    register('compareWithDefaultBranch', compareWithDefaultBranchHandler);
    register('compareWithLatestTag', compareWithLatestTagHandler);
    register('showLineHistory', lineHistoryHandler);
    register('refresh', () => GitLogPanel.refreshActivePanel());
    register('showRepoLog', showRepoLogHandler);

    context.subscriptions.push(
        vscode.workspace.registerTextDocumentContentProvider(
            DiffDocProvider.scheme,
            diffProvider,
        ),
        repoLogStatusBarItem,
        vscode.workspace.onDidChangeWorkspaceFolders(() => {
            if (vscode.workspace.workspaceFolders?.length) {
                repoLogStatusBarItem.show();
            } else {
                repoLogStatusBarItem.hide();
            }
        }),
    );
}

export function deactivate() {}
