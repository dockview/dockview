import React from 'react';
import { useColorMode } from '@docusaurus/theme-common';
import type {
    DockviewApi,
    IDockviewHeaderActionsProps,
    SerializedDockview,
} from 'dockview-react';

export interface Layout {
    name: string;
    build: (api: DockviewApi) => void;
}

const ICONS = {
    float: 'M1.5 1.5h7v5h-7zM5.5 8.500v2h7v-5h-2',
    dock: 'M1.5 1.5h11v10h-11zM8 1.500v10',
    popout: 'M6 2.500H1.500v9h9V7M8 1.500h4.500V6M12.500 1.500 6.500 7.500',
    maximise: 'M1.500 5V1.500H5M9 1.500h3.500V5M12.500 8v3.500H9M5 11.500H1.500V8',
    restore: 'M5 1.500V5H1.500M12.500 5H9V1.500M9 11.500V8h3.500M1.500 8H5v3.500',
    left: 'M8.500 3 5 6.500 8.500 10',
    right: 'M5.500 3 9 6.500 5.500 10',
    top: 'M3.500 8.500 7 5l3.500 3.500',
    bottom: 'M3.500 5 7 8.500 10.500 5',
};

function Icon({ name }: { name: keyof typeof ICONS }) {
    return (
        <svg viewBox="0 0 14 13" aria-hidden="true">
            <path d={ICONS[name]} />
        </svg>
    );
}

function Action(props: {
    label: string;
    icon: keyof typeof ICONS;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-label={props.label}
            title={props.label}
            onClick={props.onClick}
        >
            <Icon name={props.icon} />
        </button>
    );
}

/** The buttons at the end of each group's tabs. */
export function GroupActions({
    api,
    containerApi,
    group,
    location,
}: IDockviewHeaderActionsProps) {
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);

    React.useEffect(() => {
        const disposables = [
            api.onDidLocationChange(redraw),
            containerApi.onDidMaximizedGroupChange(redraw),
            api.onDidCollapsedChange(redraw),
        ];
        return () => disposables.forEach((item) => item.dispose());
    }, [api, containerApi]);

    if (location?.type === 'edge') {
        return api.isCollapsed() ? null : (
            <div className="desk-actions">
                <Action
                    label="Collapse"
                    icon={location.position}
                    onClick={() => api.collapse()}
                />
            </div>
        );
    }
    if (location?.type !== 'grid') {
        return (
            <div className="desk-actions">
                <Action
                    label="Dock"
                    icon="dock"
                    onClick={() => api.moveTo({ position: 'right' })}
                />
                {location?.type === 'floating' && (
                    <Action
                        label="Open in a window"
                        icon="popout"
                        onClick={() => containerApi.addPopoutGroup(group)}
                    />
                )}
            </div>
        );
    }
    const maximised = api.isMaximized();
    return (
        <div className="desk-actions">
            {!maximised && (
                <>
                    <Action
                        label="Float"
                        icon="float"
                        onClick={() =>
                            containerApi.addFloatingGroup(group, {
                                width: Math.min(420, api.width),
                                height: Math.min(320, api.height),
                            })
                        }
                    />
                    <Action
                        label="Open in a window"
                        icon="popout"
                        onClick={() => containerApi.addPopoutGroup(group)}
                    />
                </>
            )}
            <Action
                label={maximised ? 'Restore' : 'Maximise'}
                icon={maximised ? 'restore' : 'maximise'}
                onClick={() =>
                    maximised ? api.exitMaximized() : api.maximize()
                }
            />
        </div>
    );
}

/**
 * For the first panel in the middle. Without a position it would join the
 * active group, which can be one at the edge.
 */
export const inMiddle = { position: { direction: 'right' } } as const;

/** Empties the layout, edges included. */
export function clearLayout(api: DockviewApi) {
    api.clear();
    for (const position of ['top', 'bottom', 'left', 'right'] as const) {
        if (api.getEdgeGroup(position)) {
            api.removeEdgeGroup(position);
        }
    }
}

function readSaved(key: string): SerializedDockview | null {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

/** Ready-made layouts to pick from, and one that the visitor can save. */
export function LayoutBar(props: {
    api: DockviewApi | undefined;
    layouts: Layout[];
    /** Where the saved layout is kept in local storage. */
    storageKey: string;
}) {
    const { api, layouts, storageKey } = props;
    const [current, setCurrent] = React.useState(layouts[0].name);
    const [saved, setSaved] = React.useState(() => readSaved(storageKey));

    const save = () => {
        const layout = api.toJSON();
        setSaved(layout);
        setCurrent('saved');
        try {
            localStorage.setItem(storageKey, JSON.stringify(layout));
        } catch {
            // It still lasts until the page is closed.
        }
    };

    const load = () => {
        try {
            // Edges that the saved layout doesn't have would stay otherwise.
            clearLayout(api);
            api.fromJSON(saved);
            setCurrent('saved');
        } catch {
            // Saved by an older version of this page.
            localStorage.removeItem(storageKey);
            setSaved(null);
            layouts[0].build(api);
            setCurrent(layouts[0].name);
        }
    };

    return (
        <div className="desk-layouts">
            <span>Layout</span>
            {layouts.map(({ name, build }) => (
                <button
                    key={name}
                    type="button"
                    aria-pressed={current === name}
                    onClick={() => {
                        build(api);
                        setCurrent(name);
                    }}
                >
                    {name}
                </button>
            ))}
            {saved && (
                <button
                    type="button"
                    aria-pressed={current === 'saved'}
                    onClick={load}
                >
                    My layout
                </button>
            )}
            <button type="button" className="desk-save" onClick={save}>
                Save layout
            </button>
            <p>
                Drag any tab to move it. Use <Icon name="float" /> to float a
                group, <Icon name="popout" /> to open it in a window or{' '}
                <Icon name="maximise" /> to maximise it.
            </p>
        </div>
    );
}

/** Popout windows are pages of their own, so tell them which theme is on. */
export function usePopoutTheme(api: DockviewApi | undefined) {
    const { colorMode } = useColorMode();
    // Before the charts inside read their colours.
    React.useLayoutEffect(() => {
        if (!api) {
            return;
        }
        const apply = (popout: Window) => {
            popout.document.documentElement.dataset.theme = colorMode;
        };
        api.getPopouts().forEach((popout) => apply(popout.window));
        const disposable = api.onDidAddPopoutGroup((popout) =>
            apply(popout.window)
        );
        return () => disposable.dispose();
    }, [api, colorMode]);
}
