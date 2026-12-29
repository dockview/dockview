import { test, expect, Page } from '@playwright/test';

/**
 * Stylesheets added, edited or removed in the opener after a popout opens
 * reach the popout, checked on computed styles in the real second window.
 */
test.describe('popout styles follow the opener', () => {
    async function openPopout(page: Page, context: import('@playwright/test').BrowserContext) {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => (window as any).__dv.addPanel('alpha'));

        const [popout] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await popout.waitForLoadState();
        await expect(popout.locator('.dv-test-panel')).toBeVisible();
        return popout;
    }

    const colorIn = (popout: Page) =>
        popout
            .locator('.dv-test-panel')
            .evaluate((el) => getComputedStyle(el).color);

    test('a style added, edited and removed after opening', async ({
        page,
        context,
    }) => {
        const popout = await openPopout(page, context);
        const before = await colorIn(popout);

        await page.evaluate(() => {
            const style = document.createElement('style');
            style.id = 'late';
            style.textContent = '.dv-test-panel { color: rgb(1, 2, 3); }';
            document.head.appendChild(style);
        });
        await expect.poll(() => colorIn(popout)).toBe('rgb(1, 2, 3)');

        await page.evaluate(() => {
            document.getElementById('late')!.textContent =
                '.dv-test-panel { color: rgb(7, 8, 9); }';
        });
        await expect.poll(() => colorIn(popout)).toBe('rgb(7, 8, 9)');

        await page.evaluate(() => document.getElementById('late')!.remove());
        await expect.poll(() => colorIn(popout)).toBe(before);
    });

    test('a print-only style does not apply on screen', async ({
        page,
        context,
    }) => {
        const popout = await openPopout(page, context);
        const before = await colorIn(popout);

        await page.evaluate(() => {
            const style = document.createElement('style');
            style.media = 'print';
            style.textContent = '.dv-test-panel { color: rgb(1, 2, 3); }';
            document.head.appendChild(style);
        });
        await expect
            .poll(() => popout.locator('head style[media="print"]').count())
            .toBe(1);
        expect(await colorIn(popout)).toBe(before);
    });

    test('a stylesheet link added after opening', async ({ page, context }) => {
        const popout = await openPopout(page, context);

        await page.evaluate(() => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/e2e/fixtures/popout-late.css';
            document.head.appendChild(link);
        });
        await expect
            .poll(() =>
                popout
                    .locator('.dv-test-panel')
                    .evaluate((el) => getComputedStyle(el).outlineColor)
            )
            .toBe('rgb(4, 5, 6)');
    });

    test('insertRule reaches the popout after refreshPopoutStyles()', async ({
        page,
        context,
    }) => {
        const popout = await openPopout(page, context);

        await page.evaluate(() => {
            const style = document.createElement('style');
            style.id = 'cssom';
            document.head.appendChild(style);
        });
        await expect
            .poll(() => popout.locator('head style').count())
            .toBeGreaterThan(0);

        await page.evaluate(() => {
            const style = document.getElementById('cssom') as HTMLStyleElement;
            style.sheet!.insertRule('.dv-test-panel { color: rgb(1, 2, 3); }');
            (window as any).__dv.refreshPopoutStyles();
        });
        await expect.poll(() => colorIn(popout)).toBe('rgb(1, 2, 3)');
    });

    test('constructed stylesheets keep their media and disabled state', async ({
        page,
        context,
    }) => {
        const popout = await openPopout(page, context);
        const before = await colorIn(popout);

        const adopt = (init: CSSStyleSheetInit) =>
            page.evaluate((init) => {
                const sheet = new CSSStyleSheet(init);
                sheet.replaceSync('.dv-test-panel { color: rgb(1, 2, 3); }');
                document.adoptedStyleSheets = [sheet];
                (window as any).__dv.refreshPopoutStyles();
            }, init);

        await adopt({ media: 'print' });
        expect(await colorIn(popout)).toBe(before);
        await adopt({ disabled: true });
        expect(await colorIn(popout)).toBe(before);
        await adopt({ media: 'screen' });
        expect(await colorIn(popout)).toBe('rgb(1, 2, 3)');
    });
});
