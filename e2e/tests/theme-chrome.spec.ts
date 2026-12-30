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
    // and last with a strip that the app paints itself
    for (const theme of [...themes, 'themeGraphite', 'own strip']) {
        if (theme === 'own strip') {
            await page.addStyleTag({
                content: `.dv-tabs-and-actions-container {
                    background: linear-gradient(90deg, red, blue) !important;
                }
                .dv-tab { background: transparent !important }`,
            });
        }
        await page.evaluate((theme) => {
            const dockview = (window as any).__dockview;
            const option = (window as any).dockview[theme];
            if (option) {
                dockview.updateOptions({ theme: option });
            }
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
        for (const id of ['pinned one', 'pinned two', 'a long next', ...others]) {
            dockview.addPanel({ id, component: 'default' });
        }
        dockview.getGroupPanel('pinned one').api.setPinned(true);
        dockview.getGroupPanel('pinned two').api.setPinned(true);
        document.querySelector('.dv-tabs-container')!.scrollLeft = 30;
    });
    /** How far what is left of the next tab is from the pinned ones. */
    const gap = () =>
        page.evaluate(() => {
            const pinned = document.querySelectorAll('.dv-tab--pinned-sticky');
            const next = document.querySelector<HTMLElement>(
                '.dv-tab.dv-pinned-sticky-clipped'
            )!;
            const clip = next.style.getPropertyValue('--dv-pinned-sticky-clip');
            const distance =
                next.getBoundingClientRect().left +
                Number.parseFloat(clip) -
                pinned[1].getBoundingClientRect().right;
            // but for rounding
            return Math.abs(distance) < 2 ? 0 : distance;
        });
    await expect.poll(gap).toBe(0);
    await page.evaluate(() =>
        (window as any).__dockview.updateOptions({
            pinnedTabs: { enabled: true, compact: true },
        })
    );
    await expect.poll(gap).toBe(0);
});

/** Once the strip has scrolled to the tab that was made active. */
const scrollStrip = async (page: Page, left: number) => {
    await page.waitForTimeout(300);
    await page.evaluate((left) => {
        document.querySelector('.dv-tabs-container')!.scrollLeft = left;
    }, left);
};

test('a tab dragged from under the pinned ones has a whole ghost', async ({
    page,
}) => {
    await open(page);
    await page.evaluate(() => {
        const dockview = (window as any).__dockview;
        dockview.updateOptions({ dndStrategy: 'pointer' });
        for (let i = 0; i < 30; i++) {
            dockview.addPanel({ id: `a long name ${i}`, component: 'default' });
        }
        dockview.getGroupPanel('a long name 0').api.setPinned(true);
    });
    await scrollStrip(page, 40);
    const tab = page.locator('.dv-tab.dv-pinned-sticky-clipped');
    await expect(tab).toHaveCount(1);
    const box = (await tab.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 60, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, y + 60, { steps: 5 });
    const ghost = page.locator('.dv-tab-ghost-drag');
    await expect(ghost).toBeVisible();
    await expect(ghost).toHaveCSS('clip-path', 'none');
    await page.mouse.up();
});

test('tabs that a drag moves aside are cut off where they are then', async ({
    page,
}) => {
    await open(page);
    await page.evaluate(() => {
        const dockview = (window as any).__dockview;
        const { themeAbyss } = (window as any).dockview;
        dockview.updateOptions({
            dndStrategy: 'pointer',
            theme: { ...themeAbyss, tabAnimation: 'smooth' },
        });
        const add = (id: string, position?: object) =>
            dockview.addPanel({ id, component: 'default', position });
        for (let i = 0; i < 30; i++) {
            add(`panel ${i}`);
        }
        add('other', { referencePanel: 'panel 0', direction: 'below' });
        dockview.getGroupPanel('panel 0').api.setPinned(true);
        dockview.getGroupPanel('panel 1').api.setPinned(true);
    });
    // with two tabs partly under the pinned ones
    await scrollStrip(page, 90);
    await expect(
        page.locator('.dv-tab.dv-pinned-sticky-clipped')
    ).toHaveCount(2);
    const other = (await page
        .locator('.dv-tab', { hasText: /^other$/ })
        .boundingBox())!;
    const pinned = (await page
        .locator('.dv-tab--pinned-sticky')
        .last()
        .boundingBox())!;
    const right = pinned.x + pinned.width;
    await page.mouse.move(other.x + 10, other.y + 10);
    await page.mouse.down();
    await page.mouse.move(right + 40, pinned.y + 60, { steps: 5 });
    await page.mouse.move(right - 15, pinned.y + 15, { steps: 5 });
    // the first of them makes room, which uncovers the second
    await expect(page.locator('.dv-tab--shifting')).toHaveCount(1);
    await expect(
        page.locator('.dv-tab.dv-pinned-sticky-clipped:not(.dv-tab--shifting)')
    ).toHaveCount(0);
    await page.mouse.up();
});
