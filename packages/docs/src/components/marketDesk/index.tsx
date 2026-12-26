import React from 'react';
import { type DockviewApi, DockviewReact } from 'dockview-react';
import { DeskTab, deskTheme } from '../desk/theme';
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

function buildLayout(api: DockviewApi) {
    api.clear();
    const add = (
        id: keyof typeof components,
        title: string,
        options?: object
    ) => api.addPanel({ id, component: id, title, ...options });

    add('chart', 'Chart');
    add('form', 'Order form', {
        position: { referencePanel: 'chart', direction: 'right' },
        initialWidth: 264,
    });
    add('orders', 'Orders', {
        position: { referencePanel: 'chart', direction: 'below' },
        initialHeight: 150,
    });
    add('book', 'Order book', {
        position: { referencePanel: 'chart', direction: 'right' },
        initialWidth: 252,
    });
    add('markets', 'Markets', {
        position: { referencePanel: 'form', direction: 'below' },
        initialHeight: 248,
    });
    // Tabs behind the first panel in their group.
    add('depth', 'Depth', {
        position: { referencePanel: 'chart' },
        inactive: true,
    });
    add('trades', 'Trades', {
        position: { referencePanel: 'book' },
        inactive: true,
    });
    add('balances', 'Balances', {
        position: { referencePanel: 'orders' },
        inactive: true,
    });
}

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

function MarketBar({ onReset }: { onReset: () => void }) {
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
            <button type="button" className="desk-reset" onClick={onReset}>
                Reset layout
            </button>
        </div>
    );
}

/**
 * The live layout on the landing page: a small trading desk made with the free
 * Dockview package. Shows made-up data until the visitor asks for live prices.
 */
export default function MarketDesk({ active }: { active: boolean }) {
    const [store] = React.useState(() => new DeskStore());
    const api = React.useRef<DockviewApi>(null);
    const root = React.useRef<HTMLDivElement>(null);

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
                visible &&
                    activeRef.current &&
                    !dragging &&
                    !document.hidden &&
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
                className="desk market-desk"
                role="region"
                aria-label="Example trading layout. Drag a tab to rearrange it."
            >
                <MarketBar onReset={() => api.current && buildLayout(api.current)} />
                <div className="desk-dock">
                    <DockviewReact
                        theme={deskTheme}
                        components={components}
                        defaultTabComponent={DeskTab}
                        onReady={(event) => {
                            api.current = event.api;
                            buildLayout(event.api);
                        }}
                    />
                </div>
            </div>
        </DeskContext.Provider>
    );
}
