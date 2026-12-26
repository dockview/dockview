import { AxeBuilder } from '@axe-core/playwright';
import { test, expect, Locator, Page } from '@playwright/test';

/**
 * axe over dockview's chrome, against WCAG 2.2 A and AA. Each state of
 * `a11y.html` is scanned in the light and the dark theme.
 */

// axe tags name the WCAG version that added a rule and are not cumulative, so
// a 2.2 AA check needs all of them.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const THEMES = ['dark', 'light'] as const;
type Theme = (typeof THEMES)[number];

// `aria-level` on a floating group's dialog.
const FLOATING_GROUP = [
    'aria-allowed-attr .dv-resize-container',
    'aria-valid-attr-value .dv-resize-container',
];
// The close control inside each tab.
const TAB = ['nested-interactive .dv-tab'];
// The tab group chip, which has no role, inside the tablist.
const CHIP = ['aria-required-children .dv-tabs-container'];
const LAYOUT = [...FLOATING_GROUP, ...TAB, ...CHIP];

/**
 * What each state is known to break, in both themes, as the axe rule and the
 * first class of the element. Checked both ways: a violation missing from the
 * list fails the test, and so does an entry that no longer fails, so a fix has
 * to remove its entry here.
 */
const KNOWN_VIOLATIONS = {
    'at rest': LAYOUT,
    'tab menu open': LAYOUT,
    // The rename input, inside a `role="menu"`.
    'chip menu open': [...LAYOUT, 'aria-required-children .dv-context-menu'],
    'overflow list open': [
        ...LAYOUT,
        'aria-input-field-name .dv-tabs-overflow-list',
        'color-contrast .dv-default-tab-content',
    ],
    'advanced overflow open': LAYOUT,
    'floating group focused': LAYOUT,
    'popout window': TAB,
    'free: at rest': LAYOUT,
    'free: overflow list open': LAYOUT,
} satisfies Record<string, string[]>;

/**
 * Rules axe may leave undecided: the contrast of text near a pseudo-element,
 * which most of a tab strip is (the contrast test below measures it), and the
 * target size of a tab partly behind an open popover.
 */
const UNDECIDED = ['color-contrast', 'target-size'];

/**
 * Text below the 4.5:1 of WCAG 1.4.3, checked both ways like the list above.
 */
const KNOWN_LOW_CONTRAST: Record<Theme, string[]> = {
    dark: ['inactive group, hidden panel'],
    light: ['inactive group, hidden panel'],
};

const open = async (page: Page, theme: Theme, query = '') => {
    await page.goto(`/e2e/fixtures/a11y.html?theme=${theme}${query}`);
    await page.waitForFunction(() => (window as any).__ready === true);
};

const scan = async (page: Page, state: keyof typeof KNOWN_VIOLATIONS) => {
    const { violations, incomplete } = await new AxeBuilder({ page })
        .withTags(WCAG_TAGS)
        .analyze();

    const details = violations
        .flatMap(({ id, help, nodes }) => [
            `${id}: ${help}`,
            ...nodes.map((node) => `    ${node.target.join(' ')}`),
        ])
        .join('\n');

    const found = violations.flatMap(({ id, nodes }) =>
        nodes.map(({ html, target }) => {
            const className = /^<[^>]*?\sclass="([^\s"]+)/.exec(html)?.[1];
            return `${id} ${className ? `.${className}` : target.join(' ')}`;
        })
    );
    expect(
        [...new Set(found)].sort(),
        `axe results for "${state}" differ from KNOWN_VIOLATIONS\n${details}`
    ).toEqual([...KNOWN_VIOLATIONS[state]].sort());

    expect(
        incomplete.map(({ id }) => id).filter((id) => !UNDECIDED.includes(id)),
        `axe could not decide every rule for "${state}"`
    ).toEqual([]);
};

/** Contrast of an element's text on the background colours behind it. */
const contrast = (locator: Locator) =>
    locator.evaluate((element) => {
        type Rgba = [number, number, number, number];
        const parse = (color: string): Rgba => {
            const match = /^rgba?\(([^)]+)\)$/.exec(color);
            if (!match) {
                throw new Error(`can't read the colour ${color}`);
            }
            const [r, g, b, a = 1] = match[1].split(',').map(Number);
            return [r, g, b, a];
        };
        const over = (top: Rgba, under: Rgba): Rgba => {
            const mix = (i: number) =>
                top[i] * top[3] + under[i] * (1 - top[3]);
            return [mix(0), mix(1), mix(2), 1];
        };
        const luminance = (color: Rgba) => {
            const [r, g, b] = color.slice(0, 3).map((value) => {
                const c = value / 255;
                return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };

        const layers: Rgba[] = [];
        for (
            let node: Element | null = element;
            node && layers.at(-1)?.[3] !== 1;
            node = node.parentElement
        ) {
            layers.push(parse(getComputedStyle(node).backgroundColor));
        }
        const background = layers.reduceRight(
            (under, layer) => over(layer, under),
            [255, 255, 255, 1] as Rgba
        );
        const text = over(parse(getComputedStyle(element).color), background);

        const [light, dark] = [luminance(text), luminance(background)].sort(
            (a, b) => b - a
        );
        return (light + 0.05) / (dark + 0.05);
    });

const overflowTrigger = (page: Page) =>
    page.locator('.dv-tabs-overflow-dropdown-default');

for (const theme of THEMES) {
    test.describe(`axe, ${theme} theme`, () => {
        test('at rest', async ({ page }) => {
            await open(page, theme);

            // The parts of the chrome this scan is here to cover.
            await expect(page.locator('.dv-groupview')).toHaveCount(4);
            await expect(page.locator('.dv-tab-group-chip')).toHaveCount(1);
            await expect(page.locator('.dv-resize-container')).toHaveCount(1);
            await expect(page.locator('.dv-tab--pinned')).toHaveCount(2);
            await expect(overflowTrigger(page)).toBeVisible();

            await scan(page, 'at rest');
        });

        test('tab menu open', async ({ page }) => {
            await open(page, theme);
            await page
                .locator('.dv-tab', { hasText: 'Explorer' })
                .click({ button: 'right' });
            await expect(page.locator('.dv-context-menu')).toBeVisible();

            await scan(page, 'tab menu open');
        });

        test('chip menu open', async ({ page }) => {
            await open(page, theme);
            await page.locator('.dv-tab-group-chip').click({ button: 'right' });
            await expect(
                page.locator('.dv-context-menu-color-picker')
            ).toBeVisible();

            await scan(page, 'chip menu open');
        });

        test('overflow list open', async ({ page }) => {
            await open(page, theme);
            await overflowTrigger(page).click();
            await expect(
                page.locator('.dv-tabs-overflow-container')
            ).toBeVisible();

            await scan(page, 'overflow list open');
        });

        test('advanced overflow open', async ({ page }) => {
            await open(page, theme, '&overflow=advanced');
            await overflowTrigger(page).click();
            await expect(
                page.locator('.dv-tabs-overflow-advanced')
            ).toBeVisible();

            await scan(page, 'advanced overflow open');
        });

        test('floating group focused', async ({ page }) => {
            await open(page, theme);
            const tab = page.locator('.dv-resize-container .dv-tab');
            await tab.focus();
            await expect(tab).toBeFocused();

            await scan(page, 'floating group focused');
        });

        test('popout window', async ({ page, context }) => {
            await open(page, theme);
            const [popout] = await Promise.all([
                context.waitForEvent('page'),
                page.evaluate(() => {
                    const { api } = (window as any).__a11y;
                    return api.addPopoutGroup(api.getPanel('terminal').group);
                }),
            ]);
            await popout.waitForLoadState();
            await expect(popout.locator('.dv-tab')).toHaveCount(2);

            await scan(popout, 'popout window');
        });

        test('free: at rest', async ({ page }) => {
            await open(page, theme, '&free=1');
            await expect(page.locator('.dv-groupview')).toHaveCount(4);
            await expect(page.locator('.dv-tab--pinned')).toHaveCount(0);
            await expect(overflowTrigger(page)).toBeVisible();

            await scan(page, 'free: at rest');
        });

        test('free: overflow list open', async ({ page }) => {
            await open(page, theme, '&free=1');
            await overflowTrigger(page).click();
            await expect(
                page.locator('.dv-tabs-overflow-container')
            ).toBeVisible();

            await scan(page, 'free: overflow list open');
        });

        test('text contrast', async ({ page }) => {
            await open(page, theme);
            const tab = (title: string) =>
                page
                    .locator('.dv-tab')
                    .filter({ has: page.getByText(title, { exact: true }) })
                    .locator('.dv-default-tab-content');
            const samples: Record<string, Locator> = {
                'active group, visible panel': tab('Editor document 1'),
                'active group, hidden panel': tab('Editor document 2'),
                'inactive group, visible panel': tab('Search'),
                'inactive group, hidden panel': tab('Explorer'),
                'tab group chip': page.locator('.dv-tab-group-chip-label'),
                'overflow count': overflowTrigger(page).locator('span'),
            };

            const ratios: Record<string, number> = {};
            for (const [name, locator] of Object.entries(samples)) {
                ratios[name] = await contrast(locator);
            }

            expect(
                Object.keys(ratios).filter((name) => ratios[name] < 4.5),
                `text below 4.5:1 differs from KNOWN_LOW_CONTRAST\n${JSON.stringify(ratios, null, 4)}`
            ).toEqual(KNOWN_LOW_CONTRAST[theme]);
        });
    });
}
