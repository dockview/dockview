import { TabAnimation } from './options';

export type DockviewTabGroupIndicator = 'wrap' | 'none';

export interface DockviewTheme {
    /**
     *  The name of the theme
     */
    name: string;
    /**
     * The class name to apply to the theme containing the CSS variables settings.
     */
    className: string;
    /**
     * Whether the theme is light or dark. Useful for adapting panel content colors.
     */
    colorScheme?: 'light' | 'dark';
    /**
     * The gap (in px) between neighbouring groups. The gap is fixed space
     * that belongs to no group: a group's reported size, `setSize` and its
     * constraints are the group's own, and the groups of a row or column
     * plus the gaps between them fill it. Saved layouts do not depend on
     * the gap, so a layout saved under one theme loads under another.
     */
    gap?: number;
    /**
     * The collapsed size (in px) for edge groups when using this theme.
     * When set, this overrides the default 35px collapsed size so that
     * collapsed edge groups match the theme's tab strip height.
     */
    edgeGroupCollapsedSize?: number;
    /**
     * The mouting position of the overlay shown when dragging a panel. `absolute`
     * will mount the overlay to root of the dockview component whereas `relative` will mount the overlay to the group container.
     */
    dndOverlayMounting?: 'absolute' | 'relative';
    /**
     * When dragging a panel, the overlay can either encompass the panel contents or the entire group including the tab header space.
     */
    dndPanelOverlay?: 'content' | 'group';
    /**
     * The style of the drop indicator shown when dragging a tab over another tab.
     * `'line'` renders a thin 4px insertion strip at the tab edge (suited to bordered/spaced themes).
     * `'fill'` renders a half-width highlighted area (suited to themes that use a background fill).
     * Defaults to `'fill'`.
     */
    dndTabIndicator?: 'line' | 'fill';
    /**
     * The CSS value applied to `--dv-drag-over-border` when this theme is active.
     * For example `'2px solid var(--dv-active-sash-color)'`.
     * When unset the CSS variable is left to the stylesheet default (`none`).
     *
     * @deprecated Set `--dv-drag-over-border` in the theme's CSS instead. This
     * is applied inline, so it overrides any CSS value.
     */
    dndOverlayBorder?: string;
    /**
     * Controls how tab groups are visually indicated in the tab bar.
     *
     * - `'wrap'` (default): Chrome-style SVG underline that wraps around the active tab
     *   with rounded corners. Requires JavaScript for positioning and path computation.
     * - `'none'`: Flat continuous colored bar spanning the full tab group width.
     *   Unlike `'wrap'`, the bar does not curve around the active tab.
     */
    tabGroupIndicator?: DockviewTabGroupIndicator;
    /**
     * Controls tab drag-and-drop reorder animation style.
     *
     * - `"smooth"`: tabs animate smoothly during drag-and-drop reorder. They
     *   slide apart to reveal the insertion gap, then animate to their
     *   final positions on drop (Chrome-like behavior).
     * - `"default"`: standard tab reorder behavior without animation.
     *
     * Defaults to `"default"`.
     */
    tabAnimation?: TabAnimation;
}

/** The theme's layout and drag-and-drop settings. */
export type DockviewThemeSettings = Pick<
    DockviewTheme,
    | 'gap'
    | 'edgeGroupCollapsedSize'
    | 'dndOverlayMounting'
    | 'dndPanelOverlay'
    | 'dndTabIndicator'
    | 'tabGroupIndicator'
    | 'tabAnimation'
>;

/** {@link DockviewThemeSettings} with the defaults filled in. */
export type ResolvedDockviewThemeSettings = Required<DockviewThemeSettings>;

/**
 * The settings the `dockview-spaced` layout is designed for. Spread them into a
 * theme whose `className` includes `dockview-spaced`.
 */
export const spacedThemeSettings: DockviewThemeSettings = {
    gap: 10,
    edgeGroupCollapsedSize: 44,
    dndOverlayMounting: 'absolute',
    dndPanelOverlay: 'group',
    dndTabIndicator: 'line',
};

/**
 * Derives every colour, radius and padding from five base tokens:
 * `--dv-background-color`, `--dv-foreground-color`, `--dv-accent-color`,
 * `--dv-spacing` and `--dv-border-radius`. Add your own class next to it to set
 * them, or to override any derived token.
 */
export const themeBase: DockviewTheme = {
    name: 'base',
    className: 'dockview-theme-base',
    colorScheme: 'dark',
};

export const themeDark: DockviewTheme = {
    name: 'dark',
    className: 'dockview-theme-dark',
    colorScheme: 'dark',
};

export const themeLight: DockviewTheme = {
    name: 'light',
    className: 'dockview-theme-light',
    colorScheme: 'light',
};

export const themeVisualStudio: DockviewTheme = {
    name: 'visualStudio',
    className: 'dockview-theme-vs',
    colorScheme: 'dark',
    // --dv-tabs-and-actions-container-height is 20px, but the VS theme applies
    // box-sizing: content-box + border-bottom: 2px, so the rendered strip is 22px.
    edgeGroupCollapsedSize: 22,
};

export const themeAbyss: DockviewTheme = {
    name: 'abyss',
    className: 'dockview-theme-abyss',
    colorScheme: 'dark',
    tabGroupIndicator: 'none',
};

export const themeDracula: DockviewTheme = {
    name: 'dracula',
    className: 'dockview-theme-dracula',
    colorScheme: 'dark',
};

export const themeAbyssSpaced: DockviewTheme = {
    name: 'abyssSpaced',
    className: 'dockview-theme-abyss-spaced',
    colorScheme: 'dark',
    ...spacedThemeSettings,
};

export const themeLightSpaced: DockviewTheme = {
    name: 'lightSpaced',
    className: 'dockview-theme-light-spaced',
    colorScheme: 'light',
    ...spacedThemeSettings,
};

export const themeNord: DockviewTheme = {
    name: 'nord',
    className: 'dockview-theme-nord',
    colorScheme: 'dark',
};

export const themeNordSpaced: DockviewTheme = {
    name: 'nordSpaced',
    className: 'dockview-theme-nord-spaced',
    colorScheme: 'dark',
    ...spacedThemeSettings,
};

export const themeCatppuccinMocha: DockviewTheme = {
    name: 'catppuccinMocha',
    className: 'dockview-theme-catppuccin-mocha',
    colorScheme: 'dark',
};

export const themeCatppuccinMochaSpaced: DockviewTheme = {
    name: 'catppuccinMochaSpaced',
    className: 'dockview-theme-catppuccin-mocha-spaced',
    colorScheme: 'dark',
    ...spacedThemeSettings,
};

export const themeMonokai: DockviewTheme = {
    name: 'monokai',
    className: 'dockview-theme-monokai',
    colorScheme: 'dark',
};

export const themeSolarizedLight: DockviewTheme = {
    name: 'solarizedLight',
    className: 'dockview-theme-solarized-light',
    colorScheme: 'light',
};

export const themeSolarizedLightSpaced: DockviewTheme = {
    name: 'solarizedLightSpaced',
    className: 'dockview-theme-solarized-light-spaced',
    colorScheme: 'light',
    ...spacedThemeSettings,
};

export const themeGithubDark: DockviewTheme = {
    name: 'githubDark',
    className: 'dockview-theme-github-dark',
    colorScheme: 'dark',
};

export const themeGithubDarkSpaced: DockviewTheme = {
    name: 'githubDarkSpaced',
    className: 'dockview-theme-github-dark-spaced',
    colorScheme: 'dark',
    ...spacedThemeSettings,
};

export const themeGithubLight: DockviewTheme = {
    name: 'githubLight',
    className: 'dockview-theme-github-light',
    colorScheme: 'light',
};

export const themeGithubLightSpaced: DockviewTheme = {
    name: 'githubLightSpaced',
    className: 'dockview-theme-github-light-spaced',
    colorScheme: 'light',
    ...spacedThemeSettings,
};

export const themeSlate: DockviewTheme = {
    name: 'slate',
    className: 'dockview-theme-slate',
    colorScheme: 'light',
    gap: 8,
    edgeGroupCollapsedSize: 32,
    dndTabIndicator: 'line',
};

export const themeSlateDark: DockviewTheme = {
    name: 'slateDark',
    className: 'dockview-theme-slate-dark',
    colorScheme: 'dark',
    gap: 8,
    edgeGroupCollapsedSize: 32,
    dndTabIndicator: 'line',
};

/**
 * Cards on a canvas with flat tabs: each card's strip is a band a step off its
 * content, and the selected tab stands out by its label.
 */
export const themeGraphite: DockviewTheme = {
    name: 'graphite',
    className: 'dockview-theme-graphite',
    colorScheme: 'light',
    ...spacedThemeSettings,
    gap: 8,
    edgeGroupCollapsedSize: 34,
};

export const themeGraphiteDark: DockviewTheme = {
    name: 'graphiteDark',
    className: 'dockview-theme-graphite-dark',
    colorScheme: 'dark',
    ...spacedThemeSettings,
    gap: 8,
    edgeGroupCollapsedSize: 34,
};

const accessibleThemeSettings: DockviewThemeSettings = {
    ...spacedThemeSettings,
    // As wide as `--dv-sash-hit-area`, so a sash takes no clicks from a group.
    gap: 24,
    edgeGroupCollapsedSize: 36,
};

/**
 * Meets WCAG 2.2 AA for contrast and target size. Change its colours, gap or
 * sizes and it may no longer.
 */
export const themeAccessible: DockviewTheme = {
    name: 'accessible',
    className: 'dockview-theme-accessible',
    colorScheme: 'light',
    ...accessibleThemeSettings,
};

/** The dark variant of {@link themeAccessible}. */
export const themeAccessibleDark: DockviewTheme = {
    name: 'accessibleDark',
    className: 'dockview-theme-accessible-dark',
    colorScheme: 'dark',
    ...accessibleThemeSettings,
};

export const themeDarkRounded: DockviewTheme = {
    name: 'darkRounded',
    className: 'dockview-theme-dark-rounded',
    colorScheme: 'dark',
    dndTabIndicator: 'line',
};
