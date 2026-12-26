import React from 'react';
import {
    type DockviewTheme,
    type IDockviewPanelHeaderProps,
    themeBase,
} from 'dockview-react';

/**
 * Styled in desk.scss. Popout windows only hold what Dockview renders, so the
 * theme also carries the classes that the panels are styled by.
 */
export const createDeskTheme = (name: string): DockviewTheme => ({
    ...themeBase,
    name,
    className: `${themeBase.className} desk-theme desk ${name}`,
    gap: 4,
    edgeGroupCollapsedSize: 34,
});

export function DeskTab({
    api,
    params,
}: IDockviewPanelHeaderProps<{ closable?: boolean }>) {
    return (
        <div className="desk-tab">
            {api.title}
            {params.closable && (
                <button
                    type="button"
                    aria-label={`Close ${api.title}`}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => api.close()}
                >
                    <svg viewBox="0 0 10 10" aria-hidden="true">
                        <path d="M2 2l6 6M8 2l-6 6" />
                    </svg>
                </button>
            )}
        </div>
    );
}
