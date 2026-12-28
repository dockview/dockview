import { test, expect, Page, Locator } from '@playwright/test';

/** What a drag does to sizes, tab order and floating windows, by keyboard. */
test.describe('resizing and moving with the keyboard', () => {
    const open = async (page: Page, query = 'free=1') => {
        await page.goto(`/e2e/fixtures/a11y.html?${query}`);
        await page.waitForFunction(() => (window as any).__ready === true);
    };
    const tab = (page: Page, title: string) =>
        page.getByRole('tab', { name: title, exact: true });
    const groupOf = (page: Page, title: string) =>
        page.locator('.dv-groupview').filter({ has: tab(page, title) });
    const box = async (locator: Locator) => (await locator.boundingBox())!;

    for (const query of ['free=1', 'keyboard=1']) {
        test(`resize mode grows a group and Escape restores it (${query})`, async ({
            page,
        }) => {
            await open(page, query);
            const group = groupOf(page, 'Terminal');
            const before = await box(group);
            await tab(page, 'Terminal').focus();
            await page.keyboard.press('Alt+Shift+KeyR');
            await expect(group).toHaveClass(/dv-group-resizing/);

            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('ArrowUp');
            await page.keyboard.press('Shift+ArrowDown');
            await expect
                .poll(async () => (await box(group)).height)
                .toBeCloseTo(before.height + 50, 0);
            await page.keyboard.press('Escape');
            expect(await box(group)).toEqual(before);
            await expect(tab(page, 'Terminal')).toBeFocused();

            await page.keyboard.press('Alt+Shift+KeyR');
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('Enter');
            await expect(group).not.toHaveClass(/dv-group-resizing/);
            expect((await box(group)).height).toBeCloseTo(
                before.height + 10,
                0
            );
        });
    }

    test('Tab out of resize mode puts the size back', async ({ page }) => {
        await open(page);
        const group = groupOf(page, 'Terminal');
        const before = await box(group);
        await tab(page, 'Terminal').focus();
        await page.keyboard.press('Alt+Shift+KeyR');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Tab');
        await expect(group).not.toHaveClass(/dv-group-resizing/);
        expect(await box(group)).toEqual(before);
    });

    test('a tab moves along the strip and keeps focus', async ({ page }) => {
        await open(page);
        const strip = groupOf(page, 'Terminal').getByRole('tab');
        const titles = async () =>
            (await strip.allTextContents()).map((t) => t.trim());
        const before = await titles();
        expect(before.length).toBeGreaterThan(1);
        await tab(page, before[0]).focus();
        await page.keyboard.press('Alt+Shift+ArrowRight');
        await expect.poll(titles).toEqual([
            before[1],
            before[0],
            ...before.slice(2),
        ]);
        await expect(tab(page, before[0])).toBeFocused();
        await page.keyboard.press('Alt+Shift+ArrowLeft');
        await expect.poll(titles).toEqual(before);
    });

    test('a floating window moves and resizes from its frame', async ({
        page,
    }) => {
        await open(page);
        const frame = page.getByRole('dialog').first();
        const before = await box(frame);
        await frame.focus();
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Shift+ArrowRight');
        const after = await box(frame);
        expect(after.x).toBeCloseTo(before.x - 10, 0);
        expect(after.y).toBeCloseTo(before.y + 10, 0);
        expect(after.width).toBeCloseTo(before.width + 10, 0);
        expect(after.height).toBeCloseTo(before.height, 0);
        // drawn with a focus ring
        expect(
            await frame.evaluate((el) => getComputedStyle(el).outlineStyle)
        ).toBe('solid');

        // the first tab stop in the window comes after the frame
        await page.keyboard.press('Tab');
        await expect(frame).not.toBeFocused();
        expect(
            await frame.evaluate((el) => el.contains(document.activeElement))
        ).toBe(true);
        await frame.focus();
        await page.keyboard.press('Escape');
        await expect(frame.locator('.dv-content-container')).toBeFocused();
    });

    test('Tab goes round a floating window with its frame', async ({
        page,
    }) => {
        await open(page, 'keyboard=1');
        const frame = page.getByRole('dialog').first();
        await frame.focus();
        let stops = 0;
        do {
            await page.keyboard.press('Tab');
            stops++;
            expect(
                await frame.evaluate((el) =>
                    el.contains(document.activeElement)
                )
            ).toBe(true);
        } while (
            stops < 20 &&
            !(await frame.evaluate((el) => el === document.activeElement))
        );
        expect(stops).toBeGreaterThan(1);
        expect(stops).toBeLessThan(20);
    });
});

test('starting a resize in a popout cancels the one in the main window', async ({
    page,
    context,
}) => {
    await page.goto('/e2e/fixtures/a11y.html');
    await page.waitForFunction(() => (window as any).__ready === true);
    const [popout] = await Promise.all([
        context.waitForEvent('page'),
        page.evaluate(() => {
            const { api } = (window as any).__a11y;
            api.addPopoutGroup(api.getPanel('problems').group);
        }),
    ]);
    await popout.waitForLoadState();
    const width = () =>
        page.evaluate(
            () =>
                (window as any).__a11y.api.getPanel('explorer').group.api.width
        );
    const before = await width();

    await page.bringToFront();
    await page.getByRole('tab', { name: 'Search', exact: true }).focus();
    await page.keyboard.press('Alt+Shift+R');
    await page.keyboard.press('ArrowRight');
    expect(await width()).toBe(before + 10);

    await popout.bringToFront();
    await popout.getByRole('tab', { name: 'Problems' }).focus();
    await popout.keyboard.press('Alt+Shift+R');
    expect(await width()).toBe(before);
    await expect(page.locator('.dv-group-resizing')).toHaveCount(0);
    await expect(popout.locator('.dv-group-resizing')).toHaveCount(1);
});
