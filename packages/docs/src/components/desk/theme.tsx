import React from 'react';
import {
    type DockviewTheme,
    type IDockviewPanelHeaderProps,
    themeBase,
} from 'dockview-react';

/** Styled in desk.scss. */
export const deskTheme: DockviewTheme = {
    ...themeBase,
    name: 'desk',
    className: `${themeBase.className} desk-theme`,
    gap: 4,
};

export function DeskTab({ api }: IDockviewPanelHeaderProps) {
    return <div className="desk-tab">{api.title}</div>;
}
