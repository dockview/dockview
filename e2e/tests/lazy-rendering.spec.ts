import { test, expect, type Page } from '@playwright/test';

/**
 * The lazy renderer (DV-131) in a real browser. Each content node is tagged
 * when first seen, so a check can tell the same node from a recreated one,
 * including after it has moved into a popout window's document and back.
 */
test.describe('lazy rendering', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            const dv = (window as any).__dockview;
            // only `one` is shown: the others are added inactive
            dv.addPanel({ id: 'one', component: 'default', renderer: 'lazy' });
            for (const id of ['two', 'three']) {
                dv.addPanel({
                    id,
                    component: 'default',
                    renderer: 'lazy',
                    inactive: true,
                });
            }
            dv.addPanel({
                id: 'side',
                component: 'default',
                position: { direction: 'right' },
            });
            (window as any).__nextTag = 0;
        });
    };

    /** The ids whose content exists in `page`, each with its tag. */
    const content = (page: Page) =>
        page.evaluate(() => {
            const tags: Record<string, string> = {};
            for (const el of Array.from(
                document.querySelectorAll<HTMLElement>('.dv-test-panel')
            )) {
                const opener = (window.opener ?? window) as any;
                el.dataset.tag ??= String(opener.__nextTag++);
                tags[el.textContent!] = el.dataset.tag;
            }
            return tags;
        });

    const show = (page: Page, id: string) =>
        page.evaluate(
            (id) => (window as any).__dockview.getGroupPanel(id).api.setActive(),
            id
        );

    test('only the shown panel has content at first', async ({ page }) => {
        await setup(page);
        expect(Object.keys(await content(page)).sort()).toEqual([
            'one',
            'side',
        ]);
    });

    test('a panel keeps its content once it has been shown', async ({
        page,
    }) => {
        await setup(page);
        const first = await content(page);

        await show(page, 'three');
        const second = await content(page);
        expect(second.one).toBe(first.one);
        expect(second.three).toBeDefined();
        expect(second.two).toBeUndefined();

        await show(page, 'one');
        expect((await content(page)).three).toBe(second.three);
    });

    test('maximising and restoring another group recreates nothing', async ({
        page,
    }) => {
        await setup(page);
        await show(page, 'three');
        await show(page, 'one');
        const before = await content(page);
        expect(before.three).toBeDefined();

        await page.evaluate(() => {
            const dv = (window as any).__dockview;
            dv.getGroupPanel('side').api.maximize();
        });
        await page.evaluate(() =>
            (window as any).__dockview.exitMaximizedGroup()
        );

        expect(await content(page)).toEqual(before);
    });

    test('moving into a popout window and back keeps the content', async ({
        page,
        context,
    }) => {
        await setup(page);
        await show(page, 'one');
        await show(page, 'three');
        const before = await content(page);
        expect(before.one).toBeDefined();

        const [popout] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => {
                const dv = (window as any).__dockview;
                return dv.addPopoutGroup(dv.getGroupPanel('three').group);
            }),
        ]);
        await popout.waitForLoadState();
        await expect(popout.locator('.dv-test-panel').first()).toBeAttached();
        expect((await content(popout)).three).toBe(before.three);

        await popout.close();
        await expect
            .poll(() => page.evaluate(() => (window as any).__dv.popoutCount()))
            .toBe(0);

        const after = await content(page);
        expect(after.three).toBe(before.three);
        expect(after.one).toBe(before.one);
    });

    test('maxCached releases hidden content, which is created again when shown', async ({
        page,
    }) => {
        await setup(page);
        await show(page, 'one');
        await show(page, 'three');
        const before = await content(page);

        await page.evaluate(() =>
            (window as any).__dockview.updateOptions({
                lazyRendering: { maxCached: 0 },
            })
        );
        await expect
            .poll(async () => Object.keys(await content(page)).sort())
            .toEqual(['side', 'three']);

        await show(page, 'one');
        const after = await content(page);
        expect(after.one).toBeDefined();
        expect(after.one).not.toBe(before.one);
    });
});
