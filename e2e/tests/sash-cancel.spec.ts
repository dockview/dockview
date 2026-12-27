import { test, expect, type Page } from '@playwright/test';

/**
 * Cancelling a sash drag (DV-154) in a real browser: Escape pressed while the
 * pointer is still down.
 */
test.describe('sash drag cancel', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => (window as any).__dv.setupTwoGroups()); // one | two
    };

    const groupWidths = async (page: Page) => {
        const groups = page.locator('.dv-groupview');
        return [
            (await groups.nth(0).boundingBox())!.width,
            (await groups.nth(1).boundingBox())!.width,
        ];
    };

    const startDrag = async (page: Page, dx: number) => {
        const sash = (await page.locator('.dv-sash').first().boundingBox())!;
        const x = sash.x + sash.width / 2;
        const y = sash.y + sash.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 10 });
        return { x: x + dx, y };
    };

    const nextFrame = (page: Page) =>
        page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(resolve))
        );

    test('Escape mid-drag puts the sizes back and reports no layout change', async ({
        page,
    }) => {
        await setup(page);
        const before = await groupWidths(page);
        await page.evaluate(() => {
            (window as any).__dv.countLayoutChanges();
            (window as any).__escapesSeen = 0;
            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') {
                    (window as any).__escapesSeen++;
                }
            });
        });

        // with no drag, the page sees an Escape
        await page.keyboard.press('Escape');
        expect(
            await page.evaluate(() => (window as any).__escapesSeen)
        ).toBe(1);

        await startDrag(page, -200);
        await nextFrame(page);
        const during = await groupWidths(page);
        expect(before[0] - during[0]).toBeGreaterThan(150);

        await page.keyboard.press('Escape');
        await page.mouse.up();
        await nextFrame(page);

        expect(await groupWidths(page)).toEqual(before);
        expect(
            await page.evaluate(() => (window as any).__layoutChanges)
        ).toBe(0);
        // the cancel is the Escape's only effect: the page doesn't see it
        expect(
            await page.evaluate(() => (window as any).__escapesSeen)
        ).toBe(1);
    });

    test('moving the pointer after Escape does not resume the drag', async ({
        page,
    }) => {
        await setup(page);
        const before = await groupWidths(page);

        const { x, y } = await startDrag(page, -200);
        await page.keyboard.press('Escape');
        await page.mouse.move(x + 100, y, { steps: 5 });
        await page.mouse.up();
        await nextFrame(page);

        expect(await groupWidths(page)).toEqual(before);
    });

    test('a drag released without Escape keeps its sizes', async ({ page }) => {
        await setup(page);
        const before = await groupWidths(page);

        await startDrag(page, -200);
        await page.mouse.up();
        await nextFrame(page);

        const after = await groupWidths(page);
        expect(before[0] - after[0]).toBeGreaterThan(150);
    });
});
