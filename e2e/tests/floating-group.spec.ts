import { test, expect, Page } from '@playwright/test';

/**
 * Floating group lifecycle — real-browser behaviour: a floating group renders
 * as a positioned overlay (`.dv-resize-container`) stacked above the docked
 * grid, and its geometry + content survive a serialization round-trip. The
 * overlay positioning depends on a real measured layout, which jsdom can't
 * produce.
 */
test.describe('floating groups', () => {
    const setup = async (page: Page) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => (window as any).__dv.setupFloating());
    };

    test('a floating group renders as a positioned overlay with its content', async ({
        page,
    }) => {
        await setup(page);

        expect(
            await page.evaluate(() => (window as any).__dv.floatingCount())
        ).toBe(1);
        const overlay = page.locator('.dv-resize-container');
        await expect(overlay).toHaveCount(1);

        await expect(overlay.locator('.dv-test-panel')).toContainText(
            'floater'
        );
        await expect(
            page.locator('.dv-test-panel', { hasText: 'main' })
        ).toBeVisible();

        // The overlay is offset from the container origin (a genuine float at
        // ~150,100), not pinned to the top-left like a docked group.
        const box = (await overlay.boundingBox())!;
        expect(box.x).toBeGreaterThan(20);
        expect(box.y).toBeGreaterThan(20);
    });

    test('a floated always-rendered panel paints its content above the floating window', async ({
        page,
    }) => {
        // Regression for the "blank floating window" bug: floating an
        // `always`-rendered panel (its content lives in the overlay render
        // container) mounted the overlay but dropped it *behind* the floating
        // window's opaque background, so the content was invisible until the
        // window was dragged (which re-applied the stacking via the overlay level
        // observer). Existing float tests use the default `onlyWhenVisible`
        // renderer, which mounts content inline and so never exercised this.
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => (window as any).__dv.setupFloatingAlways());

        // Content renders in the overlay container, not inline in the group.
        const overlay = page.locator('.dv-render-overlay', {
            hasText: 'floater',
        });
        await expect(overlay).toHaveCount(1);

        // Hit-test the centre of the float: the topmost painted element there
        // must be the overlay content, not the floating window's own (empty)
        // content container occluding it. Playwright's `toBeVisible()` ignores
        // z-index occlusion, so an `elementFromPoint` probe is required to catch
        // this — it fails when `resize()` clobbers the overlay's floating
        // z-index back to the grid default.
        const probe = await page.evaluate(() => {
            const ov = Array.from(
                document.querySelectorAll('.dv-render-overlay')
            ).find((el) => /floater/.test(el.textContent || ''));
            if (!ov) {
                return { hit: false, overlayZ: null as string | null };
            }
            const r = ov.getBoundingClientRect();
            const top = document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2
            );
            return {
                hit: !!top && ov.contains(top),
                overlayZ: getComputedStyle(ov).zIndex,
            };
        });
        expect(probe.hit).toBe(true);

        // The overlay's resolved stacking must sit above the floating window
        // itself (the `.dv-resize-container`, z 999) — the `+1` that lifts a
        // float's content over its own window.
        const windowZ = await page.evaluate(
            () =>
                getComputedStyle(
                    document.querySelector('.dv-resize-container')!
                ).zIndex
        );
        expect(Number(probe.overlayZ)).toBeGreaterThan(Number(windowZ));
    });

    test('a panel split into a floating group paints its always-rendered content above the window', async ({
        page,
    }) => {
        // Regression for the split-into-float bug: dropping a panel into the
        // edge of a floating group creates a *non-anchor* member group inside
        // the window's nested gridview. The render-overlay z-index lookup only
        // matched the window's anchor group, so a split `always`-rendered
        // panel's content never got the `+1` lift over the window and rendered
        // behind it (blank). Resolving the window by membership fixes it.
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() =>
            (window as any).__dv.setupFloatingSplitAlways()
        );

        // The floating window now hosts two groups; both panels' content lives
        // in the overlay render container.
        await expect(page.locator('.dv-resize-container')).toHaveCount(1);
        const splitOverlay = page.locator('.dv-render-overlay', {
            hasText: 'splitter',
        });
        await expect(splitOverlay).toHaveCount(1);

        // Hit-test the centre of the split panel's overlay: the topmost painted
        // element there must be the overlay content itself, not the floating
        // window occluding it. `toBeVisible()` ignores z-index occlusion, so an
        // `elementFromPoint` probe is required.
        const probe = await page.evaluate(() => {
            const ov = Array.from(
                document.querySelectorAll('.dv-render-overlay')
            ).find((el) => /splitter/.test(el.textContent || ''));
            if (!ov) {
                return { hit: false, overlayZ: null as string | null };
            }
            const r = ov.getBoundingClientRect();
            const top = document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2
            );
            return {
                hit: !!top && ov.contains(top),
                overlayZ: getComputedStyle(ov).zIndex,
            };
        });
        expect(probe.hit).toBe(true);

        // The split panel's overlay must stack above the floating window
        // (`.dv-resize-container`) just like the anchor group's content does.
        const windowZ = await page.evaluate(
            () =>
                getComputedStyle(
                    document.querySelector('.dv-resize-container')!
                ).zIndex
        );
        expect(Number(probe.overlayZ)).toBeGreaterThan(Number(windowZ));
    });

    test('a floating group survives a serialization round-trip', async ({
        page,
    }) => {
        await setup(page);
        const before = (await page
            .locator('.dv-resize-container')
            .boundingBox())!;

        // Snapshot carries the floating group…
        const json = await page.evaluate(() =>
            JSON.stringify((window as any).__dv.snapshot())
        );
        expect(json).toContain('floatingGroups');

        // …and a fresh component restoring it rebuilds the float with its
        // content and geometry (unlike a popout, a float restores its content).
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(
            (state) => (window as any).__dv.restore(JSON.parse(state)),
            json
        );

        expect(
            await page.evaluate(() => (window as any).__dv.floatingCount())
        ).toBe(1);
        const overlay = page.locator('.dv-resize-container');
        await expect(overlay).toHaveCount(1);
        await expect(overlay.locator('.dv-test-panel')).toContainText(
            'floater'
        );

        // Geometry is preserved across the round-trip.
        const after = (await overlay.boundingBox())!;
        expect(after.x).toBeCloseTo(before.x);
        expect(after.y).toBeCloseTo(before.y);
        expect(after.width).toBeCloseTo(before.width);
        expect(after.height).toBeCloseTo(before.height);
    });

    test('setSize on the first group of a shared window resizes that group, not the window', async ({
        page,
    }) => {
        await setup(page);
        const sizes = await page.evaluate(async () => {
            const api = (window as any).__dockview;
            const first = api.panels.find(
                (p: any) => p.api.location.type === 'floating'
            );
            const frame = () => new Promise((r) => requestAnimationFrame(r));
            const settle = async () => {
                await frame();
                await frame();
            };
            first.group.api.setSize({ width: 400 });
            await settle();
            const second = api.addPanel({
                id: 'beside',
                component: 'default',
                position: { referencePanel: first.id, direction: 'right' },
            });
            const measure = () => {
                const round = (el: Element) => {
                    const { width, height } = el.getBoundingClientRect();
                    return [Math.round(width), Math.round(height)];
                };
                return {
                    first: round(first.group.element),
                    second: round(second.group.element),
                    window: round(
                        first.group.element.closest('.dv-resize-container')
                    ),
                };
            };
            await settle();
            const before = measure();
            first.group.api.setSize({ width: before.first[0] + 40 });
            await settle();
            const wider = measure();
            first.group.api.setSize({ height: before.first[1] - 40 });
            await settle();
            return { before, wider, shorter: measure() };
        });
        const { before, wider, shorter } = sizes;

        expect(wider.window).toEqual(before.window);
        expect(wider.first[0]).toBe(before.first[0] + 40);
        expect(wider.second[0]).toBe(before.second[0] - 40);
        // both groups fill the window's height, so the window takes it
        expect(shorter.first[1]).toBe(before.first[1] - 40);
        expect(shorter.window[1]).toBe(before.window[1] - 40);
        expect(shorter.first[0]).toBe(wider.first[0]);
    });

    // slate insets the group within the window
    for (const theme of ['abyss', 'slate']) {
        test(`a floating window can't be resized past the limits of its group (${theme})`, async ({
            page,
        }) => {
            await page.goto(`/e2e/fixtures/index.html?theme=${theme}`);
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.evaluate(() => {
                (window as any).__dockview.addPanel({
                    id: 'limited',
                    component: 'default',
                    minimumWidth: 300,
                    maximumWidth: 400,
                    minimumHeight: 250,
                    maximumHeight: 350,
                    floating: {
                        position: { left: 200, top: 200 },
                        width: 350,
                        height: 300,
                    },
                });
            });
            // the room the window has for its group
            const room = () =>
                page.evaluate(() => {
                    const grid = document.querySelector(
                        '.dv-resize-container > .dv-grid-view'
                    )!;
                    const style = getComputedStyle(grid);
                    const px = (value: string) => Number.parseFloat(value);
                    return [
                        grid.clientWidth -
                            px(style.paddingLeft) -
                            px(style.paddingRight),
                        grid.clientHeight -
                            px(style.paddingTop) -
                            px(style.paddingBottom),
                    ];
                });
            const drag = async (corner: string, by: number) => {
                const handle = page.locator(`.dv-resize-handle-${corner}`);
                const box = (await handle.boundingBox())!;
                const x = box.x + box.width / 2;
                const y = box.y + box.height / 2;
                await page.mouse.move(x, y);
                await page.mouse.down();
                await page.mouse.move(x + 1, y + 1);
                await page.mouse.move(x + by, y + by, { steps: 5 });
                await page.mouse.up();
            };

            await drag('bottomright', 150);
            await expect.poll(room).toEqual([400, 350]);
            await drag('bottomright', -250);
            await expect.poll(room).toEqual([300, 250]);
            await drag('topleft', -150);
            await expect.poll(room).toEqual([400, 350]);
            await drag('topleft', 250);
            await expect.poll(room).toEqual([300, 250]);
        });
    }

    test('the groups fill the space a spaced theme leaves them, and are saved and restored at that size', async ({
        page,
    }) => {
        await page.goto('/e2e/fixtures/index.html?theme=abyssSpaced');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() =>
            (window as any).__dv.setupFloatingSplitAlways()
        );

        /** Makes a change and reads the sizes before the next frame. */
        const sizesAfter = (change: string, value?: unknown) =>
            page.evaluate(
                ([name, argument]) => {
                    const dv = (window as any).__dv;
                    dv[name as string](argument);
                    const grid = document.querySelector(
                        '.dv-resize-container > .dv-grid-view'
                    )!;
                    const edge = grid.getBoundingClientRect();
                    const groups = [
                        ...grid.querySelectorAll('.dv-groupview'),
                    ].map((group) => group.getBoundingClientRect());
                    const { grid: saved, position } =
                        dv.snapshot().floatingGroups[0];
                    return {
                        right: Math.round(
                            edge.right - Math.max(...groups.map((g) => g.right))
                        ),
                        bottom: Math.round(
                            edge.bottom -
                                Math.max(...groups.map((g) => g.bottom))
                        ),
                        window: position.width,
                        saved: saved.width,
                    };
                },
                [change, value]
            );

        const inset = { right: 10, bottom: 10 };
        expect(await sizesAfter('snapshot')).toEqual({
            ...inset,
            window: 360,
            saved: 340,
        });
        // a move alone, which no resize follows
        expect(
            await sizesAfter('positionFloating', { left: 40, top: 40 })
        ).toEqual({ ...inset, window: 360, saved: 340 });
        expect(
            await sizesAfter('positionFloating', { width: 420, height: 260 })
        ).toEqual({ ...inset, window: 420, saved: 400 });

        const before = await page.evaluate(() =>
            (window as any).__dv.snapshot()
        );
        await sizesAfter('restore', before);
        const after = await page.evaluate(() =>
            (window as any).__dv.snapshot()
        );
        expect(after.floatingGroups).toEqual(before.floatingGroups);
        expect(after.grid).toEqual(before.grid);
    });

    for (const boxSizing of ['content-box', 'border-box']) {
        test(`panels are given the size their content has inside a group's border (${boxSizing})`, async ({
            page,
        }) => {
            await page.goto('/e2e/fixtures/index.html?theme=abyssSpaced');
            await page.waitForFunction(() => (window as any).__ready === true);
            await page.addStyleTag({
                content: `* { box-sizing: ${boxSizing}; }`,
            });
            await page.evaluate(() => (window as any).__dv.setupFloating());

            await expect
                .poll(() =>
                    page.evaluate(() =>
                        ['main', 'floater'].map((id) => {
                            const { panel, group } = (
                                window as any
                            ).__dv.panelSize(id);
                            const content = group
                                .querySelector('.dv-content-container')
                                .getBoundingClientRect();
                            return [
                                panel.width - content.width,
                                panel.height - content.height,
                            ];
                        })
                    )
                )
                .toEqual([
                    [0, 0],
                    [0, 0],
                ]);
        });
    }
});
