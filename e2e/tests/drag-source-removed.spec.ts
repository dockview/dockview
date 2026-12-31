import { expect } from '@playwright/test';
import { test, tabGrip } from './dragModes';

/**
 * An app may close or move what the user is dragging before they let go. The
 * browser ends an HTML5 drag itself; the pointer backend has to. Either way
 * nothing is dropped, nothing is left on screen and the next drag works.
 */
test.describe('removing what is being dragged', () => {
    const REMOVALS: Record<string, string> = {
        'its panel closes': `api.getPanel('one').api.close()`,
        'its panel moves to another group': `api.getPanel('one').api.moveTo({
            group: api.getPanel('three').group })`,
        'its group closes': `api.getPanel('one').group.api.close()`,
        'a layout is loaded': `api.fromJSON(api.toJSON())`,
    };
    for (const [name, removal] of Object.entries(REMOVALS)) {
        for (const header of [false, true]) {
            const source = header ? 'group' : 'tab';
            // moving or closing one panel leaves its group's header in place
            if (header && name.startsWith('its panel')) {
                continue;
            }
            test(`a ${source} drag ends when ${name}`, async ({ page }) => {
                const errors: string[] = [];
                page.on('pageerror', (error) => errors.push(error.message));
                await page.goto('/e2e/fixtures/index.html?compass=0');
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await page.evaluate(() =>
                    (window as any).__dv.setupTwoGroupsOfTwo()
                );
                const layout = () =>
                    page.evaluate(() =>
                        (window as any).__dockview.groups.map((group: any) =>
                            group.panels.map((panel: any) => panel.id)
                        )
                    );
                const boxOf = async (selector: string) =>
                    (await page.locator(selector).first().boundingBox())!;
                const overlay = page.locator(
                    '.dv-drop-target-anchor, .dv-drop-target-selection'
                );
                const app = await boxOf('#app');
                const inRightGroup = {
                    x: app.x + app.width * 0.75,
                    y: app.y + app.height - 40,
                };
                const dragFrom = async (grip: { x: number; y: number }) => {
                    await page.mouse.move(grip.x, grip.y);
                    await page.mouse.down();
                    await page.mouse.move(grip.x + 8, grip.y, { steps: 3 });
                    await page.mouse.move(inRightGroup.x, inRightGroup.y, {
                        steps: 10,
                    });
                    await expect(overlay).toHaveCount(1);
                };

                const tab = await boxOf('[data-tab-panel-id="one"]');
                const space = await boxOf('.dv-void-container');
                await dragFrom(
                    header
                        ? { x: space.x + 20, y: space.y + space.height / 2 }
                        : tabGrip(tab)
                );

                await page.evaluate((body) => {
                    new Function('api', body)((window as any).__dockview.api);
                }, removal);
                const after = await layout();
                await page.mouse.move(inRightGroup.x - 40, inRightGroup.y, {
                    steps: 5,
                });
                await expect(overlay).toHaveCount(0);
                await page.mouse.up();

                expect(await layout()).toEqual(after);
                expect(errors).toEqual([]);

                // the next drag docks the tab below the group on the right
                const next = await boxOf('[data-tab-panel-id="three"]');
                await dragFrom(tabGrip(next));
                await page.mouse.up();
                await expect.poll(layout).toHaveLength(after.length + 1);
                expect(errors).toEqual([]);
            });
        }
    }
});
