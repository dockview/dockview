import { test, expect, Page } from '@playwright/test';

/**
 * Tab context menu (ContextMenuModule) — real-browser behaviour the jsdom unit
 * tests cannot reach: a right-click (`contextmenu`) on a live tab element opens
 * a positioned popover in the group's popup host, and clicking a built-in item
 * ("Close", "Close Others") actually mutates the strip. jsdom has no real
 * pointer/contextmenu dispatch to a laid-out element and no popover geometry.
 */
test.describe('tab context menu', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            (window as any).__dv.addPanel('alpha');
            (window as any).__dv.addPanel('bravo');
            (window as any).__dv.addPanel('charlie');
        });
    };

    test('right-clicking a tab opens a menu with the configured items', async ({
        page,
    }) => {
        await setup(page);
        await expect(page.locator('.dv-tab')).toHaveCount(3);

        await page.locator('.dv-tab').first().click({ button: 'right' });

        const menu = page.locator('.dv-context-menu');
        await expect(menu).toBeVisible();
        await expect(menu).toHaveAttribute('role', 'menu');
        await expect(menu.locator('.dv-context-menu-item')).toHaveCount(3);
        await expect(menu).toContainText('Close');
    });

    test('a custom item as wide as the menu fits inside it', async ({
        page,
    }) => {
        await setup(page);
        await page.evaluate(() => {
            const element = document.createElement('button');
            element.className = 'dv-context-menu-item';
            element.style.width = '100%';
            element.textContent = 'Float this tab somewhere else';
            (window as any).__dockview.updateOptions({
                // a rounded theme, which insets the rows
                theme: (window as any).dockview.themeLightSpaced,
                getTabContextMenuItems: () => ['close', { element }],
            });
        });
        await page.locator('.dv-tab').first().click({ button: 'right' });

        const menu = page.locator('.dv-context-menu');
        await expect(menu.locator('button')).toBeVisible();
        const [rows, overflow] = await menu.evaluate((element) => [
            [...element.querySelectorAll('.dv-context-menu-item')].map(
                (row) => row.getBoundingClientRect().right
            ),
            element.scrollWidth - element.clientWidth,
        ]);
        expect(overflow).toBe(0);
        expect(rows).toHaveLength(2);
        expect(rows[1]).toBeCloseTo(rows[0], 1);
    });

    test('clicking "Close" closes just that panel', async ({ page }) => {
        await setup(page);
        await page
            .locator('.dv-tab', { hasText: 'alpha' })
            .click({ button: 'right' });
        await expect(page.locator('.dv-context-menu')).toBeVisible();

        await page
            .locator('.dv-context-menu-item', { hasText: 'Close' })
            .first()
            .click();

        await expect(page.locator('.dv-context-menu')).toHaveCount(0);
        await expect(page.locator('.dv-tab')).toHaveCount(2);
        await expect(page.locator('.dv-tab', { hasText: 'alpha' })).toHaveCount(
            0
        );
        await expect(page.locator('.dv-tab', { hasText: 'bravo' })).toHaveCount(
            1
        );
    });

    test('clicking "Close Others" leaves only the clicked panel', async ({
        page,
    }) => {
        await setup(page);
        await page
            .locator('.dv-tab', { hasText: 'bravo' })
            .click({ button: 'right' });
        await expect(page.locator('.dv-context-menu')).toBeVisible();

        await page
            .locator('.dv-context-menu-item', { hasText: 'Close Others' })
            .click();

        await expect(page.locator('.dv-context-menu')).toHaveCount(0);
        await expect(page.locator('.dv-tab')).toHaveCount(1);
        await expect(page.locator('.dv-tab', { hasText: 'bravo' })).toHaveCount(
            1
        );
    });

    test('clicking "Close All" closes every panel in the group', async ({
        page,
    }) => {
        await setup(page);
        await page
            .locator('.dv-tab', { hasText: 'bravo' })
            .click({ button: 'right' });
        await expect(page.locator('.dv-context-menu')).toBeVisible();

        await page
            .locator('.dv-context-menu-item', { hasText: 'Close All' })
            .click();

        await expect(page.locator('.dv-context-menu')).toHaveCount(0);
        await expect(page.locator('.dv-tab')).toHaveCount(0);
    });

    test('clicking outside the menu dismisses it without closing anything', async ({
        page,
    }) => {
        await setup(page);
        await page.locator('.dv-tab').first().click({ button: 'right' });
        await expect(page.locator('.dv-context-menu')).toBeVisible();

        // A click away from the popover closes it (dismissable layer). Wait past
        // the popover's outside-pointerdown grace window (200ms) first.
        await page.waitForTimeout(250);
        await page.mouse.click(600, 450);
        await expect(page.locator('.dv-context-menu')).toHaveCount(0);
        await expect(page.locator('.dv-tab')).toHaveCount(3);
    });

    test.describe('held open by a finger', () => {
        test.use({ hasTouch: true });

        const hold = async (page: Page, target: string) => {
            const box = (await page.locator(target).first().boundingBox())!;
            const point = {
                x: box.x + box.width / 2,
                y: box.y + box.height / 2,
            };
            const session = await page.context().newCDPSession(page);
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [point],
            });
            return {
                point,
                release: () =>
                    session.send('Input.dispatchTouchEvent', {
                        type: 'touchEnd',
                        touchPoints: [],
                    }),
            };
        };

        // The release click lands on a menu item only where the menu is moved
        // to stay in view, so the strip goes to the bottom.
        for (const heldFor of [0, 700]) {
            test(`lifting the finger after ${heldFor}ms more presses no item`, async ({
                page,
                browserName,
            }) => {
                test.skip(browserName !== 'chromium', 'touch goes through CDP');
                await page.goto(
                    '/e2e/fixtures/index.html?headerPosition=bottom'
                );
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await page.evaluate(() => {
                    for (const id of ['alpha', 'bravo', 'charlie']) {
                        (window as any).__dv.addPanel(id);
                    }
                    (window as any).__clicks = 0;
                    window.addEventListener(
                        'click',
                        () => (window as any).__clicks++,
                        { capture: true }
                    );
                });

                const { point, release } = await hold(page, '.dv-tab');
                const menu = page.locator('.dv-context-menu');
                await expect(menu).toBeVisible();
                await expect
                    .poll(() =>
                        page.evaluate(
                            ({ x, y }) =>
                                !!document
                                    .elementFromPoint(x, y)
                                    ?.closest('.dv-context-menu-item'),
                            point
                        )
                    )
                    .toBe(true);
                await page.waitForTimeout(heldFor);
                await release();

                // The browser did send the click.
                await expect
                    .poll(() => page.evaluate(() => (window as any).__clicks))
                    .toBe(1);
                await expect(menu).toBeVisible();
                await expect(page.locator('.dv-tab')).toHaveCount(3);

                await menu
                    .locator('.dv-context-menu-item')
                    .getByText('Close', { exact: true })
                    .tap();
                await expect(menu).toHaveCount(0);
                await expect(page.locator('.dv-tab')).toHaveCount(2);
            });
        }
    });
});
