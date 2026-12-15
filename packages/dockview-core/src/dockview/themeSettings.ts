import {
    type DockviewTheme,
    type ResolvedDockviewThemeSettings,
    themeAbyss,
} from './theme';

const DEFAULT_THEME_SETTINGS: ResolvedDockviewThemeSettings = {
    gap: 0,
    edgeGroupCollapsedSize: 35,
    dndOverlayMounting: 'relative',
    dndPanelOverlay: 'content',
    dndTabIndicator: 'fill',
    tabGroupIndicator: 'wrap',
    tabAnimation: 'default',
};

/** The theme a dock uses: Abyss when none is given. */
export function effectiveTheme(
    theme: DockviewTheme | undefined
): DockviewTheme {
    return theme ?? themeAbyss;
}

/** The theme's settings, with defaults for those it leaves unset. */
export function resolveThemeSettings(
    theme: DockviewTheme | undefined
): ResolvedDockviewThemeSettings {
    const resolved = { ...DEFAULT_THEME_SETTINGS };
    for (const key of Object.keys(DEFAULT_THEME_SETTINGS) as Array<
        keyof ResolvedDockviewThemeSettings
    >) {
        const value = theme?.[key];
        if (value !== undefined) {
            (resolved as Record<string, unknown>)[key] = value;
        }
    }
    return resolved;
}

/** The settings of the theme a dock uses: Abyss's when it has none. */
export function themeSettingsOf(
    theme: DockviewTheme | undefined
): ResolvedDockviewThemeSettings {
    return resolveThemeSettings(effectiveTheme(theme));
}
