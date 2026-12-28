import { test, expect, Page } from '@playwright/test';

/**
 * A framework creates the elements it renders with the document they go in, so
 * content rendered in a popout is of that window's classes and is not an
 * `instanceof` the opener's. Keys pressed in it have to work all the same.
 */
test.describe('content created by a popout window', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            (window as any).__dv.addPanel('alpha');
            (window as any).__dv.addPanel('beta');
        });
        const [win] = await Promise.all([
            page.context().waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await win.waitForLoadState();
        await win.evaluate(() => {
            const button = document.createElement('button');
            button.id = 'made-here';
            button.textContent = 'made here';
            document.querySelector('.dv-test-panel')!.append(button);
        });
        return win;
    };

    test('keyboard docking starts from it', async ({ page }) => {
        const win = await setup(page);
        await win.locator('#made-here').focus();
        await win.keyboard.press('Control+m');
        await expect(win.locator('.dv-live-region')).toContainText(
            'Moving beta'
        );
    });

    test('group keys work from it', async ({ page }) => {
        const win = await setup(page);
        await page.evaluate(() => {
            const api = (window as any).__dockview.api;
            api.addPanel({
                id: 'gamma',
                component: 'default',
                position: { referencePanel: 'beta', direction: 'right' },
            });
            api.getPanel('beta').api.setActive();
        });
        await win.locator('#made-here').focus();
        await win.keyboard.press('F6');
        await expect
            .poll(() =>
                page.evaluate(
                    () => (window as any).__dockview.api.activePanel.id
                )
            )
            .toBe('gamma');
    });

    test('a dock inside a popout follows its container', async ({ page }) => {
        const win = await setup(page);
        await win.evaluate(() => {
            const host = document.createElement('div');
            host.id = 'inner';
            host.style.cssText = 'width: 400px; height: 200px';
            document.querySelector('.dv-test-panel')!.append(host);
            const opener = window.opener as any;
            const inner = opener.dockview.createDockview(host, {
                createComponent: () => ({
                    element: document.createElement('div'),
                    init: () => {},
                }),
            });
            inner.addPanel({ id: 'inner', component: 'default' });
        });
        const group = win.locator('#inner .dv-groupview');
        await expect(group).toHaveCSS('width', '400px');
        await win.evaluate(() => {
            document.getElementById('inner')!.style.width = '300px';
        });
        await expect(group).toHaveCSS('width', '300px');
    });
});
