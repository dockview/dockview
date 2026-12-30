import { test, expect, Page } from '@playwright/test';

/**
 * What is drawn to match the theme keeps matching it when the theme changes,
 * by the option or by CSS alone, and hides what it covers in every theme.
 * Real-browser only: it is about computed colours, sizes and pixels.
 */
const open = async (page: Page, query = '') => {
    await page.goto(`/e2e/fixtures/index.html${query}`);
    await page.waitForFunction(() => (window as any).__ready === true);
};

/** Recolours the theme without dockview hearing of it. */
const recolour = (page: Page) =>
    page.addStyleTag({
        content: `[class*='dockview-theme'] {
            --dv-group-view-background-color: rgb(10, 20, 30) !important;
            --dv-tabs-and-actions-container-background-color: rgb(40, 50, 60) !important;
        }`,
    });

const background = (page: Page, selector: string) =>
    page
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).backgroundColor);

const addEdge = (page: Page) =>
    page.evaluate(() => {
        const dockview = (window as any).__dockview;
        dockview.addPanel({ id: 'main', component: 'default' });
        dockview.addEdgeGroup('left', {
            id: 'edge',
            initialSize: 200,
            collapsed: true,
        });
        dockview.addPanel({
            id: 'tool',
            component: 'default',
            position: { referenceGroup: 'edge' },
        });
    });

test('the title bar of a docked edge group follows a CSS colour change', async ({
    page,
}) => {
    await open(page);
    await addEdge(page);
    await page.evaluate(() =>
        (window as any).__dockview.api.pinEdgeGroup('left')
    );
    await expect(page.locator('.dv-edge-peek-header')).toBeVisible();
    await recolour(page);
    expect(await background(page, '.dv-edge-peek-header')).toBe(
        'rgb(40, 50, 60)'
    );
});

test('a peeking edge group follows a CSS colour change', async ({ page }) => {
    await open(page);
    await addEdge(page);
    await page.evaluate(() =>
        (window as any).__dockview.api.peekEdgeGroup('left', true)
    );
    await expect(page.locator('.dv-edge-peek')).toBeVisible();
    await recolour(page);
    expect(await background(page, '.dv-edge-peek-header')).toBe(
        'rgb(40, 50, 60)'
    );
    expect(await background(page, '.dv-edge-peek')).toBe('rgb(10, 20, 30)');
});

test('a collapsed edge strip whose tabs wrap is resized by a theme switch', async ({
    page,
}) => {
    const width = () =>
        page
            .locator('.dv-tab', { hasText: 'tool' })
            .evaluate(
                (element) =>
                    element
                        .closest('.dv-tabs-and-actions-container')!
                        .getBoundingClientRect().width
            );

    await open(page, '?overflow=wrap&theme=visualStudio');
    await addEdge(page);
    const wanted = await width();

    await open(page, '?overflow=wrap&theme=catppuccinMochaSpaced');
    await addEdge(page);
    expect(await width()).not.toBe(wanted);
    await page.evaluate(() =>
        (window as any).__dockview.updateOptions({
            theme: (window as any).dockview.themeVisualStudio,
        })
    );
    await expect.poll(width).toBe(wanted);
});

test('no tab shows through the pinned ones it is scrolled under, in any theme', async ({
    page,
}) => {
    await open(page);
    await page.addStyleTag({
        // the strip's own scrollbar fades out over it
        content: `* { transition: none !important; animation: none !important }
            [class*='dv-scrollbar'] { display: none !important }`,
    });
    const themes = await page.evaluate(() => {
        const lib = (window as any).dockview;
        const dockview = (window as any).__dockview;
        const add = (id: string, position?: object) =>
            dockview.addPanel({ id, component: 'default', position });
        add('pinned one');
        for (let i = 0; i < 30; i++) {
            add(`panel ${i}`, { referencePanel: 'pinned one' });
        }
        add('pinned two', { referencePanel: 'pinned one' });
        const { model } = dockview.getGroupPanel('panel 0').group;
        const group = model.createTabGroup({ label: 'group' });
        model.addPanelToTabGroup(group.id, 'panel 1');
        model.addPanelToTabGroup(group.id, 'panel 2');
        dockview.getGroupPanel('pinned one').api.setPinned(true);
        dockview.getGroupPanel('pinned two').api.setPinned(true);
        return Object.keys(lib).filter(
            (name) => /^theme[A-Z]/.test(name) && lib[name]?.className
        );
    });
    expect(themes.length).toBeGreaterThan(20);

    const pinned = page.locator('.dv-tab--pinned-sticky');
    for (const theme of themes) {
        await page.evaluate((theme) => {
            const dockview = (window as any).__dockview;
            dockview.updateOptions({ theme: (window as any).dockview[theme] });
            dockview.getGroupPanel('panel 1').api.setActive();
        }, theme);
        await expect(pinned).toHaveCount(2);
        const first = (await pinned.first().boundingBox())!;
        const last = (await pinned.last().boundingBox())!;
        const clip = {
            x: first.x,
            y: first.y,
            width: last.x + last.width - first.x,
            height: first.height,
        };
        for (const left of [40, 110]) {
            await page.evaluate((left) => {
                document.querySelector('.dv-tabs-container')!.scrollLeft = left;
            }, left);
            await page.waitForTimeout(30);
            const over = await page.screenshot({ clip });
            const style = await page.addStyleTag({
                content: `.dv-tabs-container > :not(.dv-tab--pinned-sticky) {
                    visibility: hidden !important;
                }`,
            });
            const alone = await page.screenshot({ clip });
            await style.evaluate((element) => (element as Element).remove());
            expect
                .soft(over.equals(alone), `${theme}, scrolled by ${left}`)
                .toBe(true);
        }
    }
});

test('pinned tabs that get narrower uncover the tab after them', async ({
    page,
}) => {
    await open(page);
    await page.evaluate(() => {
        const dockview = (window as any).__dockview;
        const others = Array.from({ length: 30 }, (_, i) => `panel ${i}`);
        for (const id of ['pinned one', 'pinned two', 'next', ...others]) {
            dockview.addPanel({ id, component: 'default' });
        }
        dockview.getGroupPanel('next').api.setActive();
        dockview.getGroupPanel('pinned one').api.setPinned(true);
        dockview.getGroupPanel('pinned two').api.setPinned(true);
    });
    /** How far the next tab is from the backdrop, but for rounding. */
    const gap = () =>
        page.evaluate(() => {
            const strip = document.querySelector('.dv-tabs-container')!;
            const next = [...strip.querySelectorAll('.dv-tab')].find(
                (tab) => tab.textContent === 'next'
            )!;
            const { width } = getComputedStyle(strip, '::before');
            const distance =
                next.getBoundingClientRect().left -
                strip.getBoundingClientRect().left -
                Number.parseFloat(width);
            return Math.abs(distance) < 2 ? 0 : distance;
        });
    // now, as a scroll measures the pinned tabs again
    await page.evaluate(() => {
        document.querySelector('.dv-tabs-container')!.scrollLeft = 0;
    });
    await expect.poll(gap).toBe(0);
    await page.evaluate(() =>
        (window as any).__dockview.updateOptions({
            pinnedTabs: { enabled: true, compact: true },
        })
    );
    await expect.poll(gap).toBe(0);
});

test('the pinned tabs have the colour the app gives the strip, and the theme its own', async ({
    page,
}) => {
    await open(page);
    await page.evaluate(() => {
        const dockview = (window as any).__dockview;
        for (const id of ['pinned one', 'next']) {
            dockview.addPanel({ id, component: 'default' });
        }
        dockview.getGroupPanel('pinned one').api.setPinned(true);
    });
    const colours = () =>
        page.evaluate(() => {
            const strip = document.querySelector('.dv-tabs-container')!;
            return {
                strip: getComputedStyle(
                    strip.closest('.dv-tabs-and-actions-container')!
                ).backgroundColor,
                backdrop: getComputedStyle(
                    strip,
                    '::before'
                ).backgroundImage.match(/rgba?\([^)]*\)/)![0],
            };
        });
    const themed = await colours();
    expect(themed.backdrop).toBe(themed.strip);

    await recolour(page);
    expect(await colours()).toEqual({
        strip: 'rgb(40, 50, 60)',
        backdrop: 'rgb(40, 50, 60)',
    });

    await page.addStyleTag({
        content: `.dv-tabs-and-actions-container {
            background: rgb(1, 2, 3) !important;
        }`,
    });
    await page.evaluate(() =>
        (window as any).__dockview.addPanel({ id: 'z', component: 'default' })
    );
    await expect
        .poll(colours)
        .toEqual({ strip: 'rgb(1, 2, 3)', backdrop: 'rgb(1, 2, 3)' });
});
