import * as fs from 'fs';
import * as path from 'path';

export function safeJsonStringify(obj: unknown): string {
    return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

// The closest directory at or above `p` that still exists - git needs a real
// cwd, and the path the user clicked may be a file (or folder) they deleted.
export function nearestExistingDir(p: string): string {
    let current = p;
    for (;;) {
        try {
            if (fs.statSync(current).isDirectory()) return current;
        } catch { /* missing - keep walking up */ }
        const parent = path.dirname(current);
        if (parent === current) return current;
        current = parent;
    }
}

// Deepest directory containing every one of `files`.
export function commonDirectory(files: string[]): string {
    let common = path.dirname(files[0]).split(path.sep);
    for (const file of files.slice(1)) {
        const parts = path.dirname(file).split(path.sep);
        let i = 0;
        while (i < common.length && i < parts.length && common[i] === parts[i]) i++;
        common = common.slice(0, i);
    }
    return common.join(path.sep) || path.sep;
}
