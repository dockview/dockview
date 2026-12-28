import { test, expect, Page } from '@playwright/test';

/**
 * Keyboard navigation (KeyboardNavigationModule, `keyboardNavigation: true`) —
 * real-browser behaviour the jsdom unit tests cannot fully model: a document
 * `keydown` for F6 / Shift+F6 dispatched from the real focused element cycles
 * the active group and moves DOM focus into the newly-active group's content.
 * jsdom has no real focus routing across laid-out group elements.
 */
test.describe('keyboard navigation (F6)', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        const ids = await page.evaluate(() =>
            (window as any).__dv.setupTwoGroups()
        );
        await expect(
            page.locator('.dv-tabs-and-actions-container')
        ).toHaveCount(2);
        return ids as { first: string; second: string };
    };

    const activeGroupId = (page: Page) =>
        page.evaluate(() => (window as any).__dv.activeGroupId());

    test('F6 moves the active group to the next group and back', async ({
        page,
    }) => {
        const ids = await setup(page);

        await page.locator('.dv-tab', { hasText: 'one' }).click();
        await expect.poll(() => activeGroupId(page)).toBe(ids.first);

        await page.keyboard.press('F6');
        await expect.poll(() => activeGroupId(page)).toBe(ids.second);

        await page.keyboard.press('Shift+F6');
        await expect.poll(() => activeGroupId(page)).toBe(ids.first);
    });

    test('a popup of the header stays above the content', async ({ page }) => {
        await setup(page);
        const isOnTop = await page.evaluate(() => {
            const popup = document.createElement('div');
            popup.style.cssText =
                'position:absolute;width:100px;height:100px;top:0;right:0';
            document
                .querySelector('.dv-tabs-and-actions-container')!
                .append(popup);
            const { left, bottom } = popup.getBoundingClientRect();
            return document.elementFromPoint(left + 5, bottom - 5) === popup;
        });
        expect(isOnTop).toBe(true);
    });

    test('F6 moves DOM focus into the newly-active group', async ({ page }) => {
        const ids = await setup(page);

        await page.locator('.dv-tab', { hasText: 'one' }).click();
        await expect.poll(() => activeGroupId(page)).toBe(ids.first);

        await page.keyboard.press('F6');
        await expect.poll(() => activeGroupId(page)).toBe(ids.second);

        // DOM focus now lives inside the active (second) group's element — the
        // service focused its content after activating it. There is exactly one
        // `.dv-active-group`, and it is the one that holds focus.
        const focusInActiveGroup = await page.evaluate(() => {
            const active = document.activeElement;
            const activeGroup = document.querySelector('.dv-active-group');
            return !!(activeGroup && active && activeGroup.contains(active));
        });
        expect(focusInActiveGroup).toBe(true);
    });

    for (const renderer of ['onlyWhenVisible', 'always']) {
        test(`F6 draws a focus ring around ${renderer} content; a click does not`, async ({
            page,
        }) => {
            await page.goto('/e2e/fixtures/a11y.html');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate((value) => {
                for (const panel of (window as any).__a11y.api.panels) {
                    panel.api.setRenderer(value);
                }
            }, renderer);
            const content = page.locator(
                '.dv-active-group .dv-content-container'
            );
            // What draws the ring over the active group's content, if anything,
            // and whether it fits that content.
            const ring = () =>
                content.evaluate((container) => {
                    const box = container.getBoundingClientRect();
                    const ringOf = (element: Element) =>
                        getComputedStyle(
                            element,
                            element === container ? '::before' : '::after'
                        );
                    const drawnBy = [
                        container,
                        ...document.querySelectorAll('.dv-render-overlay'),
                    ].filter(
                        (element) =>
                            ringOf(element).outlineStyle === 'solid' &&
                            getComputedStyle(element).visibility === 'visible'
                    );
                    return drawnBy.map((element) => {
                        const style = ringOf(element);
                        return {
                            isOverlay: element !== container,
                            fits:
                                Math.abs(parseFloat(style.width) - box.width) <
                                    1 &&
                                Math.abs(
                                    parseFloat(style.height) - box.height
                                ) < 1,
                        };
                    });
                });

            await page
                .getByRole('tab', { name: 'Search', exact: true })
                .focus();
            await page.keyboard.press('F6');
            await expect(content).toBeFocused();
            await expect.poll(ring).toEqual(
                renderer === 'always'
                    ? [
                          { isOverlay: false, fits: true },
                          { isOverlay: true, fits: true },
                      ]
                    : [{ isOverlay: false, fits: true }]
            );

            // another group's content, by an empty part of it
            const bounds = (await page
                .locator('.dv-groupview', {
                    has: page.getByRole('tab', { name: 'Explorer' }),
                })
                .locator('.dv-content-container')
                .boundingBox())!;
            await page.mouse.click(
                bounds.x + bounds.width / 2,
                bounds.y + bounds.height - 20
            );
            await expect(page.locator('.dv-active-group')).toContainText(
                'Explorer'
            );
            await expect.poll(ring).toEqual([]);
        });
    }
});
