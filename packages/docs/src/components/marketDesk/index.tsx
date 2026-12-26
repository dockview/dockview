import React from 'react';
import {
    type AddPanelOptions,
    type DockviewApi,
    DockviewReact,
} from 'dockview-react';
import {
    clearLayout,
    GroupActions,
    inMiddle,
    type Layout,
    LayoutBar,
    usePopoutTheme,
} from '../desk/layouts';
import { createDeskTheme, DeskTab } from '../desk/theme';
import { ChartPanel, DepthPanel } from './chart';
import { format, MARKETS } from './markets';
import {
    BalancesPanel,
    BookPanel,
    MarketsPanel,
    OrderFormPanel,
    OrdersPanel,
    TradesPanel,
} from './panels';
import { DeskContext, DeskStore, useDesk, useStore } from './store';
import '../desk/desk.scss';
import './marketDesk.scss';

const theme = createDeskTheme('market-desk');

const components = {
    chart: ChartPanel,
    depth: DepthPanel,
    book: BookPanel,
    trades: TradesPanel,
    form: OrderFormPanel,
    markets: MarketsPanel,
    orders: OrdersPanel,
    balances: BalancesPanel,
};

type PanelId = keyof typeof components;

const TITLES: Record<PanelId, string> = {
    chart: 'Chart',
    depth: 'Depth',
    book: 'Order book',
    trades: 'Trades',
    form: 'Order form',
    markets: 'Markets',
    orders: 'Orders',
    balances: 'Balances',
};

const addTo =
    (api: DockviewApi) =>
    (id: PanelId, options?: Partial<AddPanelOptions>) =>
        api.addPanel({
            id,
            component: id,
            title: TITLES[id],
            ...options,
        } as AddPanelOptions);

/** Markets down the left and orders along the bottom. Both can collapse. */
function addEdges(api: DockviewApi, collapsed: boolean) {
    const add = addTo(api);
    api.addEdgeGroup('left', {
        id: 'left',
        initialSize: 296,
        minimumSize: 220,
        collapsed,
    });
    const bottom = api.addEdgeGroup('bottom', {
        id: 'bottom',
        initialSize: 142,
        minimumSize: 100,
        collapsed,
    });
    bottom.setHeaderPosition('top');
    add('markets', { position: { referenceGroup: 'left' } });
    add('orders', { position: { referenceGroup: 'bottom' } });
    add('balances', { position: { referenceGroup: 'bottom' }, inactive: true });
}

const LAYOUTS: Layout[] = [
    {
        name: 'Standard',
        build: (api) => {
            clearLayout(api);
            const add = addTo(api);
            addEdges(api, false);
            add('chart', inMiddle);
            add('book', {
                position: { referencePanel: 'chart', direction: 'right' },
                initialWidth: 252,
            });
            add('depth', { position: { referencePanel: 'chart' }, inactive: true });
            add('trades', { position: { referencePanel: 'book' }, inactive: true });
            add('form', { floating: { x: 14, y: 110, width: 236, height: 312 } });
        },
    },
    {
        name: 'Chart',
        build: (api) => {
            clearLayout(api);
            const add = addTo(api);
            addEdges(api, true);
            add('chart', inMiddle);
            add('depth', {
                position: { referencePanel: 'chart', direction: 'right' },
                initialWidth: 330,
            });
            add('trades', {
                position: { referencePanel: 'depth', direction: 'below' },
            });
            add('book', { position: { referencePanel: 'trades' }, inactive: true });
        },
    },
    {
        name: 'Everything',
        build: (api) => {
            clearLayout(api);
            const add = addTo(api);
            add('chart');
            add('form', {
                position: { referencePanel: 'chart', direction: 'right' },
                initialWidth: 252,
            });
            add('orders', {
                position: { referencePanel: 'chart', direction: 'below' },
                initialHeight: 160,
            });
            add('book', {
                position: { referencePanel: 'chart', direction: 'right' },
                initialWidth: 240,
            });
            add('depth', {
                position: { referencePanel: 'chart', direction: 'below' },
                initialHeight: 130,
            });
            add('trades', {
                position: { referencePanel: 'orders', direction: 'right' },
                initialWidth: 240,
            });
            add('balances', {
                position: { referencePanel: 'orders' },
                inactive: true,
            });
            add('markets', {
                position: { referencePanel: 'form', direction: 'below' },
                initialHeight: 190,
            });
        },
    },
];

function DataSwitch() {
    const store = useStore();
    const { source, failed } = useDesk();
    const on = source !== 'sample';
    const note = {
        sample: failed ? "Couldn't reach Kraken. Sample data" : 'Sample data',
        connecting: 'Connecting…',
        live: 'Prices from Kraken',
    }[source];
    return (
        <>
            <span className="desk-note" role="status">
                {note}
            </span>
            <button
                type="button"
                role="switch"
                aria-checked={on}
                className="desk-switch"
                title="Connects your browser to Kraken's public price feed. Orders stay pretend."
                onClick={() => (on ? store.goSample() : store.goLive())}
            >
                <i />
                Live data
            </button>
        </>
    );
}

function MarketBar() {
    const { markets, selected } = useDesk();
    const market = markets[selected];
    const { priceDigits } = MARKETS[selected];
    const change = market.last - market.open;
    return (
        <div className="desk-bar">
            <strong>{selected}/USD</strong>
            <b className={`desk-last ${market.direction > 0 ? 'up' : 'down'}`}>
                {format(market.last, priceDigits)}
            </b>
            <div>
                24h change
                <b className={change < 0 ? 'down' : 'up'}>
                    {change < 0 ? '−' : '+'}
                    {format(Math.abs(change), priceDigits)} (
                    {format(Math.abs(change / market.open) * 100, 2)}%)
                </b>
            </div>
            <div>
                24h high<b>{format(market.high, priceDigits)}</b>
            </div>
            <div>
                24h low<b>{format(market.low, priceDigits)}</b>
            </div>
            <div className="desk-volume">
                24h volume
                <b>
                    {format(market.volume, market.volume > 10_000 ? 0 : 2)}{' '}
                    {selected}
                </b>
            </div>
            <DataSwitch />
        </div>
    );
}

/**
 * The live layout on the landing page: a small trading desk made with the free
 * Dockview package. Shows made-up data until the visitor asks for live prices.
 */
export default function MarketDesk({ active }: { active: boolean }) {
    const [store] = React.useState(() => new DeskStore());
    const [api, setApi] = React.useState<DockviewApi>();
    const apiRef = React.useRef<DockviewApi>(undefined);
    const root = React.useRef<HTMLDivElement>(null);

    usePopoutTheme(api);

    // Another layout may be showing in its place.
    const activeRef = React.useRef(active);
    const updateRef = React.useRef<() => void>(undefined);
    React.useEffect(() => {
        activeRef.current = active;
        updateRef.current?.();
    }, [active]);

    // Only run while someone can see it and is not dragging, and hold sample prices still for
    // visitors who prefer less motion.
    React.useEffect(() => {
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
        let visible = false;
        let dragging = false;
        const update = () =>
            store.setRunning(
                // A popout window can be in view when this page is not.
                ((visible && activeRef.current && !document.hidden) ||
                    apiRef.current?.getPopouts().length > 0) &&
                    !dragging &&
                    (!calm.matches || store.state.source !== 'sample')
            );
        updateRef.current = update;

        // Panels that redraw under the pointer can make the browser lose the
        // drop. The pointer sends no moves during a drag, so the next one also
        // means that it has ended.
        const onDragStart = () => {
            dragging = true;
            update();
        };
        const onDragEnd = () => {
            if (dragging) {
                dragging = false;
                update();
            }
        };
        const ends = ['dragend', 'drop', 'pointermove'] as const;
        const desk = root.current;
        desk.addEventListener('dragstart', onDragStart);
        for (const type of ends) {
            window.addEventListener(type, onDragEnd, true);
        }
        const observer = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
        });
        observer.observe(desk);
        const unsubscribe = store.subscribe(update);
        document.addEventListener('visibilitychange', update);
        calm.addEventListener('change', update);
        return () => {
            observer.disconnect();
            unsubscribe();
            desk.removeEventListener('dragstart', onDragStart);
            for (const type of ends) {
                window.removeEventListener(type, onDragEnd, true);
            }
            document.removeEventListener('visibilitychange', update);
            calm.removeEventListener('change', update);
            store.dispose();
        };
    }, [store]);

    return (
        <DeskContext.Provider value={store}>
            <div
                ref={root}
                className="desk desk-frame market-desk"
                role="region"
                aria-label="Example trading layout. Drag a tab to rearrange it."
            >
                <LayoutBar
                    api={api}
                    layouts={LAYOUTS}
                    storageKey="dockview-landing-trading"
                />
                <MarketBar />
                <div className="desk-dock">
                    <DockviewReact
                        theme={theme}
                        components={components}
                        defaultTabComponent={DeskTab}
                        rightHeaderActionsComponent={GroupActions}
                        floatingGroupDragHandle="tabbar"
                        onReady={(event) => {
                            apiRef.current = event.api;
                            LAYOUTS[0].build(event.api);
                            setApi(event.api);
                        }}
                    />
                </div>
            </div>
        </DeskContext.Provider>
    );
}
