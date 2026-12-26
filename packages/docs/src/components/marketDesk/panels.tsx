import React from 'react';
import { useDesk, useStore } from './store';
import {
    format,
    lastOf,
    type Level,
    MARKET_IDS,
    type MarketId,
    MARKETS,
    type Side,
} from './markets';

const sideTone = (side: Side) => (side === 'buy' ? 'up' : 'down');
const sideLabel = (side: Side) => (side === 'buy' ? 'Buy' : 'Sell');
const digitsOf = (step: number) =>
    Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));

const ROW = 20;
const GROUPINGS = [1, 5, 10];

/** Adds up the size at each step, rounding away from the middle. */
function groupLevels(levels: Level[], step: number, up: boolean, rows: number) {
    const grouped = new Map<string, number>();
    const digits = digitsOf(step);
    for (const [price, size] of levels) {
        const steps = price / step;
        const rounded = up ? Math.ceil(steps - 1e-6) : Math.floor(steps + 1e-6);
        const key = (rounded * step).toFixed(digits);
        if (!grouped.has(key) && grouped.size === rows) {
            break;
        }
        grouped.set(key, (grouped.get(key) ?? 0) + size);
    }
    let total = 0;
    return [...grouped].map(([price, size]) => ({
        price: Number(price),
        size,
        total: (total += size),
    }));
}

export function BookPanel() {
    const store = useStore();
    const { markets, selected, orders } = useDesk();
    const market = markets[selected];
    const { priceDigits, sizeDigits, bookStep } = MARKETS[selected];
    const [grouping, setGrouping] = React.useState(1);
    const [height, setHeight] = React.useState(0);
    const ladder = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
        const observer = new ResizeObserver(() =>
            setHeight(ladder.current?.clientHeight ?? 0)
        );
        observer.observe(ladder.current);
        return () => observer.disconnect();
    }, []);

    const step = bookStep * grouping;
    const rows = Math.max(1, Math.floor((height - 34) / 2 / ROW));
    const asks = groupLevels(market.asks, step, true, rows);
    const bids = groupLevels(market.bids, step, false, rows);
    const max = Math.max(lastOf(asks)?.total ?? 0, lastOf(bids)?.total ?? 0);
    const spread = (market.asks[0]?.[0] ?? 0) - (market.bids[0]?.[0] ?? 0);

    const renderRow = (
        { price, size, total }: (typeof asks)[number],
        side: Side
    ) => {
        const mine = orders.some(
            (order) =>
                order.market === selected &&
                !order.filled &&
                order.side === side &&
                Math.abs(order.price - price) < step / 2
        );
        return (
            <div
                key={price}
                className={`desk-level ${sideTone(side)}`}
                title={mine ? 'You have an order here' : undefined}
                onClick={() => store.pick(price)}
            >
                <i style={{ width: `${(total / max) * 100}%` }} />
                <span className={sideTone(side)}>
                    {mine && <em />}
                    {format(price, digitsOf(step))}
                </span>
                <span>{format(size, sizeDigits)}</span>
                <span>{format(total, sizeDigits)}</span>
            </div>
        );
    };

    return (
        <div className="desk-panel">
            <div className="desk-level desk-level--head">
                <span>
                    Price
                    <select
                        aria-label="Group prices by"
                        value={grouping}
                        onChange={(event) => setGrouping(Number(event.target.value))}
                    >
                        {GROUPINGS.map((option) => (
                            <option key={option} value={option}>
                                {format(
                                    bookStep * option,
                                    digitsOf(bookStep * option)
                                )}
                            </option>
                        ))}
                    </select>
                </span>
                <span>Size ({selected})</span>
                <span>Total</span>
            </div>
            <div className="desk-ladder" ref={ladder}>
                {asks.map((level) => renderRow(level, 'sell')).reverse()}
                <div className="desk-middle">
                    <b className={market.direction > 0 ? 'up' : 'down'}>
                        {format(market.last, priceDigits)}
                    </b>
                    Spread {format(spread, priceDigits)}
                </div>
                {bids.map((level) => renderRow(level, 'buy'))}
            </div>
        </div>
    );
}

export function TradesPanel() {
    const { markets, selected } = useDesk();
    const { priceDigits, sizeDigits } = MARKETS[selected];
    return (
        <div className="desk-panel">
            <div className="desk-level desk-level--head">
                <span>Price</span>
                <span>Size ({selected})</span>
                <span>Time</span>
            </div>
            <div className="desk-scroll">
                {markets[selected].trades.map((trade) => (
                    <div className="desk-level" key={trade.id}>
                        <span className={sideTone(trade.side)}>
                            {format(trade.price, priceDigits)}
                        </span>
                        <span>{format(trade.size, sizeDigits)}</span>
                        <span className="muted">
                            {new Date(trade.time).toLocaleTimeString('en-GB')}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

const FEE = 0.0025;

export function OrderFormPanel() {
    const store = useStore();
    const { markets, selected, balances, orders, picked, source } = useDesk();
    const market = markets[selected];
    const { priceDigits, sizeDigits } = MARKETS[selected];
    const [side, setSide] = React.useState<Side>('buy');
    const [type, setType] = React.useState<'Limit' | 'Market'>('Limit');
    const [price, setPrice] = React.useState('');
    const [size, setSize] = React.useState('');
    const [share, setShare] = React.useState(0);

    // Start from the best bid whenever the market or the data changes. A live
    // book takes a moment to arrive.
    const hasBook = market.bids.length > 0;
    React.useEffect(() => {
        const best = store.state.markets[selected].bids[0]?.[0];
        setPrice(best === undefined ? '' : best.toFixed(priceDigits));
        setSize('');
        setShare(0);
    }, [store, selected, source, priceDigits, hasBook]);

    React.useEffect(() => {
        if (picked) {
            setType('Limit');
            setPrice(picked.price.toFixed(priceDigits));
        }
    }, [picked, priceDigits]);

    // Open orders already have a claim on the balance.
    const held = orders
        .filter((order) => !order.filled && order.side === side)
        .filter((order) => side === 'buy' || order.market === selected)
        .reduce(
            (sum, order) =>
                sum + (side === 'buy' ? order.price * order.size : order.size),
            0
        );
    const available = Math.max(
        0,
        balances[side === 'buy' ? 'USD' : selected] - held
    );
    const amount = Number(size) || 0;
    const limit = type === 'Market' ? market.last : Number(price) || 0;
    const total = amount * limit;
    const affordable = (side === 'buy' ? total : amount) <= available + 1e-9;

    const onShare = (percent: number) => {
        const most = side === 'buy' ? (limit ? available / limit : 0) : available;
        const digits = Math.max(2, sizeDigits);
        const rounded =
            Math.floor(most * (percent / 100) * 10 ** digits) / 10 ** digits;
        setShare(percent);
        setSize(rounded ? String(rounded) : '');
    };

    const onSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        store.place({ side, type, price: limit, size: amount });
        setSize('');
        setShare(0);
    };

    return (
        <form className="desk-scroll desk-form" onSubmit={onSubmit}>
            <div className="desk-sides">
                {(['buy', 'sell'] as const).map((option) => (
                    <button
                        key={option}
                        type="button"
                        className={sideTone(option)}
                        aria-pressed={side === option}
                        onClick={() => {
                            setSide(option);
                            setSize('');
                            setShare(0);
                        }}
                    >
                        {sideLabel(option)}
                    </button>
                ))}
            </div>
            <div className="desk-types">
                {(['Limit', 'Market'] as const).map((option) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={type === option}
                        onClick={() => setType(option)}
                    >
                        {option}
                    </button>
                ))}
            </div>
            <label>
                Price
                <input
                    inputMode="decimal"
                    disabled={type === 'Market'}
                    value={type === 'Market' ? 'Market' : price}
                    onChange={(event) => setPrice(event.target.value)}
                />
                USD
            </label>
            <label>
                Amount
                <input
                    inputMode="decimal"
                    placeholder="0"
                    value={size}
                    onChange={(event) => {
                        setSize(event.target.value);
                        setShare(0);
                    }}
                />
                {selected}
            </label>
            <div className="desk-shares">
                {[25, 50, 75, 100].map((percent) => (
                    <button
                        key={percent}
                        type="button"
                        aria-pressed={share === percent}
                        onClick={() => onShare(percent)}
                    >
                        {percent}%
                    </button>
                ))}
            </div>
            <dl>
                <dt>Available</dt>
                <dd className={affordable ? undefined : 'down'}>
                    {side === 'buy'
                        ? `${format(available, 2)} USD`
                        : `${format(available, sizeDigits)} ${selected}`}
                </dd>
                <dt>Total</dt>
                <dd>{format(total, 2)} USD</dd>
                <dt>Fee (0.25%)</dt>
                <dd>{format(total * FEE, 2)} USD</dd>
            </dl>
            <button
                type="submit"
                className={`desk-submit ${sideTone(side)}`}
                disabled={!(amount > 0 && limit > 0 && affordable)}
            >
                {sideLabel(side)} {selected}
            </button>
        </form>
    );
}

function volumeLabel(value: number): string {
    if (value >= 1e9) {
        return `${format(value / 1e9, 1)}B`;
    }
    return value >= 1e6
        ? `${format(value / 1e6, 1)}M`
        : `${format(value / 1e3, 0)}K`;
}

export function MarketsPanel() {
    const store = useStore();
    const { markets, selected } = useDesk();
    return (
        <div className="desk-scroll">
            <table>
                <thead>
                    <tr>
                        <th>Market</th>
                        <th>Last</th>
                        <th>24h</th>
                        <th>Volume</th>
                    </tr>
                </thead>
                <tbody>
                    {MARKET_IDS.map((id: MarketId) => {
                        const { last, open, volume } = markets[id];
                        const change = (last / open - 1) * 100;
                        return (
                            <tr
                                key={id}
                                className="desk-pick"
                                aria-selected={id === selected}
                                onClick={() => store.select(id)}
                            >
                                <td>
                                    <button type="button">
                                        {id}
                                        <span className="muted">/USD</span>
                                    </button>
                                </td>
                                <td>{format(last, MARKETS[id].priceDigits)}</td>
                                <td className={change < 0 ? 'down' : 'up'}>
                                    {change < 0 ? '−' : '+'}
                                    {format(Math.abs(change), 2)}%
                                </td>
                                <td className="muted">{volumeLabel(volume * last)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

export function OrdersPanel() {
    const store = useStore();
    const { orders } = useDesk();
    return (
        <div className="desk-scroll">
            <table className="desk-wide">
                <thead>
                    <tr>
                        <th>Placed</th>
                        <th>Market</th>
                        <th>Type</th>
                        <th>Side</th>
                        <th>Price</th>
                        <th>Amount</th>
                        <th>Value (USD)</th>
                        <th>Status</th>
                        <th aria-label="Actions" />
                    </tr>
                </thead>
                <tbody>
                    {orders.map((order) => (
                        <tr key={order.id}>
                            <td className="muted">
                                {new Date(order.time)
                                    .toLocaleString('en-GB', {
                                        day: 'numeric',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    })
                                    .replace(',', '')}
                            </td>
                            <td>{order.market}/USD</td>
                            <td>{order.type}</td>
                            <td className={sideTone(order.side)}>
                                {sideLabel(order.side)}
                            </td>
                            <td>
                                {format(
                                    order.price,
                                    MARKETS[order.market].priceDigits
                                )}
                            </td>
                            <td>{order.size}</td>
                            <td>{format(order.price * order.size, 2)}</td>
                            <td className={order.filled ? undefined : 'muted'}>
                                {order.filled ? 'Filled' : 'Open'}
                            </td>
                            <td>
                                {!order.filled && (
                                    <button
                                        type="button"
                                        className="desk-cancel"
                                        onClick={() => store.cancel(order.id)}
                                    >
                                        Cancel
                                    </button>
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {orders.length === 0 && <p>No orders</p>}
        </div>
    );
}

export function BalancesPanel() {
    const { balances, markets } = useDesk();
    const held = (['USD', ...MARKET_IDS] as const).filter(
        (asset) => balances[asset] > 1e-9
    );
    return (
        <div className="desk-scroll">
            <table className="desk-balances">
                <thead>
                    <tr>
                        <th>Asset</th>
                        <th>Balance</th>
                        <th>Value (USD)</th>
                    </tr>
                </thead>
                <tbody>
                    {held.map((asset) => (
                        <tr key={asset}>
                            <td>{asset}</td>
                            <td>
                                {asset === 'USD'
                                    ? format(balances.USD, 2)
                                    : balances[asset].toLocaleString('en-US', {
                                          maximumFractionDigits: 5,
                                      })}
                            </td>
                            <td>
                                {format(
                                    balances[asset] *
                                        (asset === 'USD' ? 1 : markets[asset].last),
                                    2
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
