import { test, expect, type Page } from '@playwright/test';

/**
 * Sash double-click (DV-133) in a real browser: the native `dblclick` a
 * double-click produces, after the two pointerdown/up pairs that start and
 * end a drag that moves nothing.
 */
test.describe('sash double-click', () => {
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

    const sashCentre = async (page: Page) => {
        const sash = (await page.locator('.dv-sash').first().boundingBox())!;
        return { x: sash.x + sash.width / 2, y: sash.y + sash.height / 2 };
    };

    const dragSash = async (page: Page, dx: number) => {
        const { x, y } = await sashCentre(page);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 10 });
        await page.mouse.up();
    };

    test('a double-click evens the groups beside the sash', async ({
        page,
    }) => {
        await setup(page);
        await dragSash(page, -200);
        const [a, b] = await groupWidths(page);
        expect(b - a).toBeGreaterThan(300);

        await page.evaluate(() => (window as any).__dv.countLayoutChanges());
        const { x, y } = await sashCentre(page);
        await page.mouse.dblclick(x, y);

        const [a2, b2] = await groupWidths(page);
        expect(Math.abs(a2 - b2)).toBeLessThanOrEqual(1);
        expect(a2 + b2).toBeCloseTo(a + b, 0);
        // one change for the evening; the two clicks moved nothing
        await expect
            .poll(() => page.evaluate(() => (window as any).__layoutChanges))
            .toBe(1);
    });

    test('a single click on a sash reports no layout change', async ({
        page,
    }) => {
        await setup(page);
        await dragSash(page, -200);
        await page.evaluate(() => (window as any).__dv.countLayoutChanges());
        const before = await groupWidths(page);

        const { x, y } = await sashCentre(page);
        await page.mouse.click(x, y);
        // let any buffered layout change land
        await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(resolve))
        );

        expect(await groupWidths(page)).toEqual(before);
        expect(
            await page.evaluate(() => (window as any).__layoutChanges)
        ).toBe(0);
    });

    test('disableSashDoubleClick turns it off at runtime', async ({ page }) => {
        await setup(page);
        await dragSash(page, -200);
        await page.evaluate(() =>
            (window as any).__dv.setDisableSashDoubleClick(true)
        );
        const before = await groupWidths(page);

        const { x, y } = await sashCentre(page);
        await page.mouse.dblclick(x, y);

        expect(await groupWidths(page)).toEqual(before);
    });
});
