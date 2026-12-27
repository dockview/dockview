import React from 'react';
import { useColorMode } from '@docusaurus/theme-common';
import {
    themeAbyss,
    themeAbyssSpaced,
    themeCatppuccinMocha,
    themeDracula,
    themeGithubDark,
    themeGithubLight,
    themeLight,
    themeLightSpaced,
    themeNord,
    themeSolarizedLight,
} from 'dockview-react';

const THEMES = {
    'Light, spaced': themeLightSpaced,
    Light: themeLight,
    'GitHub Light': themeGithubLight,
    'Solarized Light': themeSolarizedLight,
    'Abyss, spaced': themeAbyssSpaced,
    Abyss: themeAbyss,
    'GitHub Dark': themeGithubDark,
    'Catppuccin Mocha': themeCatppuccinMocha,
    Dracula: themeDracula,
    Nord: themeNord,
};

/** A choice of Dockview's own themes. Follows the site until one is picked. */
export function useThemePicker() {
    const { colorMode } = useColorMode();
    const [picked, setPicked] = React.useState<keyof typeof THEMES>();
    const name =
        picked ?? (colorMode === 'dark' ? 'Abyss, spaced' : 'Light, spaced');

    const picker = (
        <label className="desk-choice">
            Theme
            <select
                value={name}
                onChange={(event) =>
                    setPicked(event.target.value as keyof typeof THEMES)
                }
            >
                {Object.keys(THEMES).map((option) => (
                    <option key={option}>{option}</option>
                ))}
            </select>
        </label>
    );

    return { theme: THEMES[name], picker };
}
