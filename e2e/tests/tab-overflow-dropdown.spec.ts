import { test, expect, Page } from '@playwright/test';

/**
 * Tab overflow dropdown — when a strip is too narrow for its tabs, the extras
 * collapse behind a dropdown handle; opening it and picking a hidden tab
 * activates that panel. Real-browser only: whether the strip overflows (and
 * which tabs are pushed into the dropdown) is decided from measured widths,
 * which jsdom can't produce.
 *
 * (pinned-tabs.spec.ts covers that a pinned tab is *excluded* from the
 * dropdown; this covers the open-and-select flow itself.)
 */
test.describe('tab overflow dropdown', () => {
    const setup = async (page: Page) => {
        await page.setViewportSize({ width: 300, height: 500 });
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            for (let i = 0; i < 12; i++)
                (window as any).__dv.addPanel('panel-long-title-' + i);
        });
    };

    test('selecting a hidden tab from the dropdown activates it', async ({
        page,
    }) => {
        await setup(page);

        const handle = page.locator('.dv-tabs-overflow-dropdown-default');
        await expect(handle).toBeVisible();
        await handle.click();

        const overflow = page.locator('.dv-tabs-overflow-container');
        await expect(overflow).toBeVisible();
        await expect(overflow.locator('.dv-tab')).not.toHaveCount(0);

        const hiddenTab = overflow.locator('.dv-tab').first();
        const title = (await hiddenTab.textContent())!.trim();
        await hiddenTab.click();

        await expect(page.locator('.dv-active-tab')).toHaveText(title);
        await expect(overflow).toHaveCount(0);
    });

    test('disableTabsOverflowList removes the dropdown while running, and brings it back', async ({
        page,
    }) => {
        await setup(page);
        const handle = page.locator('.dv-tabs-overflow-dropdown-default');
        await expect(handle).toBeVisible();
        const disable = (disableTabsOverflowList: boolean) =>
            page.evaluate(
                (options) =>
                    (window as any).__dockview.updateOptions(options),
                { disableTabsOverflowList }
            );

        await disable(true);
        await expect(handle).toHaveCount(0);
        await page.setViewportSize({ width: 280, height: 500 });
        await expect(handle).toHaveCount(0);

        await disable(false);
        await expect(handle).toBeVisible();
    });

    /**
     * The overflow list and the context menu are one control, so each theme
     * gives them the same look. That look has to read as a menu: rows tall
     * enough to hit, and a fill, border and shadow that set it apart from the
     * panel under it. (The list's rows hold tab renderers, and a theme sizes
     * its tabs by the strip: the spaced themes give them no padding at all.)
     */
    test('the list and the context menu look the same in every theme', async ({
        page,
    }) => {
        await setup(page);
        const names: string[] = await page.evaluate(() =>
            Object.keys((window as any).dockview).filter((key) =>
                /^theme[A-Z]/.test(key)
            )
        );
        expect(names.length).toBeGreaterThan(20);

        const look = async () => {
            const menu = page.locator('.dv-context-menu');
            await expect(menu).toBeVisible();
            await page.mouse.move(1, 490); // off the rows, so none is hovered
            const result = await menu.evaluate((element) => {
                const pick = (target: Element, keys: string[]) => {
                    const style = getComputedStyle(target);
                    return Object.fromEntries(
                        keys.map((key) => [key, style.getPropertyValue(key)])
                    );
                };
                // not the row the list marks for the keyboard
                const row = element.querySelector(
                    '.dv-context-menu-item:not(.dv-active-tab, .dv-tabs-overflow-option--focused)'
                )!;
                return {
                    menu: pick(element, [
                        'background-color',
                        'border',
                        'border-radius',
                        'box-shadow',
                        'font-size',
                        'padding',
                    ]),
                    row: {
                        height: row.getBoundingClientRect().height,
                        ...pick(row, [
                            'background-color',
                            'border-width',
                            'border-radius',
                            'font-size',
                            'margin',
                            'padding',
                        ]),
                    },
                };
            });
            await page.keyboard.press('Escape');
            await expect(menu).toHaveCount(0);
            return result;
        };
        // the alpha of a computed colour, in either notation
        const alpha = (color: string): number => {
            const match = /(?:rgba\(.*,|\/)\s*([\d.]+)\)$/.exec(color);
            return match ? Number(match[1]) : 1;
        };

        for (const name of names) {
            await page.evaluate(
                (key) =>
                    (window as any).__dockview.updateOptions({
                        theme: (window as any).dockview[key],
                    }),
                name
            );
            await page.locator('.dv-tabs-overflow-dropdown-default').click();
            await expect(
                page.locator('.dv-tabs-overflow-container')
            ).toBeVisible();
            const list = await look();
            await page
                .locator('.dv-tabs-container .dv-active-tab')
                .click({ button: 'right' });
            const contextMenu = await look();

            expect({ name, ...list }).toEqual({ name, ...contextMenu });
            expect(list.row.height, name).toBeGreaterThanOrEqual(28);
            expect(alpha(list.menu['background-color']), name).toBe(1);
            const border = list.menu.border;
            expect(border, name).toMatch(/^1px solid /);
            expect(
                alpha(border.replace('1px solid ', '')),
                name
            ).toBeGreaterThan(0);
            expect(list.menu['box-shadow'], name).not.toBe('none');
        }
    });

    /**
     * The list's text and fill come from different variables of a theme, and an
     * app can change either. Its rows stay readable in every theme, and when an
     * app gives its menus colours of its own, the system forces them, or the
     * dock sits inside a theme that sets its own menu colours.
     */
    for (const [title, style, host = ''] of [
        ['', ''],
        [
            ' with an app\'s dark menus',
            '--dv-context-menu-background-color: #1f2937; --dv-context-menu-color: #f9fafb',
        ],
        [
            ' with an app\'s light menus',
            '--dv-context-menu-background-color: #ffffff; --dv-context-menu-color: #111827',
        ],
        [' in high contrast mode', ''],
        [' inside a Slate dock', '', 'dockview-theme-slate'],
        [' inside a Slate Dark dock', '', 'dockview-theme-slate-dark'],
    ]) {
        test(`the list is readable in every theme${title}`, async ({
            page,
        }) => {
            await setup(page);
            if (title.includes('high contrast')) {
                await page.emulateMedia({ forcedColors: 'active' });
            }
            await page.evaluate((className) => {
                document.body.className = className;
            }, host);
            await page.addStyleTag({
                content: `.app-menus.app-menus { ${style} }`,
            });
            // the active tab is the last one, so it is in the list once the
            // strip is back at its start
            await page.evaluate(() =>
                (window as any).__dockview.panels.at(-1).api.setActive()
            );
            const names: string[] = await page.evaluate(() =>
                Object.keys((window as any).dockview).filter((key) =>
                    /^theme[A-Z]/.test(key)
                )
            );
            const tooFaint: string[] = [];

            for (const name of names) {
                await page.evaluate((key) => {
                    const theme = (window as any).dockview[key];
                    (window as any).__dockview.updateOptions({
                        theme: {
                            ...theme,
                            className: `${theme.className} app-menus`,
                        },
                    });
                }, name);
                const list = page.locator('.dv-tabs-overflow-container');
                await expect(async () => {
                    await page.keyboard.press('Escape');
                    await page
                        .locator('.dv-tabs-container')
                        .evaluate((strip) => strip.scrollTo({ left: 0 }));
                    await page
                        .locator('.dv-tabs-overflow-dropdown-default')
                        .click();
                    await expect(list.locator('.dv-active-tab')).toHaveCount(
                        1,
                        { timeout: 200 }
                    );
                }).toPass();
                await page.mouse.move(1, 490); // off the rows
                const contrasts = await list.evaluate((element) => {
                    const canvas = document.createElement('canvas');
                    canvas.width = canvas.height = 1;
                    const paint = canvas.getContext('2d')!;
                    const luminance = (colors: string[]) => {
                        for (const color of colors) {
                            paint.fillStyle = color;
                            paint.fillRect(0, 0, 1, 1);
                        }
                        const [r, g, b] = [
                            ...paint.getImageData(0, 0, 1, 1).data,
                        ].map((value) => {
                            const channel = value / 255;
                            return channel <= 0.03928
                                ? channel / 12.92
                                : ((channel + 0.055) / 1.055) ** 2.4;
                        });
                        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    };
                    const fills = (target: Element) => {
                        const { backgroundColor, backgroundImage } =
                            getComputedStyle(target);
                        // a flat gradient paints its one colour over the fill
                        const flat = /^linear-gradient\((.+\)) 0/.exec(
                            backgroundImage
                        );
                        return flat
                            ? [backgroundColor, flat[1]]
                            : [backgroundColor];
                    };
                    const contrast = (selector: string) => {
                        const row = element.querySelector(selector)!;
                        const behind = [...fills(element), ...fills(row)];
                        const a = luminance(behind);
                        const b = luminance([
                            ...behind,
                            getComputedStyle(row).color,
                        ]);
                        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
                    };
                    return {
                        row: contrast(
                            '.dv-inactive-tab:not(.dv-tabs-overflow-option--focused)'
                        ),
                        active: contrast('.dv-active-tab'),
                    };
                });
                await page.keyboard.press('Escape');
                await expect(list).toHaveCount(0);
                for (const [row, contrast] of Object.entries(contrasts)) {
                    if (!(contrast >= 4.5)) {
                        tooFaint.push(`${name} ${row} ${contrast.toFixed(2)}`);
                    }
                }
            }
            expect(tooFaint).toEqual([]);
        });
    }

    test.describe('with a touch screen', () => {
        test.use({ hasTouch: true, isMobile: true });

        test('the rows are taller', async ({ page }) => {
            await setup(page);
            await page.locator('.dv-tabs-overflow-dropdown-default').click();
            const heights = await page
                .locator('.dv-tabs-overflow-container .dv-tab')
                .evaluateAll((rows) =>
                    rows.map((row) => row.getBoundingClientRect().height)
                );
            expect(heights.length).toBeGreaterThan(0);
            expect(Math.min(...heights)).toBeGreaterThanOrEqual(36);
        });
    });

    /**
     * The count matches the tabs that are cut off, after anything that moves
     * tabs along the strip and not only a resize of the strip itself. Each
     * change runs at several sizes, as a stale count can be right by luck.
     */
    const createTabGroup = (api: any) => {
        const { model } = api.groups[0];
        const tabGroup = model.createTabGroup({ label: 'A group' });
        model.addPanelToTabGroup(tabGroup.id, 'p2');
        model.addPanelToTabGroup(tabGroup.id, 'p3');
        return tabGroup;
    };
    const CHANGES: {
        name: string;
        arrange?: string;
        change: string;
    }[] = [
        {
            name: 'a tab gets a longer title',
            change: `api.getPanel('p4').api.setTitle('A title much longer than it was')`,
        },
        {
            name: 'a tab gets a shorter title',
            change: `api.getPanel('p4').api.setTitle('4')`,
        },
        {
            name: 'a tab in a vertical header gets a longer title',
            arrange: `api.groups[0].api.setHeaderPosition('left')`,
            change: `api.getPanel('p4').api.setTitle('A title much longer than it was')`,
        },
        {
            name: 'a tab component changes size by itself',
            change: `document.querySelectorAll('.dv-default-tab-content')[3]
                .style.paddingRight = '80px'`,
        },
        { name: 'a tab closes', change: `api.getPanel('p4').api.close()` },
        { name: 'a tab group is created', change: `createTabGroup(api)` },
        {
            name: 'a tab group is renamed',
            arrange: `createTabGroup(api)`,
            change: `api.groups[0].model.getTabGroups()[0]
                .setLabel('A long name for a tab group')`,
        },
        {
            name: 'a tab group is expanded',
            arrange: `createTabGroup(api).collapse()`,
            change: `api.groups[0].model.getTabGroups()[0].expand()`,
        },
        {
            name: 'pinned tabs become compact',
            arrange: `api.updateOptions({ pinnedTabs: { enabled: true } });
                api.getPanel('p1').api.setPinned(true);
                api.getPanel('p2').api.setPinned(true)`,
            change: `api.updateOptions({
                pinnedTabs: { enabled: true, compact: true } })`,
        },
        {
            name: 'pinned tabs stop being compact',
            arrange: `api.updateOptions({
                    pinnedTabs: { enabled: true, compact: true } });
                api.getPanel('p1').api.setPinned(true);
                api.getPanel('p2').api.setPinned(true)`,
            change: `api.updateOptions({ pinnedTabs: { enabled: true } })`,
        },
        {
            name: 'the theme changes',
            change: `api.updateOptions({ theme: dockview.themeGraphite })`,
        },
    ];

    for (const { name, arrange, change } of CHANGES) {
        test(`the count is right after ${name}`, async ({ page }) => {
            const run = async (step: string) => {
                await page.evaluate(
                    ([helper, body]) =>
                        new Function(
                            'api',
                            `const createTabGroup = ${helper}; ${body}`
                        )((window as any).__dockview.api),
                    [createTabGroup.toString(), step]
                );
                // past the tab transitions
                await page.waitForTimeout(350);
            };
            const counts = () =>
                page.evaluate(() => {
                    const list = document.querySelector('.dv-tabs-container')!;
                    const box = list.getBoundingClientRect();
                    const cutOff = [...list.querySelectorAll('.dv-tab')].filter(
                        (tab) => {
                            const rect = tab.getBoundingClientRect();
                            return (
                                !tab.classList.contains('dv-tab--pinned') &&
                                (rect.left < box.left ||
                                    rect.right > box.right ||
                                    rect.top < box.top ||
                                    rect.bottom > box.bottom)
                            );
                        }
                    );
                    const badge = document.querySelector(
                        '.dv-tabs-overflow-dropdown-default'
                    );
                    return {
                        shown: Number(badge?.textContent ?? 0),
                        cutOff: cutOff.length,
                    };
                });

            const changed: boolean[] = [];
            for (const [width, height] of [
                [640, 480],
                [720, 540],
                [800, 600],
            ]) {
                await page.setViewportSize({ width, height });
                await page.goto('/e2e/fixtures/index.html');
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await run(
                    `for (let i = 1; i <= 9; i++) api.addPanel({
                        id: 'p' + i, component: 'default', title: 'Panel title ' + i });
                    api.getPanel('p1').api.setActive()`
                );
                if (arrange) {
                    await run(arrange);
                }
                const before = await counts();
                await run(change);
                const after = await counts();
                expect(after.shown, `at ${width}px`).toBe(after.cutOff);
                changed.push(after.cutOff !== before.cutOff);
            }
            // the change did move tabs in or out of the strip
            expect(changed).toContain(true);
        });
    }

    /**
     * Regression: selecting a hidden tab must not scroll the *page*. The
     * activation used to call a bare `scrollIntoView()` (which defaults to
     * `block: 'start'`) on the now-active tab; when the dockview sits low in a
     * scrollable page that scrolled the document to pull the tab to the top,
     * dragging the whole dockview upward and largely out of the viewport. The
     * fix pins it to `block: 'nearest'` so only the tab strip reveals the tab
     * horizontally. jsdom has no layout/scrolling, so this needs a real browser.
     */
    test('selecting a hidden tab does not scroll the page', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 300, height: 500 });
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);

        // Put the dockview low in a scrollable page: a spacer above pushes the
        // tab strip ~200px down (still within the viewport), and the page is
        // taller than the viewport so the document itself can scroll.
        await page.evaluate(() => {
            const style = document.createElement('style');
            style.textContent =
                'html, body { height: auto; } #app { height: 250px; }';
            document.head.appendChild(style);
            const app = document.getElementById('app')!;
            const spacerTop = document.createElement('div');
            spacerTop.style.height = '200px';
            const spacerBottom = document.createElement('div');
            spacerBottom.style.height = '600px';
            app.parentNode!.insertBefore(spacerTop, app);
            app.after(spacerBottom);
            window.scrollTo(0, 0);
        });

        await page.evaluate(() => {
            for (let i = 0; i < 12; i++)
                (window as any).__dv.addPanel('panel-long-title-' + i);
        });

        // Preconditions: the page really is scrollable and starts at the top.
        expect(
            await page.evaluate(
                () => document.documentElement.scrollHeight > window.innerHeight
            )
        ).toBe(true);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);

        const handle = page.locator('.dv-tabs-overflow-dropdown-default');
        await expect(handle).toBeVisible();
        await handle.click();

        const overflow = page.locator('.dv-tabs-overflow-container');
        await expect(overflow).toBeVisible();
        const hiddenTab = overflow.locator('.dv-tab').first();
        const title = (await hiddenTab.textContent())!.trim();
        await hiddenTab.click();

        // Behaviour preserved: the picked tab activates and the dropdown closes.
        await expect(page.locator('.dv-active-tab')).toHaveText(title);
        await expect(overflow).toHaveCount(0);

        // The guard: the page did NOT scroll. Under the old bug the document
        // scrolled by ~200px (the tab strip's offset), yanking the dockview up.
        expect(await page.evaluate(() => window.scrollY)).toBeLessThan(50);
    });
});
