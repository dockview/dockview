import { test, expect, type Page } from '@playwright/test';

/**
 * Closing tabs with middle-click and keys (DV-125, DV-134) in a real browser:
 * the native `auxclick` a middle-click produces, and key presses on a focused
 * tab.
 */
test.describe('tab close gestures', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            const dv = (window as any).__dockview;
            for (const id of ['alpha', 'beta', 'gamma']) {
                dv.addPanel({ id, component: 'default', title: id });
            }
        });
    };

    const tab = (page: Page, title: string) =>
        page.locator('.dv-tab', { hasText: title });

    const panelIds = (page: Page) =>
        page.evaluate(() =>
            (window as any).__dockview.panels.map((p: any) => p.id)
        );

    test('a middle-click closes a background tab and leaves the active one', async ({
        page,
    }) => {
        await setup(page);
        await tab(page, 'beta').click({ button: 'middle' });

        expect(await panelIds(page)).toEqual(['alpha', 'gamma']);
        expect(
            await page.evaluate(
                () => (window as any).__dockview.activePanel?.id
            )
        ).toBe('gamma');
    });

    test('your own preventDefault on auxclick keeps the tab open', async ({
        page,
    }) => {
        await setup(page);
        await page.evaluate(() =>
            document.addEventListener(
                'auxclick',
                (event) => event.preventDefault(),
                { capture: true }
            )
        );
        await tab(page, 'beta').click({ button: 'middle' });

        expect(await panelIds(page)).toEqual(['alpha', 'beta', 'gamma']);
    });

    test('tabCloseGestures.middleClick: false keeps the tab open', async ({
        page,
    }) => {
        await setup(page);
        await page.evaluate(() =>
            (window as any).__dockview.updateOptions({
                tabCloseGestures: { middleClick: false },
            })
        );
        await tab(page, 'beta').click({ button: 'middle' });

        expect(await panelIds(page)).toEqual(['alpha', 'beta', 'gamma']);
    });

    test('a locked group closes no tab on middle-click or Delete', async ({
        page,
    }) => {
        await setup(page);
        await page.evaluate(() => {
            (window as any).__dockview.getGroupPanel('beta').group.locked =
                true;
        });
        await tab(page, 'beta').click({ button: 'middle' });
        await tab(page, 'gamma').focus();
        await page.keyboard.press('Delete');

        expect(await panelIds(page)).toEqual(['alpha', 'beta', 'gamma']);
    });

    test('Delete closes the focused tab and plain Backspace does not', async ({
        page,
    }) => {
        await setup(page);
        await tab(page, 'beta').focus();

        await page.keyboard.press('Backspace');
        expect(await panelIds(page)).toEqual(['alpha', 'beta', 'gamma']);

        await page.keyboard.press('Delete');
        expect(await panelIds(page)).toEqual(['alpha', 'gamma']);
    });
});
