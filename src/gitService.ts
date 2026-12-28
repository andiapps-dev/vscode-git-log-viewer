import { execFile } from 'child_process';
import { promises as fsp } from 'fs';
import * as nodePath from 'path';
import { Commit, CommitDetail, FileChange, BlameLineData } from './types';

const RECORD_SEP = '\x1e';
const MAX_BUFFER = 10 * 1024 * 1024;

function exec(args: string[], cwd: string): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile('git', ['--literal-pathspecs', ...args], { cwd, maxBuffer: MAX_BUFFER }, (err, stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message));
            } else {
                resolve(stdout);
            }
        });
    });
}

// Parses `git diff[-tree] --name-status -z` alongside the matching
// `--numstat -z`. Always -z: without it git C-quotes non-ASCII paths
// ("caf\303\251.txt") and abbreviates renames ("src/{ => sub}/b.txt"),
// neither of which is a path that can be opened.
export function parseStatusAndNumstat(statusOut: string, numstatOut: string): FileChange[] {
    // status\0path\0, or for a rename/copy: status\0old\0new\0
    const statusMap = new Map<string, { status: string; oldPath?: string }>();
    const statusFields = statusOut.split('\0');
    for (let i = 0; i < statusFields.length && statusFields[i];) {
        const code = statusFields[i++];
        if (code.startsWith('R') || code.startsWith('C')) {
            const oldPath = statusFields[i++];
            statusMap.set(statusFields[i++], { status: code[0], oldPath });
        } else {
            statusMap.set(statusFields[i++], { status: code });
        }
    }

    // add\tdel\tpath\0, or for a rename/copy: add\tdel\t\0old\0new\0
    const files: FileChange[] = [];
    const numstatFields = numstatOut.split('\0');
    for (let i = 0; i < numstatFields.length && numstatFields[i];) {
        const [added, deleted, ...rest] = numstatFields[i++].split('\t');
        // A path may itself contain a tab, so rejoin whatever's left.
        let filePath = rest.join('\t');
        if (!filePath) {
            i++; // old path - already recorded from the status output
            filePath = numstatFields[i++];
        }
        const info = statusMap.get(filePath) || { status: 'M' };
        files.push({
            path: filePath,
            oldPath: info.oldPath,
            status: info.status,
            additions: added === '-' ? 0 : parseInt(added, 10),
            deletions: deleted === '-' ? 0 : parseInt(deleted, 10),
        });
    }
    return files;
}

// Line count for an untracked file's "+N" column. Binary or very large
// files report 0 (git's numstat shows "-" for binary too) rather than
// reading them whole.
async function countTextLines(file: string): Promise<number> {
    try {
        const st = await fsp.stat(file);
        if (!st.isFile() || st.size > 2 * 1024 * 1024) return 0;
        const buf = await fsp.readFile(file);
        if (buf.includes(0)) return 0;
        if (buf.length === 0) return 0;
        let n = 0;
        for (const b of buf) if (b === 10) n++;
        return buf[buf.length - 1] === 10 ? n : n + 1;
    } catch {
        return 0;
    }
}

export function parseLogOutput(out: string): Commit[] {
    if (!out.trim()) {
        return [];
    }
    return out.trim().split('\n').map(line => {
        const parts = line.split(RECORD_SEP);
        return {
            hash: parts[0],
            shortHash: parts[1],
            subject: parts[2],
            authorName: parts[3],
            authorDate: parts[4],
            refs: parts[5] || '',
            // %P is space-separated, empty string for a root commit (no
            // parents) - split() on an empty string yields [''], not [], so
            // filter that out rather than ending up with a single bogus
            // "parent hash" of ''.
            parentHashes: (parts[6] || '').split(' ').filter(Boolean),
        };
    });
}

export function parseCommitDetail(out: string): CommitDetail {
    const parts: string[] = [];
    let remaining = out;
    for (let i = 0; i < 5; i++) {
        const idx = remaining.indexOf(RECORD_SEP);
        parts.push(remaining.substring(0, idx));
        remaining = remaining.substring(idx + 1);
    }
    parts.push(remaining.trim());
    return {
        hash: parts[0],
        shortHash: parts[1],
        authorName: parts[2],
        authorEmail: parts[3],
        authorDate: parts[4],
        body: parts[5],
    };
}

export function parseBlameOutput(output: string): BlameLineData[] {
    const lines = output.split('\n');
    const results: BlameLineData[] = [];
    let currentSha = '';
    let currentAuthor = '';
    let currentAuthorEmail = '';
    let currentTimestamp = 0;
    let currentDate = '';
    let currentSummary = '';
    let currentLineNo = 0;

    for (const line of lines) {
        if (/^[0-9a-f]{40} /.test(line)) {
            const parts = line.split(' ');
            currentSha = parts[0];
            currentLineNo = parseInt(parts[2], 10);
        } else if (line.startsWith('author ')) {
            currentAuthor = line.substring(7);
        } else if (line.startsWith('author-mail ')) {
            currentAuthorEmail = line.substring(12).replace(/[<>]/g, '');
        } else if (line.startsWith('author-time ')) {
            currentTimestamp = parseInt(line.substring(12), 10);
            currentDate = new Date(currentTimestamp * 1000).toLocaleString();
        } else if (line.startsWith('summary ')) {
            currentSummary = line.substring(8);
        } else if (line.startsWith('\t')) {
            results.push({
                sha: currentSha,
                shortSha: currentSha.substring(0, 8),
                author: currentAuthor,
                authorEmail: currentAuthorEmail,
                timestamp: currentTimestamp,
                date: currentDate,
                summary: currentSummary,
                lineNo: currentLineNo,
                content: line.substring(1),
            });
        }
    }
    return results;
}

export class GitService {
    async getRepoRoot(fsPath: string): Promise<string> {
        const out = await exec(['rev-parse', '--show-toplevel'], fsPath);
        return out.trim();
    }

    // The commit's first parent, or null for a root commit.
    async getFirstParent(repoRoot: string, sha: string): Promise<string | null> {
        const out = await exec(['rev-parse', `${sha}^@`], repoRoot);
        return out.split('\n')[0] || null;
    }

    async getLog(repoRoot: string, targetPath: string, skip: number, count: number, after?: string, before?: string, followRenames = false, branches?: 'all' | string[]): Promise<Commit[]> {
        const format = `%H${RECORD_SEP}%h${RECORD_SEP}%s${RECORD_SEP}%an${RECORD_SEP}%aI${RECORD_SEP}%D${RECORD_SEP}%P`;
        // --follow only tracks renames for a single file; git errors/ignores it for directories.
        const useFollow = followRenames && targetPath !== '.';
        const args = ['log', '--decorate=short', `--format=${format}`];
        // git log --follow --skip=N is unreliable - --follow's internal
        // rename-tracking doesn't compose correctly with --skip, and
        // consecutive pages silently overlap (confirmed directly against a
        // real repo: requesting --skip=100 after --skip=0 for the same
        // --follow query returned 84 commits already seen on the first
        // page). Ask git for the file's whole --follow history in one shot
        // instead and paginate the result ourselves - a single file's
        // history is small enough that this is fast regardless of which
        // page is being requested (a real 1279-commit file's full --follow
        // log took ~100ms in testing), unlike the main/unscoped log this
        // would be far too expensive for.
        if (!useFollow) {
            args.push(`--skip=${skip}`, `-${count}`);
        }
        if (branches === 'all') {
            args.push('--all');
        }
        if (useFollow) args.push('--follow');
        if (after) args.push(`--since=${after}`);
        if (before) args.push(`--until=${before}`);
        // Names come from the webview; one starting with '-' must stay a name.
        args.push('--end-of-options');
        if (Array.isArray(branches)) args.push(...branches);
        args.push('--', targetPath);
        const out = await exec(args, repoRoot);
        const commits = parseLogOutput(out);
        return useFollow ? commits.slice(skip, skip + count) : commits;
    }

    async listBranches(repoRoot: string): Promise<string[]> {
        const out = await exec(
            ['for-each-ref', '--format=%(refname:short)|%(symref)', 'refs/heads', 'refs/remotes'],
            repoRoot,
        );
        return out.trim().split('\n')
            .filter(Boolean)
            // Symbolic refs (e.g. origin/HEAD -> origin/main) collapse to a bare
            // remote name via refname:short and aren't a resolvable revision on
            // their own - %(symref) is only non-empty for these, so drop them.
            .filter(line => !line.split('|')[1])
            .map(line => line.split('|')[0]);
    }

    // Which branches/tags this specific commit is actually reachable from -
    // not the same thing as the commit's own refs (%D, used for the ref-
    // pill badges) which only fires for the rare commit a ref points
    // directly AT. Two separate for-each-ref calls rather than one covering
    // all three namespaces at once, so branches vs tags don't need to be
    // told apart by inspecting a full refname prefix afterward. Called
    // lazily per commit (on hover), never upfront for a whole page - a
    // --contains reachability check runs per ref, which isn't free.
    async getContainingRefs(repoRoot: string, sha: string): Promise<{ branches: string[]; tags: string[] }> {
        const [branchOut, tagOut] = await Promise.all([
            exec(['for-each-ref', '--contains', sha, '--format=%(refname:short)|%(symref)', 'refs/heads', 'refs/remotes'], repoRoot),
            exec(['for-each-ref', '--contains', sha, '--format=%(refname:short)', 'refs/tags'], repoRoot),
        ]);
        const branches = branchOut.trim().split('\n')
            .filter(Boolean)
            // Same symref exclusion as listBranches() - see its comment.
            .filter(line => !line.split('|')[1])
            .map(line => line.split('|')[0]);
        const tags = tagOut.trim().split('\n').filter(Boolean);
        return { branches, tags };
    }

    async getLineHistory(repoRoot: string, filePath: string, lineStart: number, lineEnd: number, after?: string, before?: string): Promise<Commit[]> {
        const format = `%H${RECORD_SEP}%h${RECORD_SEP}%s${RECORD_SEP}%an${RECORD_SEP}%aI${RECORD_SEP}%D${RECORD_SEP}%P`;
        const args = ['log', '--decorate=short', `--format=${format}`, '--no-patch', `-L${lineStart},${lineEnd}:${filePath}`];
        if (after) args.push(`--since=${after}`);
        if (before) args.push(`--until=${before}`);
        const out = await exec(args, repoRoot);
        return parseLogOutput(out);
    }

    async getCommitDetail(repoRoot: string, sha: string): Promise<CommitDetail> {
        const format = `%H${RECORD_SEP}%h${RECORD_SEP}%an${RECORD_SEP}%ae${RECORD_SEP}%aI${RECORD_SEP}%B`;
        const args = ['show', '--no-patch', `--format=${format}`, sha];
        const out = await exec(args, repoRoot);
        return parseCommitDetail(out);
    }

    async getCommitFiles(repoRoot: string, sha: string): Promise<FileChange[]> {
        const parentsOut = await exec(['rev-parse', `${sha}^@`], repoRoot).catch(() => '');
        const parents = parentsOut.trim().split('\n').filter(Boolean);

        if (parents.length <= 1) {
            const [statusOut, numstatOut] = await Promise.all([
                exec(['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--name-status', '-z', sha], repoRoot),
                exec(['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--numstat', '-z', sha], repoRoot),
            ]);
            return parseStatusAndNumstat(statusOut, numstatOut);
        }

        const allFiles: FileChange[] = [];
        for (let i = 0; i < parents.length; i++) {
            const parent = parents[i];
            const [statusOut, numstatOut] = await Promise.all([
                exec(['diff-tree', '--no-commit-id', '-r', '-M', '--name-status', '-z', parent, sha], repoRoot),
                exec(['diff-tree', '--no-commit-id', '-r', '-M', '--numstat', '-z', parent, sha], repoRoot),
            ]);
            const files = parseStatusAndNumstat(statusOut, numstatOut);
            const shortParent = parent.substring(0, 8);
            for (const f of files) {
                f.parentGroup = `Diff with parent ${i + 1}: ${shortParent}`;
                f.parentSha = parent;
                allFiles.push(f);
            }
        }
        return allFiles;
    }

    async getFileAtRevision(repoRoot: string, sha: string, filePath: string): Promise<string> {
        try {
            return await exec(['show', '--end-of-options', `${sha}:${filePath}`], repoRoot);
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('does not exist') || msg.includes('bad revision') || msg.includes('not in')) {
                return '';
            }
            throw e;
        }
    }

    async getDiffBetween(repoRoot: string, sha1: string, sha2: string, pathspec?: string): Promise<FileChange[]> {
        const tail = pathspec ? ['--', pathspec] : ['--'];
        const [statusOut, numstatOut] = await Promise.all([
            exec(['diff', '--name-status', '-z', sha1, sha2, ...tail], repoRoot),
            exec(['diff', '--numstat', '-z', sha1, sha2, ...tail], repoRoot),
        ]);
        return parseStatusAndNumstat(statusOut, numstatOut);
    }

    // Turns a branch/tag/sha the user picked into the commit to diff
    // against. With useMergeBase, that's where HEAD branched off the ref
    // (`git diff main...` semantics), so commits that landed on the ref
    // after branching don't show up as if they were reverted in the
    // working tree. Unrelated histories have no merge-base - fall back to
    // the ref itself rather than failing.
    async resolveCompareBase(repoRoot: string, ref: string, useMergeBase: boolean): Promise<string> {
        const refSha = (await exec(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], repoRoot)).trim();
        if (!useMergeBase) return refSha;
        try {
            const base = (await exec(['merge-base', refSha, 'HEAD'], repoRoot)).trim();
            return base || refSha;
        } catch {
            return refSha;
        }
    }

    // The ref a branch is normally compared against: whatever the remote's
    // HEAD points at (origin/main), else a conventionally named local or
    // remote branch. Null when none of those exist.
    async getDefaultBranch(repoRoot: string): Promise<string | null> {
        try {
            const out = (await exec(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], repoRoot)).trim();
            if (out) return out;
        } catch { /* no origin/HEAD set */ }
        for (const candidate of ['main', 'master', 'develop', 'trunk', 'origin/main', 'origin/master']) {
            try {
                await exec(['rev-parse', '--verify', '--quiet', '--end-of-options', `${candidate}^{commit}`], repoRoot);
                return candidate;
            } catch { /* try next */ }
        }
        return null;
    }

    // Nearest tag reachable from HEAD ("what changed since the last
    // release"); null when the history has no tags.
    async getLatestTag(repoRoot: string): Promise<string | null> {
        try {
            const out = (await exec(['describe', '--tags', '--abbrev=0'], repoRoot)).trim();
            return out || null;
        } catch {
            return null;
        }
    }

    // 'blob', 'tree', ... for `relPath` as of `sha`; null if it isn't there.
    // Tells a deleted file from a deleted folder, which disk no longer can.
    async getObjectType(repoRoot: string, sha: string, relPath: string): Promise<string | null> {
        try {
            const spec = `${sha}:${relPath.split('\\').join('/')}`;
            return (await exec(['cat-file', '-t', spec], repoRoot)).trim();
        } catch {
            return null;
        }
    }

    // The checked-out branch's name, or null when HEAD is detached.
    async getCurrentBranch(repoRoot: string): Promise<string | null> {
        try {
            const out = (await exec(['symbolic-ref', '--short', '--quiet', 'HEAD'], repoRoot)).trim();
            return out || null;
        } catch {
            return null;
        }
    }

    async listTags(repoRoot: string): Promise<string[]> {
        const out = await exec(['for-each-ref', '--format=%(refname:short)', '--sort=-creatordate', 'refs/tags'], repoRoot);
        return out.trim().split('\n').filter(Boolean);
    }

    // Files that differ between `baseSha` and the working tree, i.e. what
    // `git diff <sha>` reports (staged + unstaged edits to tracked files),
    // plus untracked-but-not-ignored files, which `git diff` never lists
    // but which are obviously part of "what my working copy changes".
    // Renames are deliberately not detected: the working-tree diff opener
    // only knows one path per row, so a rename shown as D + A diffs
    // correctly where a single R row would diff against the wrong left side.
    async getDiffAgainstWorkingTree(repoRoot: string, baseSha: string, pathspec?: string): Promise<FileChange[]> {
        const tail = pathspec ? ['--', pathspec] : ['--'];
        const [statusOut, numstatOut, untrackedOut] = await Promise.all([
            exec(['diff', '--no-renames', '--name-status', '-z', baseSha, ...tail], repoRoot),
            exec(['diff', '--no-renames', '--numstat', '-z', baseSha, ...tail], repoRoot),
            exec(['ls-files', '--others', '--exclude-standard', '-z', ...tail], repoRoot),
        ]);
        const files = parseStatusAndNumstat(statusOut, numstatOut);
        const seen = new Set(files.map(f => f.path));
        for (const rel of untrackedOut.split('\0').filter(Boolean)) {
            if (seen.has(rel)) continue;
            files.push({
                path: rel,
                status: 'A',
                additions: await countTextLines(nodePath.join(repoRoot, rel)),
                deletions: 0,
            });
        }
        return files;
    }

    async blameRaw(repoRoot: string, sha: string, filePath: string): Promise<string> {
        return exec(['blame', '--porcelain', sha, '--', filePath], repoRoot);
    }

    async blameStructured(repoRoot: string, sha: string, filePath: string): Promise<BlameLineData[]> {
        const output = await this.blameRaw(repoRoot, sha, filePath);
        return parseBlameOutput(output);
    }

}
