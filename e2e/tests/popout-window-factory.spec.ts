import { test, expect, type Page } from '@playwright/test';

/**
 * `popoutWindowFactory` and `popoutWindowFeatures` (DV-91) with a real second
 * window: the factory opens the window itself, and dockview moves the group
 * into whatever window it returns.
 */
test.describe('popout window factory', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            (window as any).__dv.addPanel('alpha');
            (window as any).__dv.addPanel('beta'); // beta active, same group
        });
    };

    test('the group opens in the window the factory returns', async ({
        page,
        context,
    }) => {
        await setup(page);
        await page.evaluate(() => {
            const w = window as any;
            w.__requests = [];
            w.__dockview.updateOptions({
                popoutWindowFeatures: { dockviewPopout: true },
                popoutWindowFactory: (request: any) => {
                    w.__requests.push(request);
                    return window.open(
                        request.url,
                        request.id,
                        request.features
                    );
                },
            });
        });

        const [popout] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await popout.waitForLoadState();

        await expect(popout.locator('.dv-test-panel')).toContainText('beta');
        expect(
            await page.evaluate(() => (window as any).__dv.popoutCount())
        ).toBe(1);

        const requests = await page.evaluate(() =>
            (window as any).__requests.map((r: any) => ({
                url: r.url,
                features: r.features,
            }))
        );
        expect(requests).toHaveLength(1);
        expect(new URL(requests[0].url).pathname).toBe(
            '/e2e/fixtures/popout.html'
        );
        expect(requests[0].features.split(',')).toContain('dockviewPopout=1');
    });

    test('a factory that returns null leaves the group in the grid', async ({
        page,
    }) => {
        await setup(page);
        const opened = await page.evaluate(() => {
            const dv = (window as any).__dockview;
            dv.updateOptions({ popoutWindowFactory: () => null });
            return dv.addPopoutGroup(dv.activeGroup);
        });

        expect(opened).toBe(false);
        expect(
            await page.evaluate(() => (window as any).__dv.popoutCount())
        ).toBe(0);
        await expect(page.locator('.dv-test-panel')).toContainText('beta');
    });

    test('closing the factory window returns the group to the grid', async ({
        page,
        context,
    }) => {
        await setup(page);
        await page.evaluate(() =>
            (window as any).__dockview.updateOptions({
                popoutWindowFactory: (request: any) =>
                    window.open(request.url, request.id, request.features),
            })
        );

        const [popout] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await popout.waitForLoadState();
        await expect(popout.locator('.dv-test-panel')).toContainText('beta');

        await popout.close();

        await expect
            .poll(() => page.evaluate(() => (window as any).__dv.popoutCount()))
            .toBe(0);
        await expect(page.locator('.dv-test-panel')).toContainText('beta');
    });
});
