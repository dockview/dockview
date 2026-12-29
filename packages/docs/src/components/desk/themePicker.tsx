import React from 'react';
import { useColorMode } from '@docusaurus/theme-common';
import {
    type DockviewTheme,
    themeAbyss,
    themeAbyssSpaced,
    themeCatppuccinMocha,
    themeDracula,
    themeGithubDark,
    themeGithubLight,
    themeGraphiteDark,
    themeLight,
    themeLightSpaced,
    themeNord,
    themeSlate,
    themeSolarizedLight,
} from 'dockview-react';
import { themeConfig } from '../../config/theme.config';
import { PlaygroundContext } from './playground';

const SOME: Record<string, DockviewTheme> = {
    'Light, spaced': themeLightSpaced,
    Light: themeLight,
    Slate: themeSlate,
    'GitHub Light': themeGithubLight,
    'Solarized Light': themeSolarizedLight,
    'Abyss, spaced': themeAbyssSpaced,
    Abyss: themeAbyss,
    'Graphite Dark': themeGraphiteDark,
    'GitHub Dark': themeGithubDark,
    'Catppuccin Mocha': themeCatppuccinMocha,
    Dracula: themeDracula,
    Nord: themeNord,
};

const ALL: typeof SOME = Object.fromEntries(
    themeConfig.map(({ id, label }) => [label, id])
);

/**
 * A choice of Dockview's own themes: a few on the landing page, all of them on
 * the demo page. Follows the site until one is picked.
 */
export function useThemePicker() {
    const { colorMode } = useColorMode();
    const playground = React.useContext(PlaygroundContext);
    const [own, setOwn] = React.useState<string | null>(null);
    const picked = playground ? playground.theme : own;
    const pick = playground ? playground.onTheme : setOwn;

    const themes = playground ? ALL : SOME;
    const theme =
        Object.values(themes).find(({ name }) => name === picked) ??
        (colorMode === 'dark' ? themeAbyssSpaced : themeLightSpaced);

    const picker = (
        <label className="desk-choice">
            Theme
            <select
                value={theme.name}
                onChange={(event) => pick(event.target.value)}
            >
                {Object.entries(themes).map(([label, { name }]) => (
                    <option key={name} value={name}>
                        {label}
                    </option>
                ))}
            </select>
        </label>
    );

    return { theme, picker };
}
