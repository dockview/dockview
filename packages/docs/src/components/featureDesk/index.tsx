import React from 'react';
import { createPortal } from 'react-dom';
import {
    type AddPanelOptions,
    type DockviewApi,
    DockviewDefaultTab,
    type DockviewHeaderPosition,
    type DockviewPanelApi,
    type IDockviewHeaderActionsProps,
    type IDockviewPanelHeaderProps,
    type IDockviewPanelProps,
    type IDockviewReactProps,
} from 'dockview-react';
import { DeskDock } from '../desk/dock';
import {
    clearLayout,
    groupTabs,
    inMiddle,
    type Layout,
    LayoutBar,
    usePopoutTheme,
} from '../desk/layouts';
import { PlaygroundContext } from '../desk/playground';
import { useThemePicker } from '../desk/themePicker';
import '../desk/desk.scss';
import './featureDesk.scss';

const TIPS = [
    'Drag this tab onto another group, or between two groups.',
    // The first words depend on the device.
    'the tab to pin, group or float it.',
    'Drag the line between two groups to resize them, or double-click it to even them out.',
    'Drag this tab to the edge of the layout to dock it there.',
];

/** Something to try, given where the panel is now. */
function tipFor({ api, containerApi }: IDockviewPanelProps): string {
    const { group } = api;
    const tabGroup = containerApi.getTabGroupForPanel({
        groupId: group.id,
        panelId: api.id,
    });
    if (api.location.type === 'popout') {
        return 'This group is in its own window. Close the window to bring it back.';
    }
    if (api.location.type === 'edge') {
        return 'This group is docked at the edge. Click the pin to hide it, then its tab to peek.';
    }
    if (group.locked) {
        return 'This group is locked, so nothing can be dropped here.';
    }
    if (api.isPinned) {
        return 'This tab is pinned. It stays first and has no close button.';
    }
    if (tabGroup) {
        return `This tab is in ${tabGroup.label}. Click the label to fold the tabs away.`;
    }
    if (api.location.type === 'floating') {
        return 'This group is floating. Drag the bar on top and it snaps to edges.';
    }
    if (group.maximumWidth < Number.MAX_SAFE_INTEGER) {
        return `This group can be ${group.minimumWidth} to ${group.maximumWidth} pixels wide.`;
    }
    const index = Number(api.id.slice('panel-'.length)) % TIPS.length;
    if (index === 1) {
        const touch = window.matchMedia('(pointer: coarse)').matches;
        return `${touch ? 'Hold' : 'Right-click'} ${TIPS[index]}`;
    }
    return TIPS[index];
}

export function EmptyPanel(props: IDockviewPanelProps) {
    const { api, containerApi } = props;
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);

    React.useEffect(() => {
        const disposables = [
            containerApi.onDidLayoutChange(redraw),
            api.onDidDimensionsChange(redraw),
            api.onDidLocationChange(redraw),
            api.onDidGroupChange(redraw),
            api.onDidChangePinned(redraw),
        ];
        return () => disposables.forEach((item) => item.dispose());
    }, [api, containerApi]);

    return (
        <div className="feature-panel">
            <strong>{api.title}</strong>
            <i />
            <i />
            <i />
            <p>{tipFor(props)}</p>
            <span>
                {Math.round(api.width)} × {Math.round(api.height)}
            </span>
        </div>
    );
}

/** How many hidden panels of the "Lazy" layout keep their content. */
const KEPT = 2;

/** The panels that have had content, which itself starts afresh each time. */
const createdBefore = new WeakSet<DockviewPanelApi>();

/** Says when its content was created, and how many panels have theirs. */
function LazyPanel({ api, containerApi }: IDockviewPanelProps) {
    const [created] = React.useState(() => {
        const again = createdBefore.has(api);
        createdBefore.add(api);
        return { again, at: new Date().toLocaleTimeString() };
    });
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);

    React.useEffect(() => {
        const disposables = containerApi.panels.map((panel) =>
            panel.api.onDidContentChange(redraw)
        );
        // For the changes made while this one was being created.
        redraw();
        return () => disposables.forEach((item) => item.dispose());
    }, [containerApi]);

    const lazy = containerApi.panels.filter(
        ({ api: { renderer } }) => renderer === 'lazy'
    );
    const loaded = lazy.filter(({ api }) => api.isContentCreated).length;

    return (
        <div className="feature-panel">
            <strong>{api.title}</strong>
            <i />
            <i />
            <i />
            <p>
                {created.again
                    ? `Created again at ${created.at}, as it was released while hidden.`
                    : `Created at ${created.at}, when the tab was first shown.`}
            </p>
            <p>
                Click through the tabs. A filled dot means that the panel's
                content exists. Only the last {KEPT} hidden panels keep theirs.
            </p>
            <span>
                {loaded} of {lazy.length} panels have content
            </span>
        </div>
    );
}

const components = { empty: EmptyPanel, lazy: LazyPanel };

/** Has a dot in the "Lazy" layout, filled while the panel's content exists. */
function FeatureTab(props: IDockviewPanelHeaderProps) {
    const { api } = props;
    const [created, setCreated] = React.useState(api.isContentCreated);

    React.useEffect(() => {
        setCreated(api.isContentCreated);
        const disposable = api.onDidContentChange(({ isCreated }) =>
            setCreated(isCreated)
        );
        return () => disposable.dispose();
    }, [api]);

    if (api.renderer !== 'lazy') {
        return <DockviewDefaultTab {...props} />;
    }
    return (
        <div
            className="feature-tab"
            title={created ? 'Content created' : 'No content yet'}
        >
            <i className={created ? 'feature-tab-created' : undefined} />
            <DockviewDefaultTab {...props} />
        </div>
    );
}

const idOf = (number: number) => `panel-${number}`;

const add = (
    api: DockviewApi,
    number: number,
    options?: Partial<AddPanelOptions>
) =>
    api.addPanel({
        id: idOf(number),
        component: 'empty',
        title: `Panel ${number}`,
        params: { closable: true },
        ...options,
    } as AddPanelOptions);

/** Adds panels as tabs beside one that is already there. */
function addTabs(api: DockviewApi, beside: number, numbers: number[]) {
    for (const number of numbers) {
        add(api, number, {
            position: { referencePanel: idOf(beside) },
            inactive: true,
        });
    }
}

const LAYOUTS: Layout[] = [
    {
        name: 'Everything',
        build: (api) => {
            clearLayout(api);
            api.addEdgeGroup('left', { id: 'left', initialSize: 200 });
            api.addEdgeGroup('right', {
                id: 'right',
                initialSize: 220,
                collapsed: true,
            });
            api.addEdgeGroup('bottom', { id: 'bottom', initialSize: 170 });
            add(api, 1, { position: { referenceGroup: 'left' } });
            addTabs(api, 1, [2]);
            add(api, 3, { position: { referenceGroup: 'right' } });
            addTabs(api, 3, [4]);
            add(api, 5, { position: { referenceGroup: 'bottom' } });
            addTabs(api, 5, [6]);

            add(api, 7, inMiddle);
            addTabs(api, 7, [8, 9, 10, 11]);
            api.getPanel(idOf(8)).api.setPinned(true);
            groupTabs(api, 'Group A', 'blue', [idOf(9), idOf(10)]);

            add(api, 12, {
                position: { referencePanel: idOf(7), direction: 'right' },
                initialWidth: 440,
            });
            addTabs(api, 12, [13]);
            groupTabs(api, 'Group B', 'green', [idOf(13)]);
            add(api, 14, {
                position: { referencePanel: idOf(12), direction: 'below' },
                initialHeight: 170,
            }).group.locked = 'no-drop-target';

            add(api, 15, {
                floating: { x: 24, y: 152, width: 540, height: 234 },
            });
            // A floating window can be split up too.
            add(api, 16, {
                position: { referencePanel: idOf(15), direction: 'right' },
            });
            api.getPanel(idOf(7)).api.setActive();
        },
    },
    {
        name: 'Tabs',
        build: (api) => {
            clearLayout(api);
            add(api, 1);
            addTabs(api, 1, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
            api.getPanel(idOf(1)).api.setPinned(true);
            api.getPanel(idOf(2)).api.setPinned(true);
            groupTabs(api, 'Group A', 'blue', [idOf(4), idOf(5)]);
            groupTabs(api, 'Group B', 'green', [idOf(7), idOf(8), idOf(9)]);
            const others = [
                [16, 17, 'left', undefined],
                [18, 19, 'bottom', 16],
                [20, 21, 'right', 18],
            ] as const;
            for (const [first, second, position, beside] of others) {
                add(api, first, {
                    position: beside
                        ? { referencePanel: idOf(beside), direction: 'right' }
                        : { referencePanel: idOf(1), direction: 'below' },
                }).group.api.setHeaderPosition(position);
                addTabs(api, first, [second]);
            }
            api.getPanel(idOf(1)).api.setActive();
        },
    },
    {
        name: 'Splits',
        build: (api) => {
            clearLayout(api);
            const beside = (
                number: number,
                direction: 'right' | 'below'
            ): Partial<AddPanelOptions> => ({
                position: { referencePanel: idOf(number), direction },
            });
            add(api, 1);
            add(api, 2, beside(1, 'right'));
            add(api, 3, {
                ...beside(2, 'right'),
                initialWidth: 240,
                minimumWidth: 160,
                maximumWidth: 300,
            });
            add(api, 4, beside(1, 'below'));
            add(api, 5, beside(2, 'below'));
            add(api, 6, beside(5, 'below'));
            add(api, 7, beside(4, 'right'));
            add(api, 8, beside(3, 'below'));
        },
    },
    {
        name: 'Floating',
        build: (api) => {
            clearLayout(api);
            add(api, 1);
            add(api, 2, {
                position: { referencePanel: idOf(1), direction: 'right' },
            });
            const width = 280;
            const height = 214;
            add(api, 3, { floating: { x: 60, y: 70, width, height } });
            add(api, 4, { floating: { x: 380, y: 130, width: 330, height } });
            addTabs(api, 4, [5]);
            add(api, 6, {
                floating: {
                    position: { top: 340, right: 34 },
                    width: 540,
                    height: 234,
                },
            });
            add(api, 7, {
                position: { referencePanel: idOf(6), direction: 'right' },
            });
            add(api, 8, { floating: { x: 130, y: 340, width, height } });
        },
    },
    {
        name: 'Lazy',
        build: (api) => {
            clearLayout(api);
            const lazy = { component: 'lazy', renderer: 'lazy' } as const;
            for (const first of [1, 5]) {
                add(api, first, {
                    ...lazy,
                    position:
                        first === 1
                            ? undefined
                            : {
                                  referencePanel: idOf(1),
                                  direction: 'right',
                              },
                });
                for (let number = first + 1; number < first + 4; number++) {
                    add(api, number, {
                        ...lazy,
                        position: { referencePanel: idOf(first) },
                        inactive: true,
                    });
                }
            }
            api.getPanel(idOf(1)).api.setActive();
        },
    },
];

/** A button after the tabs that adds another. */
function AddTab({ containerApi, group }: IDockviewHeaderActionsProps) {
    return (
        <div className="desk-actions">
            <button
                type="button"
                aria-label="Add a panel"
                title="Add a panel"
                onClick={() => {
                    const taken = containerApi.panels.map(({ id }) =>
                        Number(id.slice('panel-'.length))
                    );
                    add(containerApi, Math.max(0, ...taken) + 1, {
                        position: { referenceGroup: group },
                    });
                }}
            >
                <svg viewBox="0 0 14 13" aria-hidden="true">
                    <path d="M7 2v9M2.500 6.500h9" />
                </svg>
            </button>
        </div>
    );
}

function Choice<T extends string>(props: {
    label: string;
    value: T;
    options: Record<T, string>;
    disabled?: boolean;
    onChange: (value: T) => void;
}) {
    return (
        <label className="desk-choice">
            {props.label}
            <select
                value={props.value}
                disabled={props.disabled}
                onChange={(event) => props.onChange(event.target.value as T)}
            >
                {Object.entries<string>(props.options).map(([value, name]) => (
                    <option key={value} value={value}>
                        {name}
                    </option>
                ))}
            </select>
        </label>
    );
}

/** Which side the tabs are on, in the group that was used last. */
function TabSide({ api }: { api: DockviewApi | undefined }) {
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);

    React.useEffect(() => {
        const disposables = [
            api?.onDidActiveGroupChange(redraw),
            api?.onDidLayoutChange(redraw),
        ];
        return () => disposables.forEach((item) => item?.dispose());
    }, [api]);

    const group = api?.activeGroup;
    return (
        <Choice<DockviewHeaderPosition>
            label="Active group's tabs"
            value={group?.api.getHeaderPosition() ?? 'top'}
            options={{
                top: 'Top',
                bottom: 'Bottom',
                left: 'Left',
                right: 'Right',
            }}
            // Dockview places the tabs of groups at the edge.
            disabled={!group || group.api.location.type === 'edge'}
            onChange={(position) => {
                group.api.setHeaderPosition(position);
                redraw();
            }}
        />
    );
}

/**
 * The fourth live layout on the landing page: empty panels in Dockview's own
 * themes and tabs, for trying the features on their own.
 */
export default function FeatureDesk() {
    const [api, setApi] = React.useState<DockviewApi>();
    const [overflow, setOverflow] = React.useState<'dropdown' | 'wrap'>(
        'dropdown'
    );
    const [pinned, setPinned] = React.useState<'inline' | 'separate-row'>(
        'inline'
    );
    const [locked, setLocked] = React.useState(false);
    const { theme, picker } = useThemePicker();
    usePopoutTheme(api);

    const options = React.useMemo<Partial<IDockviewReactProps>>(
        () => ({
            theme: {
                ...theme,
                className: `${theme.className} desk feature-dock`,
            },
            defaultTabComponent: FeatureTab,
            lazyRendering: { maxCached: KEPT },
            leftHeaderActionsComponent: AddTab,
            dockToEdgeGroups: true,
            // The other layouts save room by using the tab bar for this.
            floatingGroupDragHandle: 'titlebar',
            overflow: { mode: overflow, search: true, mru: true },
            pinnedTabs: { enabled: true, mode: pinned },
            smartGuides: {
                snapTargets: { splitters: true },
                snapTogether: true,
            },
            locked,
            disableDnd: locked,
        }),
        [theme, overflow, pinned, locked]
    );

    const playground = React.useContext(PlaygroundContext);
    const settings = (
        <>
            {picker}
            <TabSide api={api} />
            <Choice<typeof overflow>
                label="Tabs that don't fit"
                value={overflow}
                options={{ dropdown: 'In a menu', wrap: 'On more rows' }}
                onChange={setOverflow}
            />
            <Choice<typeof pinned>
                label="Pinned tabs"
                value={pinned}
                options={{
                    inline: 'With the others',
                    'separate-row': 'On their own row',
                }}
                onChange={setPinned}
            />
            <label className="desk-choice">
                <input
                    type="checkbox"
                    checked={locked}
                    onChange={(event) => setLocked(event.target.checked)}
                />
                Lock dividers and tab dragging
            </label>
        </>
    );

    return (
        <div
            className="desk desk-frame feature-desk"
            role="region"
            aria-label="Example layout of empty panels. Drag a tab to rearrange it."
        >
            <LayoutBar
                api={api}
                layouts={LAYOUTS}
                storageKey="dockview-landing-features"
            />
            {playground ? (
                playground.slot && createPortal(settings, playground.slot)
            ) : (
                <div className="desk-bar">{settings}</div>
            )}
            <DeskDock
                name="feature-desk"
                components={components}
                layouts={LAYOUTS}
                options={options}
                onOverflowMode={setOverflow}
                onReady={setApi}
            />
        </div>
    );
}
