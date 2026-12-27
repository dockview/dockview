import { test, expect, Page } from '@playwright/test';

/**
 * WCAG 2.5.7: what dragging a tab, a tab group or a sash does can be done with
 * clicks alone. Mouse only, no keyboard and no drag.
 */
test.describe('moving and resizing without dragging', () => {
    const open = async (page: Page) => {
        await page.goto('/e2e/fixtures/a11y.html?free=1');
        await page.waitForFunction(() => (window as any).__ready === true);
    };
    const tab = (page: Page, title: string) =>
        page.getByRole('tab', { name: title, exact: true });
    const item = (page: Page, name: string) =>
        page.getByRole('menuitem', { name, exact: true });
    const groupOf = (page: Page, title: string) =>
        page.locator('.dv-groupview').filter({ has: tab(page, title) });

    const openMoveMenu = async (page: Page, title: string) => {
        await tab(page, title).click({ button: 'right' });
        await item(page, 'Move to…').click();
        await expect(item(page, 'Split Left')).toBeVisible();
    };

    test('split, move to another group, float and dock again', async ({
        page,
    }) => {
        await open(page);
        const location = () =>
            groupOf(page, 'Problems').evaluate(
                (el) => !!el.closest('.dv-resize-container')
            );

        await openMoveMenu(page, 'Problems');
        await item(page, 'Split Right').click();
        await expect(groupOf(page, 'Problems').getByRole('tab')).toHaveCount(1);
        const terminal = (await groupOf(page, 'Terminal').boundingBox())!;
        const problems = (await groupOf(page, 'Problems').boundingBox())!;
        expect(problems.x).toBeGreaterThanOrEqual(terminal.x + terminal.width);
        expect(problems.y).toBeCloseTo(terminal.y, 0);

        await openMoveMenu(page, 'Problems');
        await item(page, 'Terminal').click();
        await expect(groupOf(page, 'Terminal').getByRole('tab')).toHaveCount(2);

        await openMoveMenu(page, 'Problems');
        await item(page, 'Float').click();
        await expect.poll(location).toBe(true);

        // from the floating window, with its menu above the window
        await openMoveMenu(page, 'Problems');
        await item(page, 'New Group').click();
        await expect.poll(location).toBe(false);
    });

    test('the second menu opens where the first did, and Escape returns to the tab', async ({
        page,
    }) => {
        await open(page);
        const menu = page.locator('.dv-context-menu');
        await tab(page, 'Problems').focus();
        await page.keyboard.press('Shift+F10');
        await expect(menu).toBeVisible();
        const first = (await menu.boundingBox())!;
        await item(page, 'Move to…').focus();
        await page.keyboard.press('Enter');
        await expect(item(page, 'Split Left')).toBeFocused();
        await expect(menu).toHaveCount(1);
        const second = (await menu.boundingBox())!;
        expect(second.x).toBeCloseTo(first.x, 0);
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
        await expect(tab(page, 'Problems')).toBeFocused();
    });

    test('a sash is moved with clicks', async ({ page }) => {
        await open(page);
        const width = async () =>
            (await groupOf(page, 'Explorer').boundingBox())!.width;
        const start = await width();
        const box = (await groupOf(page, 'Explorer').boundingBox())!;
        await page.mouse.click(box.x + box.width, box.y + 200, {
            button: 'right',
        });
        await item(page, 'Move Right').click();
        await item(page, 'Move Right').click();
        expect(await width()).toBeCloseTo(start + 40, 0);
        await item(page, 'Move Left').click();
        expect(await width()).toBeCloseTo(start + 20, 0);

        await item(page, 'Equal Sizes').click();
        await expect(page.locator('.dv-context-menu')).toHaveCount(0);
        expect(await width()).toBeGreaterThan(400);
    });
});
