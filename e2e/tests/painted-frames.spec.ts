import { expect, type Page } from '@playwright/test';
import { test } from './dragModes';
import { expectPaintedInEveryFrame } from './paintedFrames';

/**
 * No action may paint a frame in which a group is empty, or its panel is out
 * of place. The `always` renderer is the one most at risk: its panels sit in
 * an overlay that has to follow the group.
 */
for (const renderer of ['onlyWhenVisible', 'always', 'lazy']) {
    test.describe(`painted frames: ${renderer}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.goto('/e2e/fixtures/index.html');
            await page.waitForFunction(() => (window as any).__ready === true);
            // one, two (tabs) | three
            await page.evaluate((renderer) => {
                const dv = (window as any).__dockview;
                const add = (id: string, more: object) =>
                    dv.addPanel({ id, component: 'default', renderer, ...more });
                add('one', {});
                add('two', { inactive: true });
                add('three', {
                    inactive: true,
                    position: { referencePanel: 'one', direction: 'right' },
                });
            }, renderer);
            await expect(
                page.locator('.dv-test-panel', { hasText: 'one' })
            ).toBeVisible();
        });

        const run = async (page: Page, action: (dv: any) => void) => {
            const dv = await page.evaluateHandle(
                () => (window as any).__dockview
            );
            await dv.evaluate(action);
        };

        test('switching tabs', async ({ page }) => {
            // `two` is shown for the first time by the first click
            for (const id of ['two', 'one', 'two']) {
                await expectPaintedInEveryFrame(page, () =>
                    page.locator('.dv-tab', { hasText: id }).click()
                );
                await expect(
                    page.locator('.dv-test-panel', { hasText: id })
                ).toBeVisible();
            }
        });

        test('closing the active tab', async ({ page }) => {
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) => void dv.getGroupPanel('one').api.close())
            );
        });

        test('maximizing and restoring', async ({ page }) => {
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) => dv.getGroupPanel('one').api.maximize())
            );
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) => dv.getGroupPanel('one').api.exitMaximized())
            );
        });

        test('floating a group and docking it again', async ({ page }) => {
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) =>
                    void dv.addFloatingGroup(dv.getGroupPanel('one'))
                )
            );
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) =>
                    dv.getGroupPanel('one').api.moveTo({
                        group: dv.getGroupPanel('three').group,
                        position: 'left',
                    })
                )
            );
        });

        test('moving a panel to another group', async ({ page }) => {
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) =>
                    dv.getGroupPanel('one').api.moveTo({
                        group: dv.getGroupPanel('three').group,
                        position: 'center',
                    })
                )
            );
        });

        test('collapsing and expanding an edge group', async ({ page }) => {
            await page.evaluate((renderer) => {
                const dv = (window as any).__dockview;
                dv.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
                dv.addPanel({
                    id: 'four',
                    component: 'default',
                    renderer,
                    position: { referenceGroup: 'edge', direction: 'within' },
                });
            }, renderer);
            await expect(
                page.locator('.dv-test-panel', { hasText: 'four' })
            ).toBeVisible();
            for (const collapsed of [true, false]) {
                await expectPaintedInEveryFrame(page, () =>
                    page.evaluate((collapsed) => {
                        const { api } = (window as any).__dockview.getGroupPanel(
                            'four'
                        ).group;
                        collapsed ? api.collapse() : api.expand();
                    }, collapsed)
                );
            }
        });

        test('popping a group out and closing its window', async ({
            page,
        }) => {
            const opened = page.waitForEvent('popup');
            await expectPaintedInEveryFrame(page, () =>
                run(page, (dv) =>
                    void dv.addPopoutGroup(dv.getGroupPanel('one').group)
                )
            );
            const popout = await opened;
            await expect(
                popout.locator('.dv-test-panel', { hasText: 'one' })
            ).toBeVisible();
            await expectPaintedInEveryFrame(page, () => popout.close());
            await expect(
                page.locator('.dv-test-panel', { hasText: 'one' })
            ).toBeVisible();
        });
    });
}
