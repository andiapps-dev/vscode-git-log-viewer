import { execFile } from 'child_process';
import { Commit, CommitDetail, FileChange, BlameLineData } from './types';

const RECORD_SEP = '\x1e';
const MAX_BUFFER = 10 * 1024 * 1024;

function exec(args: string[], cwd: string): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile('git', args, { cwd, maxBuffer: MAX_BUFFER }, (err, stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message));
            } else {
                resolve(stdout);
            }
        });
    });
}

export function parseStatusAndNumstat(statusOut: string, numstatOut: string): FileChange[] {
    const statusMap = new Map<string, { status: string; oldPath?: string }>();
    for (const line of statusOut.trim().split('\n')) {
        if (!line) continue;
        const parts = line.split('\t');
        const statusCode = parts[0];
        if (statusCode.startsWith('R') || statusCode.startsWith('C')) {
            statusMap.set(parts[2], { status: statusCode[0], oldPath: parts[1] });
        } else {
            statusMap.set(parts[1], { status: statusCode });
        }
    }

    const files: FileChange[] = [];
    for (const line of numstatOut.trim().split('\n')) {
        if (!line) continue;
        const parts = line.split('\t');
        const additions = parts[0] === '-' ? 0 : parseInt(parts[0], 10);
        const deletions = parts[1] === '-' ? 0 : parseInt(parts[1], 10);
        let filePath = parts.length === 3 ? parts[2] : parts[3];

        // Handle rename {old => new} format in numstat
        const renameMatch = filePath.match(/^(.*)\{(.+) => (.+)\}(.*)$/);
        if (renameMatch) {
            const [, prefix, , newName, suffix] = renameMatch;
            filePath = prefix + newName + suffix;
        }

        const info = statusMap.get(filePath) || { status: 'M' };
        files.push({
            path: filePath,
            oldPath: info.oldPath,
            status: info.status,
            additions,
            deletions,
        });
    }
    return files;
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

    async resolveRef(repoRoot: string, ref: string): Promise<string> {
        const out = await exec(['rev-parse', '--short', ref], repoRoot);
        return out.trim();
    }

    async getPreviousFileCommit(repoRoot: string, sha: string, filePath: string): Promise<string | null> {
        const format = '%H';
        const args = ['log', `--format=${format}`, '-2', sha, '--', filePath];
        const out = await exec(args, repoRoot);
        const hashes = out.trim().split('\n').filter(Boolean);
        return hashes.length >= 2 ? hashes[1] : null;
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
        } else if (Array.isArray(branches) && branches.length > 0) {
            args.push(...branches);
        }
        if (useFollow) args.push('--follow');
        if (after) args.push(`--since=${after}`);
        if (before) args.push(`--until=${before}`);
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
                exec(['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--name-status', sha], repoRoot),
                exec(['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--numstat', sha], repoRoot),
            ]);
            return parseStatusAndNumstat(statusOut, numstatOut);
        }

        const allFiles: FileChange[] = [];
        for (let i = 0; i < parents.length; i++) {
            const parent = parents[i];
            const [statusOut, numstatOut] = await Promise.all([
                exec(['diff-tree', '--no-commit-id', '-r', '-M', '--name-status', parent, sha], repoRoot),
                exec(['diff-tree', '--no-commit-id', '-r', '-M', '--numstat', parent, sha], repoRoot),
            ]);
            const files = parseStatusAndNumstat(statusOut, numstatOut);
            const shortParent = parent.substring(0, 8);
            for (const f of files) {
                f.parentGroup = `Diff with parent ${i + 1}: ${shortParent}`;
                allFiles.push(f);
            }
        }
        return allFiles;
    }

    async getFileAtRevision(repoRoot: string, sha: string, filePath: string): Promise<string> {
        try {
            return await exec(['show', `${sha}:${filePath}`], repoRoot);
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
            exec(['diff', '--name-status', sha1, sha2, ...tail], repoRoot),
            exec(['diff', '--numstat', sha1, sha2, ...tail], repoRoot),
        ]);
        return parseStatusAndNumstat(statusOut, numstatOut);
    }

    async blameRaw(repoRoot: string, sha: string, filePath: string): Promise<string> {
        return exec(['blame', '--porcelain', sha, '--', filePath], repoRoot);
    }

    async blameStructured(repoRoot: string, sha: string, filePath: string): Promise<BlameLineData[]> {
        const output = await this.blameRaw(repoRoot, sha, filePath);
        return parseBlameOutput(output);
    }

}
