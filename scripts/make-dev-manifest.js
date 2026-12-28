// Turns package.json into the manifest of the side-loaded dev copy (see
// install.sh), in place. Everything VS Code keys by id has to differ, so the
// dev copy can't collide with an installed release: releases up to 0.5.6 also
// register "gitLogViewerDev.*", so that prefix is taken.
const fs = require('fs');

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const id = value => value.replace(/^gitLogViewer\./, 'gitLogViewerLocal.');
const when = clause => clause.replace("activeWebviewPanelId == 'gitLogViewer'", "activeWebviewPanelId == 'gitLogViewerLocal'");

pkg.name = 'git-log-viewer-dev';
pkg.displayName = 'Git Log Viewer (Dev)';

const { commands, menus, submenus, keybindings } = pkg.contributes;
for (const command of commands) {
    command.command = id(command.command);
    command.title += ' (Dev)';
}
for (const submenu of submenus) {
    submenu.id = id(submenu.id);
    submenu.label += ' (Dev)';
}
pkg.contributes.menus = Object.fromEntries(Object.entries(menus).map(([location, entries]) => [
    id(location),
    entries.map(entry => ({
        ...entry,
        ...(entry.command && { command: id(entry.command) }),
        ...(entry.submenu && { submenu: id(entry.submenu) }),
        ...(entry.when && { when: when(entry.when) }),
    })),
]));
for (const binding of keybindings) {
    binding.command = id(binding.command);
    binding.when = when(binding.when);
}

fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2));
