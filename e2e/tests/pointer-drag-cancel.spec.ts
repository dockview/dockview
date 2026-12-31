import { expect, test } from '@playwright/test';
import { tabGrip } from './dragModes';

/**
 * Escape pressed during a pointer drag. The browser handles it for an HTML5
 * drag, and Playwright simulates that without the `dragleave` a browser sends,
 * so this names the pointer backend.
 */
test.describe('pointer drag cancel', () => {
    for (const [what, selector] of [
        ['tab', '[data-tab-panel-id="one"]'],
        ['group', '.dv-void-container'],
    ]) {
        test(`Escape cancels a ${what} drag`, async ({ page }) => {
            await page.goto('/e2e/fixtures/index.html?compass=0&dnd=pointer');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate(() => {
                (window as any).__dv.setupTwoGroupsOfTwo();
                (window as any).__escapesSeen = 0;
                document.addEventListener('keydown', (event) => {
                    if (event.key === 'Escape') {
                        (window as any).__escapesSeen++;
                    }
                });
            });
            const layout = () =>
                page.evaluate(() =>
                    (window as any).__dockview.groups.map((group: any) => [
                        group.element.getBoundingClientRect().top,
                        ...group.panels.map((panel: any) => panel.id),
                    ])
                );
            const overlay = page.locator(
                '.dv-drop-target-anchor, .dv-drop-target-selection'
            );
            const app = (await page.locator('#app').boundingBox())!;
            const target = {
                x: app.x + app.width * 0.75,
                y: app.y + app.height - 40,
            };
            const drag = async () => {
                const box = (await page
                    .locator(selector)
                    .first()
                    .boundingBox())!;
                const grip = tabGrip(box);
                await page.mouse.move(grip.x, grip.y);
                await page.mouse.down();
                await page.mouse.move(grip.x + 8, grip.y, { steps: 3 });
                await page.mouse.move(target.x, target.y, { steps: 10 });
                await expect(overlay).toHaveCount(1);
            };

            const before = await layout();
            await drag();
            await page.keyboard.press('Escape');
            await expect(overlay).toHaveCount(0);

            // neither moving on nor letting go picks the drag up again
            await page.mouse.move(target.x - 60, target.y, { steps: 5 });
            await expect(overlay).toHaveCount(0);
            await page.mouse.up();
            expect(await layout()).toEqual(before);
            expect(
                await page.evaluate(() => (window as any).__escapesSeen)
            ).toBe(0);

            // the next drag drops
            await drag();
            await page.mouse.up();
            await expect.poll(layout).not.toEqual(before);
        });
    }
});
