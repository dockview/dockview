import { createContext, useContext, useSyncExternalStore } from 'react';
import { openLiveFeed } from './liveFeed';
import {
    type Interval,
    MARKETS,
    type MarketId,
    type Markets,
    type Side,
    type Trade,
} from './markets';
import { createSampleMarkets, runSampleFeed } from './sampleFeed';

export interface Order {
    id: number;
    market: MarketId;
    type: 'Limit' | 'Market';
    side: Side;
    price: number;
    size: number;
    time: number;
    filled: boolean;
}

export type Source = 'sample' | 'connecting' | 'live';

export interface DeskState {
    markets: Markets;
    selected: MarketId;
    /** Candle length on the chart. */
    interval: Interval;
    source: Source;
    /** The last attempt at live data failed. */
    failed: boolean;
    orders: Order[];
    balances: Record<MarketId | 'USD', number>;
    /** A price clicked in the order book, for the order form to pick up. */
    picked: { price: number } | null;
}

const DAY = 24 * 60 * 60_000;
/** Redraw at most this often, however fast trades arrive. */
const FRAME = 120;
let nextOrderId = 1;

export class DeskStore {
    state: DeskState;
    private readonly listeners = new Set<() => void>();
    private readonly sample = createSampleMarkets();
    private stopSample: (() => void) | undefined;
    private live: ReturnType<typeof openLiveFeed> | undefined;
    private running = false;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor() {
        this.state = {
            markets: this.sample,
            selected: 'BTC',
            interval: 60,
            source: 'sample',
            failed: false,
            picked: null,
            ...startingAccount(this.sample),
        };
    }

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    getState = () => this.state;

    /** Off while the desk is out of sight, so it costs nothing. */
    setRunning(running: boolean) {
        if (running === this.running) {
            return;
        }
        this.running = running;
        if (running) {
            if (this.state.source !== 'live') {
                this.startSample();
            }
            this.changed();
        } else {
            this.stopSample?.();
            this.stopSample = undefined;
        }
    }

    select(selected: MarketId) {
        if (selected === this.state.selected) {
            return;
        }
        this.live?.watch(selected, this.state.interval);
        this.set({ selected, picked: null });
    }

    setInterval(interval: Interval) {
        if (interval !== this.state.interval) {
            this.live?.watch(this.state.selected, interval);
            this.set({ interval });
        }
    }

    pick(price: number) {
        this.set({ picked: { price } });
    }

    goLive() {
        if (this.live) {
            return;
        }
        this.set({ source: 'connecting', failed: false });
        const { selected: id, interval } = this.state;
        this.live = openLiveFeed({ id, interval }, {
            onReady: (markets) => {
                this.stopSample?.();
                this.stopSample = undefined;
                // Sample orders make no sense at live prices, so start again.
                this.set({
                    source: 'live',
                    markets,
                    picked: null,
                    ...startingAccount(markets),
                });
            },
            onChange: () => this.changed(),
            onTrade: (id, trade) => this.fill(id, trade),
            onLost: () => this.goSample(true),
        });
    }

    goSample(failed = false) {
        const wasLive = this.state.source === 'live';
        this.live?.close();
        this.live = undefined;
        this.set({
            source: 'sample',
            failed,
            markets: this.sample,
            ...(wasLive && { picked: null, ...startingAccount(this.sample) }),
        });
        if (this.running) {
            this.startSample();
        }
    }

    place(order: Pick<Order, 'type' | 'side' | 'price' | 'size'>) {
        const id = this.state.selected;
        const { bids, asks } = this.state.markets[id];
        const best = order.side === 'buy' ? asks[0]?.[0] : bids[0]?.[0];
        const crosses =
            best !== undefined &&
            (order.side === 'buy' ? order.price >= best : order.price <= best);
        const placed: Order = {
            ...order,
            id: nextOrderId++,
            market: id,
            time: Date.now(),
            filled: false,
        };
        this.set({ orders: [placed, ...this.state.orders].slice(0, 20) });
        if (order.type === 'Market' || crosses) {
            this.settle(placed, best ?? order.price);
        }
    }

    cancel(id: number) {
        this.set({ orders: this.state.orders.filter((o) => o.id !== id) });
    }

    dispose() {
        this.stopSample?.();
        this.live?.close();
        clearTimeout(this.timer);
        this.listeners.clear();
    }

    private startSample() {
        this.stopSample ??= runSampleFeed(this.sample, (id, trade) => {
            this.fill(id, trade);
            this.changed();
        });
    }

    private fill(id: MarketId, trade: Trade) {
        for (const order of this.state.orders) {
            if (order.filled || order.market !== id) {
                continue;
            }
            const reached =
                order.side === 'buy'
                    ? trade.price < order.price
                    : trade.price > order.price;
            if (reached) {
                this.settle(order, order.price);
            }
        }
    }

    private settle(order: Order, price: number) {
        const sign = order.side === 'buy' ? 1 : -1;
        const { balances, orders } = this.state;
        this.set({
            orders: orders.map((other) =>
                other.id === order.id ? { ...other, price, filled: true } : other
            ),
            balances: {
                ...balances,
                USD: balances.USD - sign * order.size * price,
                [order.market]: balances[order.market] + sign * order.size,
            },
        });
    }

    private set(change: Partial<DeskState>) {
        this.state = { ...this.state, ...change };
        this.listeners.forEach((listener) => listener());
    }

    /** Market data is updated in place, so publish it as a new state. */
    private changed() {
        if (this.timer === undefined && this.running) {
            this.timer = setTimeout(() => {
                this.timer = undefined;
                this.set({});
            }, FRAME);
        }
    }
}

function startingAccount(markets: Markets): Pick<DeskState, 'orders' | 'balances'> {
    const now = Date.now();
    const at = (id: MarketId, ratio: number) => {
        // People pick round prices.
        const price = markets[id].last * ratio;
        const step = 10 ** (Math.floor(Math.log10(price)) - 2);
        return Number(
            (Math.round(price / step) * step).toFixed(MARKETS[id].priceDigits)
        );
    };
    return {
        orders: [
            {
                id: nextOrderId++,
                market: 'BTC',
                type: 'Limit',
                side: 'buy',
                price: at('BTC', 0.985),
                size: 0.15,
                time: now - 0.07 * DAY,
                filled: false,
            },
            {
                id: nextOrderId++,
                market: 'ETH',
                type: 'Limit',
                side: 'sell',
                price: at('ETH', 1.045),
                size: 2.5,
                time: now - 2.6 * DAY,
                filled: false,
            },
        ],
        balances: {
            USD: 12904.11,
            BTC: 0.21844,
            ETH: 4.07,
            SOL: 0,
            XRP: 1850,
            LTC: 0,
        },
    };
}

export const DeskContext = createContext<DeskStore | null>(null);

export function useStore(): DeskStore {
    const store = useContext(DeskContext);
    if (!store) {
        throw new Error('useStore must be used inside MarketDesk');
    }
    return store;
}

export function useDesk(): DeskState {
    const store = useStore();
    return useSyncExternalStore(store.subscribe, store.getState);
}
