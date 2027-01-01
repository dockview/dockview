export type MarketId = 'BTC' | 'ETH' | 'SOL' | 'XRP' | 'LTC';

export interface MarketInfo {
    /** Decimal places in a price, and in an amount. */
    priceDigits: number;
    sizeDigits: number;
    /** Smallest price step, and the step the order book groups by. */
    tick: number;
    bookStep: number;
    /** The rest shapes the sample data only. */
    samplePrice: number;
    /** Typical trade size, in coins. */
    sampleSize: number;
    /** Traded per 15 minutes, in coins. */
    sampleVolume: number;
    seed: number;
}

export const MARKETS: Record<MarketId, MarketInfo> = {
    BTC: {
        priceDigits: 1,
        sizeDigits: 5,
        tick: 0.1,
        bookStep: 1,
        samplePrice: 63418.6,
        sampleSize: 0.02,
        sampleVolume: 34,
        seed: 41,
    },
    ETH: {
        priceDigits: 2,
        sizeDigits: 3,
        tick: 0.01,
        bookStep: 0.05,
        samplePrice: 2647.31,
        sampleSize: 0.4,
        sampleVolume: 390,
        seed: 7,
    },
    SOL: {
        priceDigits: 2,
        sizeDigits: 2,
        tick: 0.01,
        bookStep: 0.01,
        samplePrice: 148.72,
        sampleSize: 5,
        sampleVolume: 2100,
        seed: 23,
    },
    XRP: {
        priceDigits: 5,
        sizeDigits: 0,
        tick: 0.00001,
        bookStep: 0.0001,
        samplePrice: 0.58314,
        sampleSize: 900,
        sampleVolume: 210000,
        seed: 12,
    },
    LTC: {
        priceDigits: 2,
        sizeDigits: 2,
        tick: 0.01,
        bookStep: 0.01,
        samplePrice: 71.94,
        sampleSize: 3,
        sampleVolume: 680,
        seed: 88,
    },
};

export const MARKET_IDS = Object.keys(MARKETS) as MarketId[];

/** Candle lengths on offer, in minutes. */
export const INTERVALS = [15, 60, 1440] as const;
export type Interval = (typeof INTERVALS)[number];

export interface Candle {
    /** Start of the candle, in milliseconds. */
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export type Side = 'buy' | 'sell';

export interface Trade {
    id: number;
    time: number;
    price: number;
    size: number;
    side: Side;
}

/** Price and size, best price first. */
export type Level = [price: number, size: number];

export interface Market {
    last: number;
    /** Which way the last price change went. */
    direction: 1 | -1;
    /** Price 24 hours ago, then the range and volume since. */
    open: number;
    high: number;
    low: number;
    volume: number;
    candles: Record<Interval, Candle[]>;
    bids: Level[];
    asks: Level[];
    /** Newest first. */
    trades: Trade[];
}

export type Markets = Record<MarketId, Market>;

export function format(value: number, digits: number): string {
    return value.toLocaleString('en-US', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

/** `Array.at(-1)`, which older browsers in the build targets lack. */
export function lastOf<T>(items: readonly T[]): T | undefined {
    return items[items.length - 1];
}

export const MAX_TRADES = 60;

/** Applies a trade to the last price, the trade list and the open candles. */
export function applyTrade(market: Market, trade: Trade, countVolume = true) {
    if (trade.price !== market.last) {
        market.direction = trade.price > market.last ? 1 : -1;
    }
    market.last = trade.price;
    market.high = Math.max(market.high, trade.price);
    market.low = Math.min(market.low, trade.price);
    market.trades = [trade, ...market.trades].slice(0, MAX_TRADES);
    if (countVolume) {
        market.volume += trade.size;
    }

    for (const interval of INTERVALS) {
        const candles = market.candles[interval];
        const length = interval * 60_000;
        const time = Math.floor(trade.time / length) * length;
        const current = lastOf(candles);
        if (!current) {
            continue;
        }
        if (time > current.time) {
            candles.push({
                time,
                open: trade.price,
                high: trade.price,
                low: trade.price,
                close: trade.price,
                volume: trade.size,
            });
        } else {
            current.close = trade.price;
            current.high = Math.max(current.high, trade.price);
            current.low = Math.min(current.low, trade.price);
            current.volume += trade.size;
        }
    }
}
