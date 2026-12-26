import { test, expect, Page } from '@playwright/test';

/**
 * Keyboard use of the tab and chip context menus: real key presses, focus
 * rings and window focus, none of which jsdom has.
 */
test.describe('context menu keyboard', () => {
    const open = async (page: Page, query = '?free=1') => {
        await page.goto(`/e2e/fixtures/a11y.html${query}`);
        await page.waitForFunction(() => (window as any).__ready === true);
    };
    const tab = (page: Page, title: string) =>
        page.getByRole('tab', { name: title, exact: true });
    const menu = (page: Page) => page.locator('.dv-context-menu');
    const item = (page: Page, name: string) =>
        page.getByRole('menuitem', { name, exact: true });

    for (const key of ['Shift+F10', 'ContextMenu']) {
        test(`${key} opens the menu once, under the focused tab`, async ({
            page,
        }) => {
            await open(page);
            await page.evaluate(() => {
                (window as any).opened = 0;
                document.addEventListener('contextmenu', () => {
                    (window as any).opened++;
                });
            });
            await tab(page, 'Problems').focus();
            await page.keyboard.press(key);

            await expect(item(page, 'Close')).toBeFocused();
            const tabBox = (await tab(page, 'Problems').boundingBox())!;
            const menuBox = (await menu(page).boundingBox())!;
            // the event's coordinates are whole pixels
            expect(Math.abs(menuBox.x - tabBox.x)).toBeLessThanOrEqual(1);
            expect(
                Math.abs(menuBox.y - tabBox.y - tabBox.height)
            ).toBeLessThanOrEqual(1);
            expect(await page.evaluate(() => (window as any).opened)).toBe(1);
        });
    }

    test('arrow keys draw the focus ring; a right-click does not', async ({
        page,
    }) => {
        await open(page);
        const outline = () =>
            page.evaluate(
                () => getComputedStyle(document.activeElement!).outlineStyle
            );

        await tab(page, 'Problems').click({ button: 'right' });
        await expect(item(page, 'Close')).toBeFocused();
        expect(await outline()).toBe('none');

        await page.keyboard.press('ArrowDown');
        await expect(item(page, 'Close Others')).toBeFocused();
        expect(await outline()).toBe('solid');
    });

    test('Enter closes the panel and focus stays in the tab strip', async ({
        page,
    }) => {
        await open(page);
        await tab(page, 'Problems').focus();
        await page.keyboard.press('Shift+F10');
        await expect(item(page, 'Close')).toBeFocused();
        await page.keyboard.press('Enter');

        await expect(tab(page, 'Problems')).toHaveCount(0);
        await expect(tab(page, 'Terminal')).toBeFocused();
    });

    test('Escape and Tab close the menu and return to the tab', async ({
        page,
    }) => {
        await open(page);
        await tab(page, 'Problems').focus();
        await page.keyboard.press('Shift+F10');
        await expect(item(page, 'Close')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(menu(page)).toHaveCount(0);
        await expect(tab(page, 'Problems')).toBeFocused();

        await page.keyboard.press('Shift+F10');
        await expect(item(page, 'Close')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(menu(page)).toHaveCount(0);
        // on from the tab, not from the top of the page
        await expect(
            page.getByRole('button', { name: 'Action in problems' })
        ).toBeFocused();
    });

    test('F6 does not leave an open menu', async ({ page }) => {
        // F6 and the leading "Pin tab" item are enterprise features
        await open(page, '');
        await tab(page, 'Problems').focus();
        await page.keyboard.press('Shift+F10');
        await expect(item(page, 'Pin tab')).toBeFocused();
        await page.keyboard.press('F6');
        await expect(item(page, 'Pin tab')).toBeFocused();
    });

    test('a click on a separator keeps the keys in the menu', async ({
        page,
    }) => {
        await open(page);
        await tab(page, 'Problems').click({ button: 'right' });
        await expect(item(page, 'Close')).toBeFocused();
        await menu(page).locator('.dv-context-menu-separator').click();
        await page.keyboard.press('ArrowDown');
        await expect(item(page, 'Close')).toBeFocused();
    });

    for (const key of ['Enter', 'Space']) {
        test(`${key} on a button in an app's item presses that button`, async ({
            page,
        }) => {
            await open(page);
            await page.evaluate(() => {
                const w = window as any;
                w.clicks = [];
                const row = document.createElement('div');
                row.className = 'dv-context-menu-item';
                row.addEventListener('click', () => w.clicks.push('item'));
                const button = document.createElement('button');
                button.textContent = 'Inner';
                button.addEventListener('click', (event) => {
                    event.stopPropagation();
                    w.clicks.push('button');
                });
                row.append(button);
                w.__a11y.api.updateOptions({
                    getTabContextMenuItems: () => [{ element: row }],
                });
            });
            await tab(page, 'Problems').click({ button: 'right' });
            await page.getByRole('button', { name: 'Inner' }).focus();
            await page.keyboard.press(key);
            expect(await page.evaluate(() => (window as any).clicks)).toEqual([
                'button',
            ]);
        });
    }

    test('the chip menu renames, recolours and returns to the chip', async ({
        page,
    }) => {
        await open(page);
        const chip = page.locator('.dv-tab-group-chip');
        await chip.focus();
        await page.keyboard.press('Shift+F10');
        await expect(
            page.getByRole('textbox', { name: 'Tab group name' })
        ).toBeFocused();
        await page.keyboard.type('Notes');

        await page.keyboard.press('ArrowDown');
        const swatch = (name: string) =>
            page.getByRole('menuitemradio', { name });
        await expect(swatch('Blue')).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Enter');
        await expect(swatch('Red')).toBeChecked();

        await page.keyboard.press('Escape');
        await expect(chip).toBeFocused();
        await expect(chip).toHaveText('Notes');
    });

    test('Enter and Space collapse and expand the tab group from its chip', async ({
        page,
    }) => {
        await open(page);
        const chip = page.getByRole('button', { name: 'Drafts tab group' });
        await chip.focus();
        for (const [key, expanded] of [
            ['Enter', 'false'],
            ['Space', 'true'],
        ]) {
            await page.keyboard.press(key);
            await expect(chip).toHaveAttribute('aria-expanded', expanded);
            await expect(chip).toBeFocused();
        }
    });

    test('works in a popout window', async ({ page, context }) => {
        await open(page);
        const [popout] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => {
                const { api } = (window as any).__a11y;
                return api.addPopoutGroup(api.getPanel('terminal').group);
            }),
        ]);
        await popout.waitForLoadState();
        await tab(popout, 'Problems').focus();
        await popout.keyboard.press('Shift+F10');
        await expect(item(popout, 'Close')).toBeFocused();
        await popout.keyboard.press('Enter');
        await expect(tab(popout, 'Terminal')).toBeFocused();
    });
});
