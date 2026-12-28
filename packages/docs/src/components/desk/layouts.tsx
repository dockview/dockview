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
    maximise:
        'M1.500 5V1.500H5M9 1.500h3.500V5M12.500 8v3.500H9M5 11.500H1.500V8',
    restore:
        'M5 1.500V5H1.500M12.500 5H9V1.500M9 11.500V8h3.500M1.500 8H5v3.500',
    undo: 'M4.500 1.500 1.500 4.500l3 3M1.500 4.500H9a3.300 3.300 0 0 1 0 6.600H5',
    redo: 'M9.500 1.500l3 3-3 3M12.500 4.500H5a3.300 3.300 0 0 0 0 6.600h4',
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
    disabled?: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            disabled={props.disabled}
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
        ];
        return () => disposables.forEach((item) => item.dispose());
    }, [api, containerApi]);

    // Dockview gives these a pin button of their own.
    if (location?.type === 'edge') {
        return null;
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

/** Puts tabs of the same group together under a coloured label. */
export function groupTabs(
    api: DockviewApi,
    label: string,
    color: string,
    panelIds: string[]
) {
    const groupId = api.getPanel(panelIds[0]).group.id;
    const { id } = api.createTabGroup({ groupId, label, color });
    for (const panelId of panelIds) {
        api.addPanelToTabGroup({ groupId, tabGroupId: id, panelId });
    }
}

/** Empties the layout, edges included. */
export function clearLayout(api: DockviewApi) {
    api.clear();
    for (const position of ['top', 'bottom', 'left', 'right'] as const) {
        if (api.getEdgeGroup(position)) {
            api.removeEdgeGroup(position);
        }
    }
}

function UndoRedo({ api }: { api: DockviewApi | undefined }) {
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);

    React.useEffect(() => {
        const disposable = api?.onDidChangeHistory(redraw);
        return () => disposable?.dispose();
    }, [api]);

    return (
        <div className="desk-actions">
            <Action
                label="Undo"
                icon="undo"
                disabled={!api?.canUndo}
                onClick={() => api.undo()}
            />
            <Action
                label="Redo"
                icon="redo"
                disabled={!api?.canRedo}
                onClick={() => api.redo()}
            />
        </div>
    );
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
    /** The layout on show, for a page that also changes it by itself. */
    shown?: string;
}) {
    const { api, layouts, storageKey, shown } = props;
    const [current, setCurrent] = React.useState(shown ?? layouts[0].name);
    React.useEffect(() => {
        if (shown) {
            setCurrent(shown);
        }
    }, [shown]);
    const [saved, setSaved] = React.useState(() => readSaved(storageKey));

    // A change of layout starts the undo history again.
    const show = (name: string, build: Layout['build']) => {
        build(api);
        api.clearHistory();
        setCurrent(name);
    };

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
            show('saved', () => {
                // `fromJSON` leaves edges that the app has added in place.
                clearLayout(api);
                api.fromJSON(saved);
            });
        } catch {
            // Saved by an older version of this page.
            localStorage.removeItem(storageKey);
            setSaved(null);
            show(layouts[0].name, layouts[0].build);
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
                    onClick={() => show(name, build)}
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
            <UndoRedo api={api} />
            <p>Drag any tab to move it. Right-click one for more.</p>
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
