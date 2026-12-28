import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const root = path.join(__dirname, '..', '..');

describe('make-dev-manifest', () => {
    it('leaves the dev copy no id that a release also registers', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glv-manifest-'));
        fs.copyFileSync(path.join(root, 'package.json'), path.join(dir, 'package.json'));
        execFileSync(process.execPath, [path.join(root, 'scripts', 'make-dev-manifest.js')], { cwd: dir });
        const { contributes } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
        fs.rmSync(dir, { recursive: true, force: true });

        // Releases up to 0.5.6 register "gitLogViewerDev.*" as well as their own.
        const { commands, menus, submenus, keybindings } = contributes;
        const ids = JSON.stringify({ commands, menus, submenus, keybindings }).match(/gitLogViewer\w*(?=[.'])/g);
        expect(new Set(ids)).toEqual(new Set(['gitLogViewerLocal']));
    });
});
