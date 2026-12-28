import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { safeJsonStringify, nearestExistingDir, commonDirectory } from '../utils';
import { escapeHtml } from '../escapeHtml';

describe('safeJsonStringify', () => {
    it('serializes plain objects normally', () => {
        const result = safeJsonStringify({ name: 'test', count: 42 });
        expect(JSON.parse(result)).toEqual({ name: 'test', count: 42 });
    });

    it('escapes < and > to prevent script tag breakout', () => {
        const result = safeJsonStringify({ path: '</script><img src=x>' });
        expect(result).not.toContain('</script>');
        expect(result).not.toContain('<img');
        expect(result).toContain('\\u003c');
        expect(result).toContain('\\u003e');
    });

    it('escaped output still parses to original value', () => {
        const original = { path: '</script><img src=x onerror=alert(1)>' };
        const result = safeJsonStringify(original);
        expect(JSON.parse(result)).toEqual(original);
    });

    it('handles nested objects with angle brackets', () => {
        const obj = { a: { b: '<script>alert(1)</script>' } };
        const result = safeJsonStringify(obj);
        expect(result).not.toContain('<script>');
        expect(JSON.parse(result)).toEqual(obj);
    });

    it('handles arrays', () => {
        const result = safeJsonStringify(['<a>', '<b>']);
        expect(result).not.toContain('<a>');
        expect(JSON.parse(result)).toEqual(['<a>', '<b>']);
    });

    it('handles strings with no angle brackets', () => {
        const result = safeJsonStringify({ safe: 'hello world' });
        expect(result).toBe('{"safe":"hello world"}');
    });

    it('handles null and undefined values', () => {
        expect(safeJsonStringify(null)).toBe('null');
        expect(safeJsonStringify({ a: undefined })).toBe('{}');
    });
});

describe('nearestExistingDir', () => {
    it('returns a directory as is, a file\'s parent, and walks up past deleted paths', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glv-near-'));
        try {
            fs.writeFileSync(path.join(dir, 'f.txt'), 'x');
            expect(nearestExistingDir(dir)).toBe(dir);
            expect(nearestExistingDir(path.join(dir, 'f.txt'))).toBe(dir);
            expect(nearestExistingDir(path.join(dir, 'gone', 'deeper', 'f.ts'))).toBe(dir);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('commonDirectory', () => {
    const p = (...parts: string[]) => path.join(path.sep, ...parts);

    it('is the folder the files share', () => {
        expect(commonDirectory([p('r', 'src', 'a.ts'), p('r', 'src', 'x', 'b.ts')])).toBe(p('r', 'src'));
    });

    it('compares whole path segments, not string prefixes', () => {
        expect(commonDirectory([p('r', 'src', 'a.ts'), p('r', 'src-old', 'b.ts')])).toBe(p('r'));
    });

    it('falls back to the filesystem root', () => {
        expect(commonDirectory([p('a', 'x'), p('b', 'y')])).toBe(path.sep);
    });
});

describe('escapeHtml (extension side)', () => {
    it('escapes a hostile ref name', () => {
        expect(escapeHtml('<img src=x onerror="a&b">')).toBe('&lt;img src=x onerror=&quot;a&amp;b&quot;&gt;');
    });
});
