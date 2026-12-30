import { test, expect, type Page } from '@playwright/test';

/**
 * A tab click activates its panel inside an animation frame. The panel shown
 * has to be in place by the end of that same frame: a frame later, the group
 * is painted once with neither the old panel nor the new one.
 */
test.describe('switching tabs', () => {
    /** Per painted frame, the panels on show, while `action` runs. */
    const recordFrames = async (page: Page, action: () => Promise<void>) => {
        await page.evaluate(() => {
            const w = window as any;
            w.__frames = [];
            w.__recording = true;
            // a message posted from a frame arrives after that frame is painted
            const channel = new MessageChannel();
            channel.port1.onmessage = () =>
                w.__frames.push(
                    Array.from(
                        document.querySelectorAll<HTMLElement>('.dv-test-panel')
                    )
                        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
                        .map((el) => el.textContent)
                        .join('+')
                );
            const onFrame = () => {
                channel.port2.postMessage(0);
                if (w.__recording) {
                    requestAnimationFrame(onFrame);
                }
            };
            requestAnimationFrame(onFrame);
        });
        await action();
        return page.evaluate(() => {
            const w = window as any;
            w.__recording = false;
            return w.__frames as string[];
        });
    };

    const isShown = (page: Page, id: string) =>
        page.waitForFunction(
            (id) => {
                const el = Array.from(
                    document.querySelectorAll<HTMLElement>('.dv-test-panel')
                ).find((el) => el.textContent === id);
                return (
                    !!el?.checkVisibility({ visibilityProperty: true }) &&
                    (window as any).__frames.at(-1) === id
                );
            },
            id
        );

    for (const renderer of ['onlyWhenVisible', 'always', 'lazy']) {
        test(`shows one panel in every frame: ${renderer}`, async ({
            page,
        }) => {
            // only the native drag backend waits for a frame on a tab click
            await page.goto('/e2e/fixtures/index.html?dnd=html5');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate((renderer) => {
                const dv = (window as any).__dockview;
                for (const id of ['one', 'two']) {
                    dv.addPanel({
                        id,
                        component: 'default',
                        renderer,
                        inactive: id === 'two',
                    });
                }
            }, renderer);
            await expect(
                page.locator('.dv-test-panel', { hasText: 'one' })
            ).toBeVisible();

            const frames = await recordFrames(page, async () => {
                // `two` has not been shown before the first click
                for (const id of ['two', 'one', 'two']) {
                    await page.locator('.dv-tab', { hasText: id }).click();
                    await isShown(page, id);
                }
            });

            expect(frames.filter((f) => f !== 'one' && f !== 'two')).toEqual(
                []
            );
        });
    }
});
