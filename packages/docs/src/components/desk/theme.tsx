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
    const [pinned, setPinned] = React.useState(api.isPinned);

    React.useEffect(() => {
        setPinned(api.isPinned);
        const disposable = api.onDidChangePinned(() =>
            setPinned(api.isPinned)
        );
        return () => disposable.dispose();
    }, [api]);

    return (
        <div className="desk desk-tab">
            {api.title}
            {pinned && (
                <button
                    type="button"
                    aria-label={`Unpin ${api.title}`}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => api.setPinned(false)}
                >
                    <svg viewBox="0 0 10 10" aria-hidden="true">
                        <path d="M3.500 1h3M4 1v3L2.500 6h5L6 4V1M5 6v3" />
                    </svg>
                </button>
            )}
            {params.closable && !pinned && (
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
