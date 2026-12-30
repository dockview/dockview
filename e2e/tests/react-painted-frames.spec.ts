import { expect, test } from '@playwright/test';
import { expectPaintedInEveryFrame } from './paintedFrames';

/**
 * React renders when it chooses to, by default after the next paint if asked
 * from an animation frame, so content created as its panel is shown can miss
 * the frame. Jest cannot see this: `act` renders at once, and nothing paints.
 */
for (const renderer of ['onlyWhenVisible', 'always', 'lazy']) {
    test(`React: switching tabs paints no empty frame: ${renderer}`, async ({
        page,
    }) => {
        await page.goto('/e2e/fixtures/react.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate((renderer) => {
            for (const id of ['one', 'two', 'three']) {
                (window as any).__dockview.addPanel({
                    id,
                    component: 'default',
                    renderer,
                    inactive: id !== 'one',
                });
            }
        }, renderer);
        const panel = (id: string) =>
            page.locator('.dv-test-panel', { hasText: id });
        await expect(panel('one')).toBeVisible();

        for (const id of ['two', 'three', 'one', 'two']) {
            await expectPaintedInEveryFrame(page, () =>
                page.locator('.dv-tab', { hasText: id }).click()
            );
            await expect(panel(id)).toBeVisible();
        }
    });
}
