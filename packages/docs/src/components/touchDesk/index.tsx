import React from 'react';
import {
    type AddPanelOptions,
    type DockviewApi,
    DockviewDefaultTab,
    type IDockviewHeaderActionsProps,
    type IDockviewPanelHeaderProps,
    type IDockviewReactProps,
} from 'dockview-react';
import { DeskDock } from '../desk/dock';
import {
    clearLayout,
    groupTabs,
    type Layout,
    LayoutBar,
} from '../desk/layouts';
import { useThemePicker } from '../desk/themePicker';
import { EmptyPanel } from '../featureDesk';
import { ChartPanel, DepthPanel } from '../marketDesk/chart';
import { format, MARKETS } from '../marketDesk/markets';
import {
    BookPanel,
    MarketsPanel,
    OrderFormPanel,
    OrdersPanel,
    TradesPanel,
} from '../marketDesk/panels';
import { DeskContext, DeskStore, useDesk } from '../marketDesk/store';
import {
    ChecklistPanel,
    DetailPanel,
    IssuesPanel,
    NotesPanel,
    PlanPanel,
    SiteBar,
    SiteProvider,
} from './site';
import '../desk/desk.scss';
import '../marketDesk/marketDesk.scss';
import './touchDesk.scss';

interface Example {
    className: string;
    components: IDockviewReactProps['components'];
    titles: Record<string, string>;
    /** Stays in view. */
    main: string;
    /** Under it, or beside it when there is room. */
    support: string[];
    tabGroup: { label: string; color: string; panels: string[] };
    /** Floats over the main panel in one of the layouts. */
    float: { panel: string; width: number; height: number };
    /** How much of an upright phone the supporting panels take. */
    share: number;
    /** Tablets have room for a second group of supporting panels. */
    second: string[];
}

const SITE: Example = {
    className: 'site-desk',
    components: {
        plan: PlanPanel,
        issues: IssuesPanel,
        checklist: ChecklistPanel,
        notes: NotesPanel,
        detail: DetailPanel,
    },
    titles: {
        plan: 'Plan',
        issues: 'Issues',
        checklist: 'Checks',
        notes: 'Notes',
        detail: 'Detail',
    },
    main: 'plan',
    support: ['issues', 'checklist', 'notes', 'detail'],
    tabGroup: { label: 'Files', color: 'orange', panels: ['notes', 'detail'] },
    float: { panel: 'detail', width: 268, height: 226 },
    share: 0.5,
    second: ['checklist', 'notes', 'detail'],
};

const TRADING: Example = {
    className: 'market-desk',
    components: {
        chart: ChartPanel,
        depth: DepthPanel,
        book: BookPanel,
        trades: TradesPanel,
        form: OrderFormPanel,
        orders: OrdersPanel,
        markets: MarketsPanel,
    },
    titles: {
        chart: 'Chart',
        depth: 'Depth',
        book: 'Book',
        trades: 'Trades',
        form: 'Order',
        orders: 'Orders',
        markets: 'Markets',
    },
    main: 'chart',
    support: ['form', 'markets', 'book', 'trades'],
    tabGroup: { label: 'Prices', color: 'blue', panels: ['book', 'trades'] },
    float: { panel: 'form', width: 236, height: 350 },
    share: 0.63,
    second: ['book', 'trades'],
};

const FEATURES: Example = {
    className: 'feature-touch',
    components: Object.fromEntries(
        [1, 2, 3, 4, 5].map((number) => [`panel-${number}`, EmptyPanel])
    ),
    titles: Object.fromEntries(
        [1, 2, 3, 4, 5].map((number) => [`panel-${number}`, `Panel ${number}`])
    ),
    main: 'panel-1',
    support: ['panel-2', 'panel-3', 'panel-4', 'panel-5'],
    tabGroup: {
        label: 'Group A',
        color: 'blue',
        panels: ['panel-4', 'panel-5'],
    },
    float: { panel: 'panel-3', width: 250, height: 210 },
    share: 0.5,
    second: ['panel-4', 'panel-5'],
};

const isWide = (api: DockviewApi) => api.width > api.height;

function layoutsFor(example: Example, tablet: boolean): Layout[] {
    const { main, support, titles, tabGroup, float, share, second } = example;
    const add = (
        api: DockviewApi,
        id: string,
        options: Partial<AddPanelOptions> = {}
    ) =>
        api.addPanel({
            id,
            component: id,
            title: titles[id],
            ...options,
        } as AddPanelOptions);
    const together = (api: DockviewApi, ids: string[]) => {
        const panels = tabGroup.panels.filter((id) => ids.includes(id));
        if (panels.length > 1) {
            groupTabs(api, tabGroup.label, tabGroup.color, panels);
        }
    };
    /** Beside the main panel when the screen is wider than it is tall. */
    const split = (api: DockviewApi, ids: string[]) => {
        const wide = isWide(api);
        const stack = (panels: string[], options: Partial<AddPanelOptions>) => {
            const [first, ...rest] = panels;
            add(api, first, options);
            for (const id of rest) {
                add(api, id, {
                    position: { referencePanel: first },
                    inactive: true,
                });
            }
            together(api, panels);
        };
        const others = tablet ? ids.filter((id) => second.includes(id)) : [];
        const nearest = ids.filter((id) => !others.includes(id));
        add(api, main);
        stack(nearest, {
            position: {
                referencePanel: main,
                direction: wide ? 'right' : 'below',
            },
            ...(wide
                ? { initialWidth: Math.min(400, api.width * 0.42) }
                : {
                      initialHeight: Math.round(
                          api.height * (tablet ? 0.5 : share)
                      ),
                  }),
        } as Partial<AddPanelOptions>);
        if (others.length > 0) {
            stack(others, {
                position: {
                    referencePanel: nearest[0],
                    direction: wide ? 'below' : 'right',
                },
            });
        }
        api.getPanel(main).api.setActive();
    };
    return [
        {
            name: 'Split',
            build: (api) => {
                clearLayout(api);
                split(api, support);
            },
        },
        {
            name: 'Full',
            build: (api) => {
                clearLayout(api);
                const wide = isWide(api);
                api.addEdgeGroup(wide ? 'right' : 'bottom', {
                    id: 'support',
                    initialSize: wide ? 360 : Math.round(api.height * 0.5),
                    collapsedSize: 44,
                    collapsed: true,
                });
                for (const id of support) {
                    add(api, id, {
                        position: { referenceGroup: 'support' },
                        inactive: id !== support[0],
                    });
                }
                together(api, support);
                add(api, main, { position: { direction: 'left' } });
            },
        },
        {
            name: 'Float',
            build: (api) => {
                clearLayout(api);
                split(
                    api,
                    support.filter((id) => id !== float.panel)
                );
                add(api, float.panel, {
                    floating: {
                        width: float.width,
                        height: float.height,
                        position: isWide(api)
                            ? { bottom: 16, left: 16 }
                            : { bottom: 12, right: 12 },
                    },
                });
            },
        },
    ];
}

const ICONS = {
    float: 'M1.5 1.5h7v5h-7zM5.5 8.500v2h7v-5h-2',
    dock: 'M1.5 1.5h11v10h-11zM1.500 7h11',
    maximise:
        'M1.500 5V1.500H5M9 1.500h3.500V5M12.500 8v3.500H9M5 11.500H1.500V8',
    restore:
        'M5 1.500V5H1.500M12.500 5H9V1.500M9 11.500V8h3.500M1.500 8H5v3.500',
};

/** No "new window" here, as phones have no use for one. */
function TouchActions({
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
    if (location?.type === 'edge') {
        return null;
    }
    const button = (
        label: string,
        icon: keyof typeof ICONS,
        onClick: () => void
    ) => (
        <button type="button" aria-label={label} onClick={onClick}>
            <svg viewBox="0 0 14 13" aria-hidden="true">
                <path d={ICONS[icon]} />
            </svg>
        </button>
    );
    return (
        <div className="desk-actions">
            {location?.type === 'floating'
                ? button('Dock', 'dock', () =>
                      api.moveTo({ position: 'bottom' })
                  )
                : api.isMaximized()
                  ? button('Restore', 'restore', () => api.exitMaximized())
                  : button('Maximise', 'maximise', () => api.maximize())}
        </div>
    );
}

const OPTIONS: Partial<IDockviewReactProps> = {
    rightHeaderActionsComponent: TouchActions,
    floatingGroupDragHandle: 'titlebar',
};

function MarketBar() {
    const { markets, selected } = useDesk();
    const market = markets[selected];
    const change = market.last - market.open;
    return (
        <div className="desk-bar">
            <strong>{selected}/USD</strong>
            <b className={`desk-last ${market.direction > 0 ? 'up' : 'down'}`}>
                {format(market.last, MARKETS[selected].priceDigits)}
            </b>
            <span className={`desk-note ${change < 0 ? 'down' : 'up'}`}>
                {change < 0 ? '−' : '+'}
                {format(Math.abs(change / market.open) * 100, 2)}% today
            </span>
        </div>
    );
}

/** Goes by the shorter side, so it stays the same when the device is turned. */
const isTablet = () => Math.min(window.innerWidth, window.innerHeight) >= 600;

/** Sideways, a phone is too low to split. */
const firstLayout = (tablet: boolean) =>
    !tablet && window.innerWidth > window.innerHeight ? 'Full' : 'Split';

/** Picks the layout again when the device is turned. */
function useTurn(root: React.RefObject<HTMLElement>, onTurn: () => void) {
    const callback = React.useRef(onTurn);
    callback.current = onTurn;
    React.useEffect(() => {
        let last = {
            width: window.innerWidth,
            wide: window.innerWidth > window.innerHeight,
        };
        let frame = 0;
        const observer = new ResizeObserver(() => {
            const width = window.innerWidth;
            const wide = width > window.innerHeight;
            // The keyboard only changes the height, and is not a turn.
            if (width === last.width) {
                return;
            }
            const turned = wide !== last.wide;
            last = { width, wide };
            if (turned) {
                cancelAnimationFrame(frame);
                // Once Dockview has the new size
                frame = requestAnimationFrame(() => {
                    frame = requestAnimationFrame(() => callback.current());
                });
            }
        });
        observer.observe(root.current);
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [root]);
}

function Desk(props: {
    example: Example;
    bar: React.ReactNode;
    options?: Partial<IDockviewReactProps>;
}) {
    const { example, bar } = props;
    const root = React.useRef<HTMLDivElement>(null);
    const [api, setApi] = React.useState<DockviewApi>();
    const [tablet] = React.useState(isTablet);
    const [initial] = React.useState(() => firstLayout(tablet));
    const [shown, setShown] = React.useState(initial);
    // The ready-made layout on show, until the visitor loads their own.
    const built = React.useRef<string | null>(null);
    const [layouts] = React.useState(() =>
        layoutsFor(example, tablet).map((layout) => ({
            ...layout,
            build: (target: DockviewApi) => {
                layout.build(target);
                built.current = layout.name;
                setShown(layout.name);
            },
        }))
    );
    // A finger hides the squares of the compass on a phone. Without it, a tab
    // can be dropped anywhere on a panel.
    const options = { ...OPTIONS, dndCompass: tablet, ...props.options };

    React.useEffect(() => {
        const disposable = api?.onDidLayoutFromJSON(() => {
            built.current = null;
        });
        return () => disposable?.dispose();
    }, [api]);

    useTurn(root, () => {
        // Leave it alone once the visitor has moved something.
        if (!api || !built.current || api.canUndo) {
            return;
        }
        const active = api.activePanel?.id;
        const onShow = api.groups
            .filter(({ api: { location } }) => location.type === 'grid')
            .map(({ activePanel }) => activePanel?.id)
            .filter((id) => id !== active);
        const name =
            !tablet && built.current !== 'Float'
                ? firstLayout(tablet)
                : built.current;
        layouts.find((layout) => layout.name === name).build(api);
        for (const id of [...onShow, active]) {
            const panel = id && api.getPanel(id);
            if (panel && panel.api.location.type !== 'edge') {
                panel.api.setActive();
            }
        }
        api.clearHistory();
    });

    return (
        <div
            ref={root}
            className={`desk desk-frame touch-desk ${example.className}`}
        >
            {bar}
            <DeskDock
                name={`${example.className} touch-desk`}
                components={example.components}
                layouts={layouts}
                initial={initial}
                options={options}
                onReady={setApi}
            />
            <LayoutBar
                api={api}
                layouts={layouts}
                shown={shown}
                storageKey={`dockview-touch-${example.className}`}
            />
        </div>
    );
}

export function SiteDesk() {
    return (
        <SiteProvider>
            <Desk example={SITE} bar={<SiteBar />} />
        </SiteProvider>
    );
}

/** Without a close button, so that more tabs fit. */
const PlainTab = (props: IDockviewPanelHeaderProps) => (
    <DockviewDefaultTab {...props} hideClose />
);

/** Empty panels in Dockview's own themes and tabs. */
export function TouchFeatureDesk() {
    const { theme, picker } = useThemePicker();
    const options = React.useMemo<Partial<IDockviewReactProps>>(
        () => ({
            theme: {
                ...theme,
                className: `${theme.className} desk feature-dock touch-dock`,
            },
            defaultTabComponent: PlainTab,
        }),
        [theme]
    );
    return (
        <Desk
            example={FEATURES}
            bar={<div className="desk-bar">{picker}</div>}
            options={options}
        />
    );
}

export function TouchMarketDesk() {
    const [store] = React.useState(() => new DeskStore());
    React.useEffect(() => {
        store.setRunning(true);
        return () => store.dispose();
    }, [store]);
    return (
        <DeskContext.Provider value={store}>
            <Desk example={TRADING} bar={<MarketBar />} />
        </DeskContext.Provider>
    );
}
