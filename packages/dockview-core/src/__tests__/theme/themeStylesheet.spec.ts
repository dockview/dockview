import * as path from 'node:path';
import { TextDecoder, TextEncoder } from 'node:util';

// jsdom lacks the encoders the Sass compiler's protocol layer needs.
Object.assign(globalThis, { TextEncoder, TextDecoder });
// Loaded after the polyfill above, hence `require` rather than `import`.
const { compile } = require('sass-embedded') as typeof import('sass-embedded');

/**
 * The theme contract: a theme is a set of CSS custom properties. Each rule
 * the theme stylesheet writes for a theme or utility class is that class alone
 * and declares only `--dv-*` properties (plus `color-scheme`). Core does all
 * the rendering from them, so every built-in theme can be reproduced and
 * restyled with CSS variables alone.
 */

interface Rule {
    selectors: string[];
    declarations: [string, string][];
}

function parseRules(css: string): Rule[] {
    const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules: Rule[] = [];

    const walk = (text: string): void => {
        let i = 0;
        while (i < text.length) {
            const open = text.indexOf('{', i);
            if (open === -1) {
                return;
            }
            const prelude = text.slice(i, open).trim();
            let depth = 1;
            let j = open + 1;
            while (depth > 0 && j < text.length) {
                if (text[j] === '{') depth++;
                else if (text[j] === '}') depth--;
                j++;
            }
            const body = text.slice(open + 1, j - 1);
            if (prelude.startsWith('@')) {
                if (!prelude.startsWith('@property')) {
                    walk(body);
                }
            } else {
                rules.push({
                    selectors: prelude.split(',').map((s) => s.trim()),
                    declarations: body
                        .split(';')
                        .map((d) => d.trim())
                        .filter(Boolean)
                        .map((d) => {
                            const colon = d.indexOf(':');
                            return [
                                d.slice(0, colon).trim(),
                                d.slice(colon + 1).trim(),
                            ] as [string, string];
                        }),
                });
            }
            i = j;
        }
    };

    walk(source);
    return rules;
}

const THEME_CLASS =
    /\.dockview-(theme-[\w-]+|spaced|tabs-connected|base-colors)\b/;

describe('theme stylesheet', () => {
    const css = compile(path.join(__dirname, '..', '..', 'theme.scss')).css;
    const rules = parseRules(css);

    const declarationsOf = (className: string): Map<string, string> => {
        const map = new Map<string, string>();
        for (const rule of rules) {
            if (rule.selectors.includes(className)) {
                for (const [property, value] of rule.declarations) {
                    map.set(property, value);
                }
            }
        }
        return map;
    };

    test('theme and utility classes only declare custom properties', () => {
        const offending: string[] = [];
        for (const rule of rules) {
            for (const selector of rule.selectors) {
                if (!THEME_CLASS.test(selector)) {
                    continue;
                }
                // One class, or two parts combined at no added weight. A part
                // never names a theme: a theme tells a part about its layout
                // through a `--_dv-layout-*` switch instead.
                if (
                    !/^\.dockview-[\w-]+$/.test(selector) &&
                    !/^\.dockview-(spaced|tabs-connected|base-colors):where\(\.dockview-(spaced|tabs-connected|base-colors)\)$/.test(
                        selector
                    )
                ) {
                    offending.push(`selector ${selector}`);
                }
                for (const [property] of rule.declarations) {
                    if (
                        !property.startsWith('--') &&
                        property !== 'color-scheme'
                    ) {
                        offending.push(`${selector} { ${property} }`);
                    }
                }
            }
        }
        expect(offending).toEqual([]);
    });

    test('a theme is reproducible from its public tokens', () => {
        // A public token may read a private switch only with a fallback, so a
        // copy of a theme's public tokens alone still renders it.
        const offending: string[] = [];
        for (const rule of rules) {
            for (const selector of rule.selectors) {
                if (!THEME_CLASS.test(selector)) {
                    continue;
                }
                for (const [property, value] of rule.declarations) {
                    if (
                        property.startsWith('--dv-') &&
                        /var\(\s*--_dv-[\w-]+\s*\)/.test(value)
                    ) {
                        offending.push(`${selector} { ${property} }`);
                    }
                }
            }
        }
        expect(offending).toEqual([]);
    });

    test('the base theme derives its tokens from the base tokens', () => {
        const d = declarationsOf('.dockview-theme-base');
        expect(d.get('--dv-group-view-background-color')).toBe(
            'var(--dv-background-color, #1e1e1e)'
        );
        expect(d.get('--dv-activegroup-visiblepanel-tab-color')).toBe(
            'var(--dv-foreground-color, #cccccc)'
        );
        expect(d.get('--dv-active-sash-color')).toBe(
            'var(--dv-accent-color, #1e90ff)'
        );
        expect(d.get('--dv-tab-padding-inline')).toBe(
            'calc(var(--dv-spacing, 0.25rem) * 2)'
        );
        expect(d.get('--dv-floating-border-radius')).toBe(
            'var(--dv-border-radius, 0px)'
        );
    });

    test("dockview's own root elements keep their frame against resets", () => {
        // One class, so `div { padding: 0 }` or a later `*` reset loses.
        const component = parseRules(
            compile(
                path.join(
                    __dirname,
                    '..',
                    '..',
                    'dockview',
                    'dockviewComponent.scss'
                )
            ).css
        );
        // Inside a shadow root (no @property), nested frames reset.
        const reset = component.find((r) =>
            r.selectors.some((s) => s.includes('.dv-shell .dv-component-root'))
        );
        expect(reset?.declarations).toContainEqual([
            '--dv-root-padding',
            '0px',
        ]);
        const root = component.find((r) => r.selectors.includes('.dv-shell'));
        expect(root?.declarations).toContainEqual([
            'padding',
            'var(--dv-root-padding, 0px)',
        ]);
    });

    test('the base colours part re-derives colours only', () => {
        const d = declarationsOf('.dockview-base-colors');
        expect(d.get('--dv-group-view-background-color')).toMatch(
            /^var\(\s*--_dv-layout-group-background,\s*var\(--dv-background-color, #1e1e1e\)\s*\)$/
        );
        expect(d.get('--dv-separator-border')).toContain(
            'var(--dv-foreground-color, #cccccc)'
        );
        expect(d.has('--dv-tab-border-radius')).toBe(false);
        expect(d.has('--dv-group-gap')).toBe(false);
    });

    test.each([
        'dark',
        'light',
        'vs',
        'abyss',
        'dracula',
        'abyss-spaced',
        'light-spaced',
        'nord',
        'nord-spaced',
        'catppuccin-mocha',
        'catppuccin-mocha-spaced',
        'monokai',
        'solarized-light',
        'solarized-light-spaced',
        'github-dark',
        'github-dark-spaced',
        'github-light',
        'github-light-spaced',
    ])('dockview-theme-%s sets the base colours from its palette', (name) => {
        const d = declarationsOf(`.dockview-theme-${name}`);
        for (const token of [
            '--dv-background-color',
            '--dv-foreground-color',
            '--dv-accent-color',
        ]) {
            expect(d.get(token)).toBeTruthy();
        }
    });

    test.each([
        'dark',
        'light',
        'dracula',
        'nord',
        'nord-spaced',
        'monokai',
        'github-light-spaced',
    ])('dockview-theme-%s derives the shared colours from its palette', (name) => {
        const d = declarationsOf(`.dockview-theme-${name}`);
        // Left to the registry: accent and foreground mixes, not fixed values.
        for (const token of [
            '--dv-edge-dock-indicator-color',
            '--dv-tabs-container-scrollbar-color',
            '--dv-active-sash-color',
        ]) {
            expect(d.has(token)).toBe(false);
        }
        // Tab dividers stay opt-in.
        expect(d.has('--dv-tab-divider-color')).toBe(true);
    });

    test('the drop line follows the pane outline, so recolouring it moves both', () => {
        for (const name of ['dark', 'nord', 'abyss', 'github-light-spaced']) {
            const d = declarationsOf(`.dockview-theme-${name}`);
            expect(d.get('--dv-drag-over-border-color')).toMatch(
                /^var\(--dv-paneview-active-outline-color\b/
            );
        }
        // Dracula's outline is muted; its drop line matches its accent fill.
        expect(
            declarationsOf('.dockview-theme-dracula').get(
                '--dv-drag-over-border-color'
            )
        ).toBe('var(--dv-accent-color)');
    });

    test('the base colours part keeps lines hidden in layouts without them', () => {
        const d = declarationsOf('.dockview-base-colors');
        expect(d.get('--dv-separator-border')).toMatch(
            /^var\(--_dv-layout-separator\b/
        );
        expect(d.get('--dv-tab-divider-color')).toMatch(
            /^var\(--_dv-layout-tab-divider\b/
        );
        for (const className of [
            '.dockview-spaced',
            '.dockview-theme-nord-spaced',
            '.dockview-theme-slate-dark',
        ]) {
            expect(
                declarationsOf(className).get('--_dv-layout-separator')
            ).toBe('transparent');
        }
    });

    test('menus keep an edge in layouts without lines', () => {
        const edgeless = rules
            .flatMap(({ selectors }) => selectors)
            .filter(
                (selector) =>
                    declarationsOf(selector).get('--_dv-layout-separator') ===
                    'transparent'
            );
        expect(edgeless.length).toBeGreaterThan(0);
        // unset, it would fall back to the hidden separator
        const withoutEdge = edgeless.filter((selector) =>
            ['--dv-context-menu-border-color', '--_dv-layout-menu-border'].some(
                (name) =>
                    /^$|^transparent$|separator/.test(
                        declarationsOf(selector).get(name) ?? ''
                    )
            )
        );
        expect(withoutEdge).toEqual([]);
        // The base colours part keeps that edge, and elsewhere follows the
        // separator colour, an app's own included.
        expect(
            declarationsOf('.dockview-base-colors').get(
                '--dv-context-menu-border-color'
            )
        ).toMatch(
            /^var\(\s*--_dv-layout-menu-border,\s*var\(--dv-separator-border\b/
        );
    });

    test('the base colours part recolours the menu text too', () => {
        expect(
            declarationsOf('.dockview-base-colors').get(
                '--dv-context-menu-color'
            )
        ).toContain('--dv-activegroup-visiblepanel-tab-color');
    });

    const spaced = [
        '.dockview-spaced',
        '.dockview-theme-abyss-spaced',
        '.dockview-theme-light-spaced',
        '.dockview-theme-nord-spaced',
        '.dockview-theme-catppuccin-mocha-spaced',
        '.dockview-theme-solarized-light-spaced',
        '.dockview-theme-github-dark-spaced',
        '.dockview-theme-github-light-spaced',
    ];

    test.each(spaced)('%s declares the spaced layout', (className) => {
        const d = declarationsOf(className);
        expect(d.get('--dv-spacing-padding')).toBe('var(--dv-group-gap, 10px)');
        expect(d.get('--dv-tabs-and-actions-container-height')).toBe('32px');
        // Gap and drag-and-drop settings live on the theme object.
        expect(d.has('--dv-group-gap')).toBe(false);
        expect(d.get('--dv-drag-over-border')).toMatch(
            /^2px solid var\(--dv-active-sash-color\b/
        );
    });

    test.each([
        '.dockview-theme-slate',
        '.dockview-theme-slate-dark',
    ])('%s declares the sheet layout', (className) => {
        const d = declarationsOf(className);
        expect(d.get('--dv-spacing-padding')).toBe('var(--dv-group-gap, 8px)');
        expect(d.get('--dv-root-padding')).toBe('var(--dv-spacing-padding)');
        expect(d.get('--dv-tabs-and-actions-container-height')).toBe('32px');
        expect(d.get('--dv-tab-shoulder-size')).toBe('10px');
    });

    test.each([
        '.dockview-theme-graphite',
        '.dockview-theme-graphite-dark',
    ])('%s declares cards with flat tabs on a band', (className) => {
        const d = declarationsOf(className);
        expect(d.get('--dv-spacing-padding')).toBe('var(--dv-group-gap, 10px)');
        expect(d.get('--dv-tabs-and-actions-container-height')).toBe('34px');
        expect(d.get('--dv-content-background-color')).toMatch(
            /^var\(--dv-background-color\b/
        );
        // Labels, filled as folder tabs by `.dockview-tabs-connected`.
        expect(
            d.get('--dv-activegroup-visiblepanel-tab-background-color')
        ).toMatch(
            /^var\(\s*--_dv-layout-connected-tab-background,\s*transparent\s*\)$/
        );
        // ...and labels with `.dockview-base-colors`.
        expect(d.get('--_dv-layout-selected-tab-background')).toBe(
            'transparent'
        );
        // Its dividers survive `.dockview-base-colors`.
        expect(d.get('--_dv-layout-tab-divider')).toBe('initial');
        // ...except beside a hovered tab; the selected tab keeps them.
        expect(d.get('--dv-hover-tab-divider-color')).toBe('transparent');
        expect(d.has('--dv-active-tab-divider-color')).toBe(false);
    });

    test('the spaced themes tint the selected tab with the accent', () => {
        for (const className of spaced.slice(1)) {
            const d = declarationsOf(className);
            expect(d.get('--_dv-layout-selected-tab-background')).toMatch(
                /^color-mix\(in srgb, var\(--dv-accent-color\b/
            );
            expect(d.get('--_dv-layout-unselected-tab-background')).toBe(
                'transparent'
            );
            // The public token carries the value itself, so a copy of the
            // theme's public tokens reproduces it.
            expect(
                d.get('--dv-activegroup-visiblepanel-tab-background-color')
            ).toBe(d.get('--_dv-layout-selected-tab-background'));
        }
        // `.dockview-base-colors`, which re-declares the colour tokens after
        // every theme, keeps the look through the same switches.
        const base = declarationsOf('.dockview-base-colors');
        expect(
            base.get('--dv-activegroup-visiblepanel-tab-background-color')
        ).toMatch(/^var\(\s*--_dv-layout-selected-tab-background\b/);
        expect(
            base.get('--dv-activegroup-hiddenpanel-tab-background-color')
        ).toMatch(/^var\(\s*--_dv-layout-unselected-tab-background\b/);
        // The layout part alone leaves a theme's tab colours alone.
        expect(
            declarationsOf('.dockview-spaced').has(
                '--dv-activegroup-visiblepanel-tab-background-color'
            )
        ).toBe(false);
    });

    test('tab margins are separate tokens by side, which the wrap rules read', () => {
        // Connected tabs meet the content: no inner margin, spaced by the gap.
        const d = declarationsOf('.dockview-tabs-connected');
        expect(d.get('--dv-tab-margin-inner')).toBe('0px');
        expect(d.get('--dv-tab-margin-inline')).toBe('0px');
        // `dockview-spaced`, loaded after, keeps that with connected.
        expect(
            declarationsOf(
                '.dockview-spaced:where(.dockview-tabs-connected)'
            ).get('--dv-tab-margin-inner')
        ).toBe('0px');
        // An accent under the strip (Visual Studio's) would part the folder
        // tab from the content.
        expect(
            d.get('--dv-tabs-and-actions-container-border-bottom-width')
        ).toBe('0px');
        // The sheet's 3px inset sits on the outer edge only.
        const slate = declarationsOf('.dockview-theme-slate');
        expect(slate.get('--dv-tab-margin-outer')).toBe('3px');
        expect(slate.get('--dv-tab-margin-inner')).toBe('0px');
        // No theme or part sets a margin shorthand (wrapped rows and columns
        // can't read one) or a private wrap inset.
        const shorthands = rules.filter((rule) =>
            rule.declarations.some(([property]) =>
                [
                    '--dv-tab-margin',
                    '--dv-bottom-header-tab-margin',
                    '--dv-vertical-tab-margin',
                    '--_dv-layout-wrap-row-inset',
                    '--_dv-layout-wrap-column-inset',
                ].includes(property)
            )
        );
        expect(shorthands.map((rule) => rule.selectors.join(', '))).toEqual([]);
    });

    test('dark rounded declares its drop border', () => {
        const d = declarationsOf('.dockview-theme-dark-rounded');
        expect(d.get('--dv-drag-over-border')).toMatch(
            /^2px solid var\(--dv-active-sash-color\b/
        );
    });

    test('visual studio collapses edge groups to its 22px strip', () => {
        expect(
            declarationsOf('.dockview-theme-vs').get(
                '--dv-tabs-and-actions-container-height'
            )
        ).toBe('22px');
    });
});

describe('theme root selectors', () => {
    const files = ['theme.scss', 'dockview/dockviewComponent.scss'];
    const css = files
        .map((f) => compile(path.join(__dirname, '..', '..', f)).css)
        .join('\n');
    // The rules that match any element carrying a theme class. The parser
    // splits on commas, so rejoin each rule's selector list.
    const selectors = parseRules(css)
        .map((rule) => rule.selectors.join(', '))
        .filter((s) => s.includes('[class'));

    test('match a dockview-theme-* class, not a class containing the text', () => {
        expect(selectors.length).toBeGreaterThan(0);
        const element = (className: string) => {
            const el = document.createElement('div');
            el.className = className;
            return el;
        };
        for (const selector of selectors) {
            expect(element('dockview-theme-abyss').matches(selector)).toBe(
                true
            );
            expect(
                element('h-full dockview-theme-abyss').matches(selector)
            ).toBe(true);
            expect(element('app-dockview-theme-picker').matches(selector)).toBe(
                false
            );
        }
    });

    test('count a nested shell as a root, whatever its theme names', () => {
        const roots = selectors.filter((s) => s.includes(') .dv-shell'));
        expect(roots).toHaveLength(1);
        const [selector] = roots;
        const nest = (...classNames: string[]) => {
            let parent: HTMLElement = document.createElement('div');
            for (const className of classNames) {
                const el = document.createElement('div');
                el.className = className;
                parent.appendChild(el);
                parent = el;
            }
            return parent;
        };
        // A top-level shell inherits what the app sets on its ancestors.
        expect(nest('app', 'dv-shell my-theme').matches(selector)).toBe(false);
        expect(nest('dv-popout-window my-theme').matches(selector)).toBe(false);
        // Nested in another dock, a popout or a themed wrapper, it is a root.
        for (const host of [
            'dv-shell host-theme',
            'dv-popout-window host-theme',
            'dockview-theme-abyss',
        ]) {
            expect(
                nest(host, 'panel', 'dv-shell my-theme').matches(selector)
            ).toBe(true);
        }
    });
});
