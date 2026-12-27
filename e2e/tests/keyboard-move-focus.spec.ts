import { test, expect, Page } from '@playwright/test';

/**
 * A keyboard move takes every key, so it is cancelled when focus leaves the
 * dock. Real-browser only: which events fire when focus goes into an iframe or
 * crosses a shadow boundary is up to the platform.
 */
for (const shadow of [false, true]) {
    test.describe(`keyboard move and focus, ${shadow ? 'shadow' : 'light'} DOM`, () => {
        const setup = async (page: Page) => {
            await page.goto(
                `/e2e/fixtures/index.html${shadow ? '?shadow=1' : ''}`
            );
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate(() => {
                (window as any).__dv.addPanel('alpha');
                (window as any).__dv.addPanel('beta');
            });
        };

        /** A field or an iframe over the dock, or one in the active panel. */
        const add = (page: Page, tag: 'input' | 'iframe', place: string) =>
            page
                .locator(place === 'panel' ? '.dv-test-panel' : 'body')
                .first()
                .evaluate((parent, tag) => {
                    const element = document.createElement(tag);
                    element.id = 'added';
                    if (element instanceof HTMLIFrameElement) {
                        element.srcdoc = '<input id="field">';
                    }
                    if (parent === document.body) {
                        element.style.cssText =
                            'position:fixed;top:0;right:0;z-index:9999';
                    }
                    parent.append(element);
                }, tag);

        const startMove = async (page: Page) => {
            await page.locator('.dv-active-tab').first().focus();
            await page.keyboard.press('Control+m');
            await page.keyboard.press('Enter');
            await expect(page.locator('[data-dv-kbd-moving]')).toHaveCount(1);
        };

        test('a field outside the dock gets every key typed into it', async ({
            page,
        }) => {
            await setup(page);
            await add(page, 'input', 'page');
            await startMove(page);

            await page.locator('#added').click();
            await page.keyboard.type('a cab c');

            await expect(page.locator('#added')).toHaveValue('a cab c');
            await expect(page.locator('[data-dv-kbd-moving]')).toHaveCount(0);
            await expect(
                page.locator('.dv-keyboard-docking-hint')
            ).toHaveCount(0);
        });

        for (const place of ['page', 'panel']) {
            test(`going into an iframe in the ${place} cancels`, async ({
                page,
            }) => {
                await setup(page);
                await add(page, 'iframe', place);
                await startMove(page);

                const field = page.frameLocator('#added').locator('#field');
                await field.click();
                await page.keyboard.type('c c');

                await expect(field).toHaveValue('c c');
                await expect(page.locator('[data-dv-kbd-moving]')).toHaveCount(
                    0
                );
            });
        }

        test('focus coming back into the dock keeps the move', async ({
            page,
        }) => {
            await setup(page);
            await startMove(page);
            const tab = page.locator('.dv-active-tab').first();
            await tab.evaluate((element) => {
                element.blur();
                element.focus();
            });
            await expect(page.locator('[data-dv-kbd-moving]')).toHaveCount(1);
        });

        test('focus moving within the dock keeps the move', async ({
            page,
        }) => {
            await setup(page);
            await startMove(page);
            await page.locator('.dv-test-panel').first().click();
            await expect(page.locator('[data-dv-kbd-moving]')).toHaveCount(1);
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            await expect(page.locator('[data-dv-kbd-moving]')).toHaveCount(0);
        });
    });
}

for (const query of ['', '?shadow=1']) {
    test(`a move goes on between the dock's windows${query && ', shadow DOM'}`, async ({
        page,
        context,
    }) => {
        await page.goto(`/e2e/fixtures/index.html${query}`);
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            (window as any).__dv.addPanel('alpha');
            (window as any).__dv.addPanelAt('beta', 'right');
        });
        await page.locator('.dv-tab', { hasText: 'beta' }).focus();
        await page.keyboard.press('Control+m');
        const isMoving = page.locator('[data-dv-kbd-moving]');
        await expect(isMoving).toHaveCount(1);

        // a popout opened during the move
        const [win] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await win.waitForLoadState();
        const panel = win.locator('.dv-test-panel').first();
        await panel.click();
        await expect(isMoving).toHaveCount(1);
        await page.bringToFront();
        await page.locator('.dv-tab', { hasText: 'alpha' }).click();
        await expect(isMoving).toHaveCount(1);

        await panel.evaluate((element) => {
            const iframe = element.ownerDocument.createElement('iframe');
            iframe.srcdoc = '<input id="field">';
            element.append(iframe);
        });
        await win.bringToFront();
        await win.frameLocator('iframe').locator('#field').click();
        await expect(isMoving).toHaveCount(0);
    });
}
