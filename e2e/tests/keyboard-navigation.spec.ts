import { test, expect, Page } from '@playwright/test';

/**
 * Keyboard navigation (KeyboardNavigationModule, `keyboardNavigation: true`) —
 * real-browser behaviour the jsdom unit tests cannot fully model: a document
 * `keydown` for F6 / Shift+F6 dispatched from the real focused element cycles
 * the active group and moves DOM focus into the newly-active group's content.
 * jsdom has no real focus routing across laid-out group elements.
 */
test.describe('keyboard navigation (F6)', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        const ids = await page.evaluate(() =>
            (window as any).__dv.setupTwoGroups()
        );
        await expect(
            page.locator('.dv-tabs-and-actions-container')
        ).toHaveCount(2);
        return ids as { first: string; second: string };
    };

    const activeGroupId = (page: Page) =>
        page.evaluate(() => (window as any).__dv.activeGroupId());

    test('F6 moves the active group to the next group and back', async ({
        page,
    }) => {
        const ids = await setup(page);

        await page.locator('.dv-tab', { hasText: 'one' }).click();
        await expect.poll(() => activeGroupId(page)).toBe(ids.first);

        await page.keyboard.press('F6');
        await expect.poll(() => activeGroupId(page)).toBe(ids.second);

        await page.keyboard.press('Shift+F6');
        await expect.poll(() => activeGroupId(page)).toBe(ids.first);
    });

    test('a popup of the header stays above the content', async ({ page }) => {
        await setup(page);
        const isOnTop = await page.evaluate(() => {
            const popup = document.createElement('div');
            popup.style.cssText =
                'position:absolute;width:100px;height:100px;top:0;right:0';
            document
                .querySelector('.dv-tabs-and-actions-container')!
                .append(popup);
            const { left, bottom } = popup.getBoundingClientRect();
            return document.elementFromPoint(left + 5, bottom - 5) === popup;
        });
        expect(isOnTop).toBe(true);
    });

    test('F6 moves DOM focus into the newly-active group', async ({ page }) => {
        const ids = await setup(page);

        await page.locator('.dv-tab', { hasText: 'one' }).click();
        await expect.poll(() => activeGroupId(page)).toBe(ids.first);

        await page.keyboard.press('F6');
        await expect.poll(() => activeGroupId(page)).toBe(ids.second);

        // DOM focus now lives inside the active (second) group's element — the
        // service focused its content after activating it. There is exactly one
        // `.dv-active-group`, and it is the one that holds focus.
        const focusInActiveGroup = await page.evaluate(() => {
            const active = document.activeElement;
            const activeGroup = document.querySelector('.dv-active-group');
            return !!(activeGroup && active && activeGroup.contains(active));
        });
        expect(focusInActiveGroup).toBe(true);
    });

    for (const query of ['?free=1', '']) {
        for (const renderer of ['onlyWhenVisible', 'always']) {
            test(`focus stays in the dock when it loses the focused element (a11y.html${query}, ${renderer})`, async ({
                page,
            }) => {
                await page.goto(`/e2e/fixtures/a11y.html${query}`);
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await page.evaluate((value) => {
                    for (const panel of (window as any).__a11y.api.panels) {
                        panel.api.setRenderer(value);
                    }
                }, renderer);
                const act = (id: string, action: 'close' | 'maximize') =>
                    page.evaluate(
                        ([id, action]) =>
                            (window as any).__a11y.api
                                .getPanel(id)
                                .api[action](),
                        [id, action]
                    );
                const activeContent = page.locator(
                    '.dv-active-group .dv-content-container'
                );
                const button = (name: string) =>
                    page.getByRole('button', { name, exact: true });

                await button('Action in search').focus();
                await act('search', 'close');
                await expect(activeContent).toBeFocused();

                // hides the group with focus
                await button('Action in editor-1').focus();
                await act('problems', 'maximize');
                await expect(activeContent).toBeFocused();
                await expect(page.locator('.dv-active-group')).toContainText(
                    'Problems'
                );
            });
        }

        for (const renderer of ['onlyWhenVisible', 'always']) {
            test(`adding, moving and floating keep focus where it was (a11y.html${query}, ${renderer})`, async ({
                page,
            }) => {
                await page.goto(`/e2e/fixtures/a11y.html${query}`);
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await page.evaluate((value) => {
                    for (const panel of (window as any).__a11y.api.panels) {
                        panel.api.setRenderer(value);
                    }
                }, renderer);
                const act = (
                    action: 'add' | 'move' | 'moveGroup' | 'float'
                ) =>
                    page.evaluate((action) => {
                        const { api } = (window as any).__a11y;
                        const panel = api.getPanel('search');
                        const { group } = api.getPanel('problems');
                        if (action === 'add') {
                            api.addGroup({ referencePanel: panel });
                        } else if (action === 'move') {
                            panel.api.moveTo({ group });
                        } else if (action === 'moveGroup') {
                            panel.group.api.moveTo({ position: 'left' });
                        } else {
                            api.addFloatingGroup(panel);
                        }
                    }, action);
                const targets = [
                    page.getByRole('button', { name: 'Action in search' }),
                    page.getByRole('tab', { name: 'Search', exact: true }),
                ];
                for (const target of targets) {
                    await target.focus();
                    for (const action of [
                        'add',
                        'move',
                        'moveGroup',
                        'float',
                    ] as const) {
                        await act(action);
                        // a hidden element loses focus at the next frame
                        await page.evaluate(
                            () =>
                                new Promise((done) =>
                                    requestAnimationFrame(() =>
                                        requestAnimationFrame(done)
                                    )
                                )
                        );
                        await expect(target, action).toBeFocused();
                    }
                }
            });
        }

        for (const state of ['expanded', 'collapsed']) {
            test(`closing the last panel of an ${state} edge group keeps focus in the dock (a11y.html${query})`, async ({
                page,
            }) => {
                await page.goto(`/e2e/fixtures/a11y.html${query}`);
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await page.evaluate((state) => {
                    const { api } = (window as any).__a11y;
                    const edge = api.addEdgeGroup('left', { id: 'edge' });
                    api.getPanel('search').api.moveTo({
                        group: api.groups.find((g: any) => g.id === 'edge'),
                    });
                    if (state === 'collapsed') {
                        edge.collapse();
                    } else {
                        edge.expand();
                    }
                }, state);
                const tab = page.getByRole('tab', {
                    name: 'Search',
                    exact: true,
                });
                await tab.focus();
                await page.keyboard.press('Delete');
                await expect(tab).toHaveCount(0);
                await expect
                    .poll(() =>
                        page.evaluate(
                            () =>
                                document.activeElement!.closest(
                                    '.dv-active-group .dv-tab, .dv-active-group .dv-content-container'
                                ) !== null
                        )
                    )
                    .toBe(true);
            });
        }

        for (const renderer of ['onlyWhenVisible', 'always']) {
            test(`switching tabs, hiding and collapsing keep focus in the dock (a11y.html${query}, ${renderer})`, async ({
                page,
            }) => {
                await page.goto(`/e2e/fixtures/a11y.html${query}`);
                await page.waitForFunction(
                    () => (window as any).__ready === true
                );
                await page.evaluate((value) => {
                    for (const panel of (window as any).__a11y.api.panels) {
                        panel.api.setRenderer(value);
                    }
                }, renderer);
                const run = (action: string) =>
                    page.evaluate((action) => {
                        const { api } = (window as any).__a11y;
                        const search = api.getPanel('search');
                        const other =
                            search.api.renderer === 'always'
                                ? 'onlyWhenVisible'
                                : 'always';
                        const actions: Record<string, () => void> = {
                            renderer: () => search.api.setRenderer(other),
                            switch: () =>
                                api.getPanel('explorer').api.setActive(),
                            back: () => search.api.setActive(),
                            hide: () => search.group.api.setVisible(false),
                            show: () => search.group.api.setVisible(true),
                            toEdge: () => {
                                api.addEdgeGroup('left', {
                                    id: 'edge',
                                    initialSize: 200,
                                });
                                const group = api.groups.find(
                                    (g: any) => g.id === 'edge'
                                );
                                search.api.moveTo({ group });
                                group.api.expand();
                            },
                            collapse: () => search.group.api.collapse(),
                            expand: () => search.group.api.expand(),
                            hideEdge: () =>
                                api.setEdgeGroupVisible('left', false),
                        };
                        actions[action]();
                    }, action);
                const settle = () =>
                    page.evaluate(
                        () =>
                            new Promise((done) =>
                                requestAnimationFrame(() =>
                                    requestAnimationFrame(done)
                                )
                            )
                    );
                const button = page.getByRole('button', {
                    name: 'Action in search',
                });
                const activeContent = page.locator(
                    '.dv-active-group .dv-content-container'
                );

                // an overlay is hidden until it is placed, so the content of a
                // panel changed to `always` can't take focus back
                const toAlways = activeContent;
                const toOnlyWhenVisible = button;
                for (const target of renderer === 'always'
                    ? [toOnlyWhenVisible, toAlways]
                    : [toAlways, toOnlyWhenVisible]) {
                    await button.focus();
                    await run('renderer');
                    await settle();
                    await expect(target).toBeFocused();
                }

                await run('switch');
                await settle();
                await expect(activeContent).toBeFocused();
                await run('back');

                await button.focus();
                await run('hide');
                await settle();
                await expect(activeContent).toBeFocused();
                await expect(activeContent).toBeVisible();
                await run('show');

                await run('toEdge');
                await button.focus();
                await run('collapse');
                await settle();
                await expect(
                    page.getByRole('tab', { name: 'Search', exact: true })
                ).toBeFocused();
                await run('expand');
                await button.focus();
                await run('hideEdge');
                await settle();
                await expect(activeContent).toBeFocused();
                await expect(activeContent).toBeVisible();
            });
        }

        for (const renderer of ['onlyWhenVisible', 'always']) {
            for (const members of ['one tab', 'every tab']) {
                test(`collapsing a tab group with ${members} keeps focus in the dock (a11y.html${query}, ${renderer})`, async ({
                    page,
                }) => {
                    await page.goto(`/e2e/fixtures/a11y.html${query}`);
                    await page.waitForFunction(
                        () => (window as any).__ready === true
                    );
                    await page.evaluate((renderer) => {
                        const { api } = (window as any).__a11y;
                        const add = (id: string, position: object) =>
                            api.addPanel({
                                id,
                                component: 'default',
                                renderer,
                                position,
                            });
                        add('second', { direction: 'right' });
                        add('first', { referencePanel: 'second' });
                    }, renderer);
                    await page
                        .getByRole('button', { name: 'Action in first' })
                        .focus();
                    await page.evaluate((members) => {
                        const { api } = (window as any).__a11y;
                        const { group } = api.getPanel('first');
                        const groupId = group.id;
                        const tabGroup = api.createTabGroup({ groupId });
                        const ids =
                            members === 'one tab'
                                ? ['first']
                                : ['first', 'second'];
                        for (const panelId of ids) {
                            api.addPanelToTabGroup({
                                groupId,
                                tabGroupId: tabGroup.id,
                                panelId,
                            });
                        }
                        tabGroup.collapse();
                    }, members);
                    await page.waitForTimeout(100);
                    const focused = await page.evaluate(() => {
                        const active = document.activeElement!;
                        return {
                            isInDock: active.closest('.dv-dockview') !== null,
                            isShown: active.checkVisibility({
                                visibilityProperty: true,
                            }),
                        };
                    });
                    expect(focused).toEqual({ isInDock: true, isShown: true });
                });
            }
        }

        test(`closing a panel in a popout window keeps focus there (a11y.html${query})`, async ({
            page,
            context,
        }) => {
            await page.goto(`/e2e/fixtures/a11y.html${query}`);
            await page.waitForFunction(() => (window as any).__ready === true);
            const [popout] = await Promise.all([
                context.waitForEvent('page'),
                page.evaluate(() => {
                    const { api } = (window as any).__a11y;
                    api.addPopoutGroup(api.getPanel('problems').group);
                }),
            ]);
            await popout.waitForLoadState();
            await popout.bringToFront();
            await popout
                .getByRole('button', { name: 'Action in problems' })
                .focus();
            await page.evaluate(() =>
                (window as any).__a11y.api.getPanel('problems').api.close()
            );
            await expect(popout.locator('.dv-content-container')).toBeFocused();
        });
    }

    for (const renderer of ['onlyWhenVisible', 'always']) {
        test(`F6 draws a focus ring around ${renderer} content; a click does not`, async ({
            page,
        }) => {
            await page.goto('/e2e/fixtures/a11y.html');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate((value) => {
                for (const panel of (window as any).__a11y.api.panels) {
                    panel.api.setRenderer(value);
                }
            }, renderer);
            const content = page.locator(
                '.dv-active-group .dv-content-container'
            );
            // What draws the ring over the active group's content, if anything,
            // and whether it fits that content.
            const ring = () =>
                content.evaluate((container) => {
                    const box = container.getBoundingClientRect();
                    const ringOf = (element: Element) =>
                        getComputedStyle(
                            element,
                            element === container ? '::before' : '::after'
                        );
                    const drawnBy = [
                        container,
                        ...document.querySelectorAll('.dv-render-overlay'),
                    ].filter(
                        (element) =>
                            ringOf(element).outlineStyle === 'solid' &&
                            getComputedStyle(element).visibility === 'visible'
                    );
                    return drawnBy.map((element) => {
                        const style = ringOf(element);
                        return {
                            isOverlay: element !== container,
                            fits:
                                Math.abs(parseFloat(style.width) - box.width) <
                                    1 &&
                                Math.abs(
                                    parseFloat(style.height) - box.height
                                ) < 1,
                        };
                    });
                });

            await page
                .getByRole('tab', { name: 'Search', exact: true })
                .focus();
            await page.keyboard.press('F6');
            await expect(content).toBeFocused();
            await expect.poll(ring).toEqual(
                renderer === 'always'
                    ? [
                          { isOverlay: false, fits: true },
                          { isOverlay: true, fits: true },
                      ]
                    : [{ isOverlay: false, fits: true }]
            );

            // another group's content, by an empty part of it
            const bounds = (await page
                .locator('.dv-groupview', {
                    has: page.getByRole('tab', { name: 'Explorer' }),
                })
                .locator('.dv-content-container')
                .boundingBox())!;
            await page.mouse.click(
                bounds.x + bounds.width / 2,
                bounds.y + bounds.height - 20
            );
            await expect(page.locator('.dv-active-group')).toContainText(
                'Explorer'
            );
            await expect.poll(ring).toEqual([]);
        });
    }

    test('a hidden group is not reachable until it is shown', async ({
        page,
    }) => {
        await page.goto('/e2e/fixtures/a11y.html?free=1');
        await page.waitForFunction(() => (window as any).__ready === true);
        const setVisible = (visible: boolean) =>
            page.evaluate(
                (visible) =>
                    (window as any).__a11y.api
                        .getPanel('search')
                        .group.api.setVisible(visible),
                visible
            );
        // by role, so only what assistive technology can reach
        const button = page.getByRole('button', { name: 'Action in search' });
        await expect(button).toHaveCount(1);

        await setVisible(false);
        await expect(button).toHaveCount(0);

        await setVisible(true);
        await button.focus();
        await expect(button).toBeFocused();
    });

    test('F6 skips the groups that are hidden', async ({ page }) => {
        await page.goto('/e2e/fixtures/a11y.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        const activeAfterF6 = async () => {
            await page.keyboard.press('F6');
            return page.evaluate(() => {
                const { activePanel } = (window as any).__a11y.api;
                // focus has to be in the group that became active
                return activePanel.group.element.contains(
                    document.activeElement
                )
                    ? activePanel.id
                    : null;
            });
        };
        const call = (id: string, method: string, ...args: unknown[]) =>
            page.evaluate(
                ([id, method, args]) =>
                    (window as any).__a11y.api
                        .getPanel(id)
                        .group.api[method as string](...(args as unknown[])),
                [id, method, args] as const
            );
        await page.getByRole('button', { name: 'Action in editor-1' }).focus();

        await call('search', 'setVisible', false);
        expect(await activeAfterF6()).toBe('problems');
        expect(await activeAfterF6()).toBe('editor-1');

        await call('search', 'setVisible', true);
        await call('editor-1', 'maximize');
        expect(await activeAfterF6()).toBe('editor-1');
    });

    test('Tab in a floating window skips a hidden group', async ({ page }) => {
        await page.goto('/e2e/fixtures/a11y.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            const { api } = (window as any).__a11y;
            const group = api.getPanel('search').group;
            api.addFloatingGroup(group);
            const problems = api.getPanel('problems');
            problems.api.moveTo({ group, position: 'right' });
            problems.group.api.setVisible(false);
        });
        const button = page.getByRole('button', { name: 'Action in search' });
        const tab = page.getByRole('tab', { name: 'Search' });
        const frame = page.getByRole('dialog').filter({ has: tab });
        await button.focus();
        for (const [key, stops] of [
            ['Tab', [frame, tab, button]],
            ['Shift+Tab', [tab, frame, button]],
        ] as const) {
            for (const stop of stops) {
                await page.keyboard.press(key);
                await expect(stop).toBeFocused();
            }
        }
    });
});
