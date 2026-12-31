import {
    applyTrade,
    type Candle,
    type Interval,
    lastOf,
    type Level,
    MARKET_IDS,
    type Market,
    type MarketId,
    type Markets,
    MAX_TRADES,
    type Trade,
} from './markets';

// Kraken's public market data, straight from the visitor's browser. No key and
// no server of ours. Only opened when the visitor turns live data on.
// https://docs.kraken.com/api/docs/websocket-v2/trade
const SOCKET_URL = 'wss://ws.kraken.com/v2';
const HISTORY_URL = 'https://api.kraken.com/0/public/OHLC';
const DEPTH = 100;
const CONNECT_TIMEOUT = 10_000;

interface LiveFeed {
    /** Streams the chart, book and trades for one market. */
    watch: (id: MarketId, interval: Interval) => void;
    close: () => void;
}

interface LiveFeedEvents {
    /** The first market has everything it needs to be shown. */
    onReady: (markets: Markets) => void;
    onChange: () => void;
    onTrade: (id: MarketId, trade: Trade) => void;
    /** The connection failed or dropped. It is not retried. */
    onLost: () => void;
}

const toLevel = (level: { price: number; qty: number }): Level => [
    level.price,
    level.qty,
];

const toTrade = (trade: any): Trade => ({
    id: trade.trade_id,
    time: Date.parse(trade.timestamp),
    price: trade.price,
    size: trade.qty,
    side: trade.side,
});

const toCandle = (candle: any): Candle => ({
    time: Date.parse(candle.interval_begin),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
});

/** The socket only sends the last few candles, so older ones are fetched. */
async function fetchHistory(id: MarketId, interval: Interval): Promise<Candle[]> {
    const pair = `${id === 'BTC' ? 'XBT' : id}USD`;
    const response = await fetch(
        `${HISTORY_URL}?pair=${pair}&interval=${interval}`
    );
    const { result } = await response.json();
    const rows = Object.entries(result).find(([key]) => key !== 'last')[1];
    return (rows as any[]).slice(-400).map((row) => ({
        time: row[0] * 1000,
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[6]),
    }));
}

function updateSide(levels: Level[], changes: Level[], up: boolean): Level[] {
    const sizes = new Map(levels);
    for (const [price, size] of changes) {
        if (size === 0) {
            sizes.delete(price);
        } else {
            sizes.set(price, size);
        }
    }
    return [...sizes]
        .sort((a, b) => (up ? a[0] - b[0] : b[0] - a[0]))
        .slice(0, DEPTH);
}

export function openLiveFeed(
    first: { id: MarketId; interval: Interval },
    events: LiveFeedEvents
): LiveFeed {
    const markets = Object.fromEntries(
        MARKET_IDS.map((id) => [
            id,
            {
                last: 0,
                direction: 1,
                open: 0,
                high: 0,
                low: 0,
                volume: 0,
                candles: { 15: [], 60: [], 1440: [] },
                bids: [],
                asks: [],
                trades: [],
            } as Market,
        ])
    ) as Markets;

    const socket = new WebSocket(SOCKET_URL);
    let watched = first;
    let ready = false;
    let historySettled = false;
    let closed = false;

    const send = (method: string, params: object) =>
        socket.send(JSON.stringify({ method, params }));

    const bookAndTrades = (method: string, id: MarketId) => {
        const symbol = [`${id}/USD`];
        send(method, { channel: 'trade', symbol });
        send(method, { channel: 'book', symbol, depth: DEPTH });
    };

    // Kraken allows one candle length per market at a time.
    const candles = (method: string, { id, interval }: typeof first) =>
        send(method, { channel: 'ohlc', symbol: [`${id}/USD`], interval });

    const loadHistory = async (target: typeof first) => {
        let history: Candle[] = [];
        try {
            history = await fetchHistory(target.id, target.interval);
        } catch {
            // Carry on with the candles from the socket.
        }
        // The visitor may have moved on in the meantime.
        if (closed || target !== watched) {
            return;
        }
        const { candles } = markets[target.id];
        const recent = candles[target.interval];
        const start = recent[0]?.time ?? Infinity;
        candles[target.interval] = [
            ...history.filter((candle) => candle.time < start),
            ...recent,
        ];
        historySettled = true;
        update();
    };

    const lose = () => {
        if (closed) {
            return;
        }
        close();
        events.onLost();
    };

    const close = () => {
        closed = true;
        clearTimeout(timeout);
        socket.close();
    };

    const timeout = setTimeout(() => !ready && lose(), CONNECT_TIMEOUT);

    const isReady = () => {
        const market = markets[watched.id];
        return (
            historySettled &&
            MARKET_IDS.every((id) => markets[id].last > 0) &&
            market.bids.length > 0 &&
            market.trades.length > 0 &&
            market.candles[watched.interval].length > 0
        );
    };

    const update = () => {
        if (ready) {
            events.onChange();
        } else if (isReady()) {
            ready = true;
            events.onReady(markets);
        }
    };

    const receive = (message: any) => {
        const snapshot = message.type === 'snapshot';
        for (const item of message.data) {
            const id = item.symbol?.split('/')[0] as MarketId;
            const market = markets[id];
            if (!market) {
                continue;
            }
            switch (message.channel) {
                case 'ticker':
                    if (item.last !== market.last) {
                        market.direction = item.last > market.last ? 1 : -1;
                    }
                    market.last = item.last;
                    market.open = item.last - item.change;
                    market.high = item.high;
                    market.low = item.low;
                    market.volume = item.volume;
                    break;
                case 'book': {
                    const bids = item.bids.map(toLevel);
                    const asks = item.asks.map(toLevel);
                    market.bids = updateSide(snapshot ? [] : market.bids, bids, false);
                    market.asks = updateSide(snapshot ? [] : market.asks, asks, true);
                    break;
                }
                case 'ohlc': {
                    const candle = toCandle(item);
                    const list = market.candles[item.interval as Interval];
                    const index = list.findIndex(
                        (other) => other.time === candle.time
                    );
                    if (index >= 0) {
                        list[index] = candle;
                    } else if (!list.length || candle.time > lastOf(list).time) {
                        list.push(candle);
                    }
                    break;
                }
                case 'trade': {
                    const trade = toTrade(item);
                    if (snapshot) {
                        market.trades.unshift(trade);
                    } else {
                        // The ticker counts volume, and the candle channel
                        // corrects the candle straight after.
                        applyTrade(market, { ...trade }, false);
                        events.onTrade(id, trade);
                    }
                    break;
                }
            }
        }
        if (message.channel === 'trade' && snapshot) {
            for (const id of MARKET_IDS) {
                markets[id].trades.sort((a, b) => b.id - a.id);
                markets[id].trades.length = Math.min(
                    markets[id].trades.length,
                    MAX_TRADES
                );
            }
        }
    };

    loadHistory(watched);
    socket.onopen = () => {
        send('subscribe', {
            channel: 'ticker',
            symbol: MARKET_IDS.map((id) => `${id}/USD`),
        });
        bookAndTrades('subscribe', watched.id);
        candles('subscribe', watched);
    };
    socket.onmessage = (event) => {
        if (closed) {
            return;
        }
        const message = JSON.parse(event.data);
        if (message.success === false) {
            lose();
            return;
        }
        if (!Array.isArray(message.data) || message.channel === 'status') {
            return;
        }
        receive(message);
        update();
    };
    socket.onerror = lose;
    socket.onclose = lose;

    return {
        watch: (id, interval) => {
            const previous = watched;
            watched = { id, interval };
            const market = markets[id];
            market.candles = { 15: [], 60: [], 1440: [] };
            loadHistory(watched);
            // Until it opens, `onopen` will subscribe to whatever is watched.
            if (socket.readyState !== WebSocket.OPEN) {
                return;
            }
            candles('unsubscribe', previous);
            if (id !== previous.id) {
                bookAndTrades('unsubscribe', previous.id);
                // The new subscription starts with a fresh snapshot.
                market.trades = [];
                market.bids = [];
                market.asks = [];
                bookAndTrades('subscribe', id);
            }
            candles('subscribe', watched);
        },
        close,
    };
}
