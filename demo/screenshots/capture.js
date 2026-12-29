// Drives VS Code and saves the screenshots. Run by capture.sh.
const { _electron } = require('playwright');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const exact = text => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

(async () => {
    const app = await _electron.launch({
        executablePath: '/vscode/code',
        args: ['--no-sandbox', '--disable-gpu', '--user-data-dir=/tmp/profile', '--extensions-dir=/tmp/ext',
            '--skip-welcome', '--skip-release-notes', '/tmp/orchard-store'],
    });
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1400, height: 875 }));
    page.setDefaultTimeout(20000);

    const row = name => page.locator('.explorer-folders-view .monaco-list-row')
        .filter({ has: page.locator('.label-name', { hasText: exact(name) }) }).first();
    const menuItem = label => page.locator('.context-view .action-menu-item')
        .filter({ has: page.locator('.action-label', { hasText: exact(label) }) }).first();
    const web = () => page.frameLocator('iframe.webview.ready:visible').first().frameLocator('#active-frame');
    const shot = async name => {
        await sleep(1500);
        await page.screenshot({ path: `/shots/${name}.png` });
        console.log(name);
    };
    const closeAll = async () => {
        for (const key of ['Escape', 'Escape', 'Control+k', 'Control+w']) {
            await Promise.race([page.keyboard.press(key), sleep(2000)]);
        }
        await sleep(1000);
    };
    // Toasts would cover part of a picture.
    const clearToasts = () => page.addStyleTag({ content: '.notifications-toasts { display: none !important; }' });

    await row('src').waitFor({ timeout: 60000 });
    await clearToasts();
    await sleep(8000); // repository discovery and extension activation
    await row('src').click();

    // 1. The log, with the changed-file menu open.
    await page.locator('.statusbar-item', { hasText: /Git Log$/ }).first().click();
    const log = web();
    await log.locator('#commit-tbody tr.data-row').first().waitFor();
    await log.locator('#commit-tbody tr.data-row', { hasText: 'shipping and tax' }).click();
    await log.locator('#files-tbody tr.data-row', { hasText: 'src/checkout.ts' }).click({ button: 'right' });
    await shot('log');

    // 2. The Git Compare submenu.
    await closeAll();
    await row('src').click({ button: 'right' });
    await sleep(800);
    await menuItem('Git Compare').hover();
    await shot('compare-menu');

    // 3. A folder compared with the default branch.
    await menuItem('Compare with Default Branch').click();
    await web().locator('#files-tbody tr.data-row').first().waitFor();
    await shot('compare-folder');

    // 4. Blame.
    await closeAll();
    await row('cart.ts').click({ button: 'right' });
    await sleep(800);
    await menuItem('Show Git Log').click();
    const fileLog = web();
    await fileLog.locator('#files-tbody tr.data-row', { hasText: 'cart.ts' }).first().click({ button: 'right' });
    await fileLog.locator('#ctx-blame').click();
    await sleep(2000);
    await web().locator('#blame-code-tbody tr', { hasText: 'reduce' }).hover();
    const space = await web().locator('td.blame-code').first().evaluate(td => getComputedStyle(td).whiteSpace);
    if (space !== 'pre') throw new Error(`blame collapses indentation: white-space is ${space}`);
    await shot('blame');

    await app.close();
})().catch(e => { console.error(e.message); process.exit(1); });
