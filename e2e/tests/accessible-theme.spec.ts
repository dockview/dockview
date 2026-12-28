import { expect, Page, test } from '@playwright/test';

/**
 * What axe can't judge in the accessible theme: target sizes, where the wider
 * hit areas reach, and the contrast of lines, markers and rings.
 */

const THEMES = ['accessible', 'accessibleDark'] as const;

const open = async (page: Page, theme: string) => {
    await page.goto(`/e2e/fixtures/a11y.html?theme=${theme}`);
    await page.waitForFunction(() => (window as any).__ready === true);
};

/** The class of what a click at a point would reach. */
const hit = (page: Page, x: number, y: number) =>
    page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.className ?? '',
        [x, y]
    );

const box = async (page: Page, selector: string) =>
    (await page.locator(selector).first().boundingBox())!;

for (const theme of THEMES) {
    test(`${theme}: the selected tab in a pinned row is marked`, async ({
        page,
    }) => {
        await page.goto(
            `/e2e/fixtures/a11y.html?theme=${theme}&pinned=separate-row`
        );
        await page.waitForFunction(() => (window as any).__ready === true);
        const row = page.locator('.dv-pinned-tab').first();
        await row.locator('.dv-pinned-tab-label').click();
        await expect(row).toHaveCSS('background-size', '100% 3px');
        await expect(row).toHaveCSS('background-image', /linear-gradient/);

        const size = (selector: string) =>
            row.locator(selector).evaluate((element) => {
                const { width, height } = element.getBoundingClientRect();
                return [width, height];
            });
        expect(await size('.dv-pinned-tab-unpin')).toEqual([24, 24]);
        expect(await size('.dv-svg')).toEqual([11, 11]);

        // the edge next to the content, as in the strip
        await expect(row).toHaveCSS('background-position', '50% 100%');
        await page.evaluate(() => {
            for (const group of (window as any).__a11y.api.groups) {
                group.api.setHeaderPosition('bottom');
            }
        });
        await expect(row).toHaveCSS('background-position', '50% 0%');

        // unpin glyph against the selected tab, with its opacity
        const contrast = await row.evaluate((tab) => {
            const rgb = (color: string) =>
                color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
            const luminance = (values: number[]) => {
                const [r, g, b] = values.map((value) => {
                    const c = value / 255;
                    return c <= 0.04045
                        ? c / 12.92
                        : ((c + 0.055) / 1.055) ** 2.4;
                });
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const { color, backgroundColor } = getComputedStyle(tab);
            const alpha = Number(
                getComputedStyle(tab.querySelector('.dv-pinned-tab-unpin')!)
                    .opacity
            );
            const back = rgb(backgroundColor);
            const front = rgb(color).map(
                (value, i) => value * alpha + back[i] * (1 - alpha)
            );
            const [light, dark] = [luminance(front), luminance(back)].sort(
                (x, y) => y - x
            );
            return (light + 0.05) / (dark + 0.05);
        });
        expect(contrast).toBeGreaterThanOrEqual(3);

        await page.emulateMedia({ forcedColors: 'active' });
        await expect(row).toHaveCSS('background-image', 'none');
    });

    test(`${theme}: controls are at least 24px each way`, async ({ page }) => {
        await open(page, theme);
        const sizes = await page
            .locator(
                '.dv-tab, .dv-default-tab-action, .dv-tab-group-chip, .dv-tabs-overflow-dropdown-default'
            )
            .evaluateAll((elements) =>
                elements
                    .map((element) => {
                        const { width, height } =
                            element.getBoundingClientRect();
                        return {
                            className: element.className,
                            width,
                            height,
                        };
                    })
                    .filter(({ width }) => width > 0)
            );
        expect(sizes.length).toBeGreaterThan(5);
        expect(
            sizes.filter(({ width, height }) => width < 24 || height < 24)
        ).toEqual([]);
    });

    test(`${theme}: lines, markers, rings and chips stand out`, async ({
        page,
    }) => {
        await open(page, theme);
        const ratios = await page.evaluate(() => {
            const root = document.querySelector('[class*="dockview-theme-"]')!;
            const probe = root.appendChild(document.createElement('i'));
            const luminance = (color: string) => {
                probe.style.color = color;
                const [r, g, b] = getComputedStyle(probe)
                    .color.match(/[\d.]+/g)!
                    .map((value) => {
                        const c = Number(value) / 255;
                        return c <= 0.04045
                            ? c / 12.92
                            : ((c + 0.055) / 1.055) ** 2.4;
                    });
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const ratio = (a: string, b: string) => {
                const [light, dark] = [luminance(a), luminance(b)].sort(
                    (x, y) => y - x
                );
                return (light + 0.05) / (dark + 0.05);
            };
            const token = (name: string) => `var(--dv-${name})`;
            const content = token('background-color');
            const strip = token('tabs-and-actions-container-background-color');
            const canvas = token('group-view-background-color');
            const colors = [
                'grey',
                'blue',
                'red',
                'yellow',
                'green',
                'pink',
                'purple',
                'cyan',
                'orange',
            ].map((name) => token(`tab-group-color-${name}`));

            const result = {
                lines: Math.min(
                    ratio(token('sash-color'), canvas),
                    ratio(token('active-sash-color'), canvas),
                    ratio(token('context-menu-border-color'), content)
                ),
                markers: Math.min(
                    ...['activegroup', 'inactivegroup'].flatMap((group) =>
                        [content, strip].map((surface) =>
                            ratio(token(`${group}-tab-marker-color`), surface)
                        )
                    )
                ),
                rings: Math.min(
                    ...[content, strip, canvas].map((surface) =>
                        ratio(token('focus-ring-color'), surface)
                    )
                ),
                groupLines: Math.min(
                    ...colors.map((color) => ratio(color, strip))
                ),
                searchHint: ratio(
                    token('inactivegroup-visiblepanel-tab-color'),
                    canvas
                ),
                chipLabels: Math.min(
                    ...colors.map((color) => ratio(color, 'white'))
                ),
            };
            probe.remove();
            return result;
        });

        for (const name of [
            'lines',
            'markers',
            'rings',
            'groupLines',
        ] as const) {
            expect(ratios[name], name).toBeGreaterThanOrEqual(3);
        }
        for (const name of ['chipLabels', 'searchHint'] as const) {
            expect(ratios[name], name).toBeGreaterThanOrEqual(4.5);
        }
    });

    test(`${theme}: the overflow search hint uses the color measured above`, async ({
        page,
    }) => {
        await page.goto(
            `/e2e/fixtures/a11y.html?theme=${theme}&overflow=advanced`
        );
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.getByRole('button', { name: 'more tabs' }).click();
        const colors = await page
            .locator('.dv-tabs-overflow-search')
            .evaluate((search) => {
                const probe = search.parentElement!.appendChild(
                    document.createElement('i')
                );
                probe.style.color =
                    'var(--dv-inactivegroup-visiblepanel-tab-color)';
                const hint = getComputedStyle(search, '::placeholder').color;
                const measured = getComputedStyle(probe).color;
                probe.remove();
                return { hint, measured };
            });
        expect(colors.hint).toBe(colors.measured);
    });
}

test('a sash takes the whole gap and nothing beyond it', async ({ page }) => {
    await open(page, 'accessible');
    const explorer = page.locator('.dv-groupview', { hasText: 'Explorer' });
    const editor = page.locator('.dv-groupview', {
        hasText: 'Editor document 1',
    });
    const left = (await explorer.boundingBox())!;
    const right = (await editor.boundingBox())!;
    // Clear of the sash between the editor and the terminal.
    const y = left.y + left.height / 4;
    expect(right.x - (left.x + left.width)).toBeCloseTo(24, 0);

    expect(await hit(page, left.x + left.width + 1, y)).toContain('dv-sash');
    expect(await hit(page, right.x - 1, y)).toContain('dv-sash');
    expect(await hit(page, left.x + left.width - 1, y)).not.toContain(
        'dv-sash'
    );
    expect(await hit(page, right.x + 1, y)).not.toContain('dv-sash');

    // Dragging by the edge of the hit area resizes as far as the pointer went.
    await page.mouse.move(right.x - 2, y);
    await page.mouse.down();
    await page.mouse.move(right.x + 48, y, { steps: 5 });
    await page.mouse.up();
    expect((await explorer.boundingBox())!.width).toBeCloseTo(
        left.width + 50,
        0
    );
});

test("a floating window's resize area lies outside it", async ({ page }) => {
    await open(page, 'accessible');
    const frame = await box(page, '.dv-resize-container');
    const y = frame.y + frame.height / 2;

    for (const x of [frame.x - 20, frame.x + 1]) {
        expect(await hit(page, x, y)).toContain('dv-resize-handle-left');
    }
    expect(await hit(page, frame.x + 4, y)).not.toContain('dv-resize-handle');
    for (const offset of [-20, 1]) {
        expect(await hit(page, frame.x + offset, frame.y + offset)).toContain(
            'dv-resize-handle-topleft'
        );
    }
});

test('other themes keep their sash and resize areas', async ({ page }) => {
    await open(page, 'dark');
    const sash = await box(page, '.dv-sash.dv-enabled');
    const y = sash.y + sash.height / 4;
    expect(await hit(page, sash.x + 2, y)).toContain('dv-sash');
    expect(await hit(page, sash.x - 1, y)).not.toContain('dv-sash');
    expect(await hit(page, sash.x + 5, y)).not.toContain('dv-sash');

    const frame = await box(page, '.dv-resize-container');
    const middle = frame.y + frame.height / 2;
    expect(await hit(page, frame.x - 1, middle)).toContain('dv-resize-handle');
    expect(await hit(page, frame.x - 4, middle)).not.toContain(
        'dv-resize-handle'
    );
});
