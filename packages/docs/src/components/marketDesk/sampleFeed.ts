import {
    applyTrade,
    type Candle,
    INTERVALS,
    type Interval,
    type Level,
    MARKET_IDS,
    MARKETS,
    type MarketId,
    type MarketInfo,
    type Markets,
    type Side,
    type Trade,
} from './markets';

// Made-up market data. Real prices are lumpy: quiet spells and bursts, the odd
// long wick, order sizes from dust to blocks. Evenly random numbers look fake,
// so each part below is skewed to match.

type Random = () => number;

/** Seeded, so the charts have the same shape on every visit. */
function seeded(seed: number): Random {
    let state = seed * 7919;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function normal(random: Random): number {
    return (
        Math.sqrt(-2 * Math.log(1 - random())) *
        Math.cos(2 * Math.PI * random())
    );
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

const QUARTER_HOUR = 15 * 60_000;
const DAYS = 220;

/** 15 minute candles, walked at random and then scaled to end at the price. */
function baseCandles(info: MarketInfo, now: number): Candle[] {
    const random = seeded(info.seed);
    const count = DAYS * 96;
    const end = Math.floor(now / QUARTER_HOUR) * QUARTER_HOUR;
    const candles: Candle[] = [];
    let price = 1;
    let volatility = 1;
    let trend = 0;

    for (let i = 0; i < count; i++) {
        const time = end - (count - 1 - i) * QUARTER_HOUR;
        const hour = new Date(time).getUTCHours();
        // Busier while London and New York are open.
        const session = hour >= 12 && hour < 20 ? 1.35 : hour < 6 ? 0.7 : 1;

        // Bursts arrive suddenly and die away slowly.
        volatility += (0.9 - volatility) * 0.035;
        if (random() < 0.008) {
            volatility += 1 + random() * 2.6;
        }
        if (random() < 0.004) {
            trend = normal(random) * 0.00022;
        }

        const scale = 0.0017 * volatility * session;
        const jump = random() < 0.006 ? normal(random) * 3.2 : 0;
        const open = price;
        // The pull towards 1 stops 220 days of drift running away.
        const pull = -Math.log(price) * 0.00025;
        price *= Math.exp(trend + pull + scale * (normal(random) + jump));

        const wick = () => scale * Math.abs(normal(random)) * 0.75;
        const high = Math.max(open, price) * (1 + wick());
        const low = Math.min(open, price) * (1 - wick());
        const range = (high - low) / open / 0.0025;
        candles.push({
            time,
            open,
            high,
            low,
            close: price,
            volume:
                info.sampleVolume *
                session *
                (0.25 + range ** 1.4 * 0.7) *
                Math.exp(normal(random) * 0.45),
        });
    }

    const factor = info.samplePrice / price;
    for (const candle of candles) {
        candle.open = round(candle.open * factor, info.priceDigits);
        candle.high = round(candle.high * factor, info.priceDigits);
        candle.low = round(candle.low * factor, info.priceDigits);
        candle.close = round(candle.close * factor, info.priceDigits);
    }
    return candles;
}

function group(base: Candle[], interval: Interval): Candle[] {
    const length = interval * 60_000;
    const grouped: Candle[] = [];
    for (const candle of base) {
        const time = Math.floor(candle.time / length) * length;
        const current = grouped[grouped.length - 1];
        if (current?.time === time) {
            current.high = Math.max(current.high, candle.high);
            current.low = Math.min(current.low, candle.low);
            current.close = candle.close;
            current.volume += candle.volume;
        } else {
            grouped.push({ ...candle, time });
        }
    }
    return grouped.slice(-400);
}

/** Mostly small, sometimes a round number, rarely a block. */
function orderSize(info: MarketInfo, random: Random): number {
    const kind = random();
    let size = info.sampleSize * Math.exp(normal(random) * 1.5);
    if (kind < 0.22) {
        const rounds = [1, 2, 5, 10, 25];
        size =
            10 ** Math.floor(Math.log10(info.sampleSize)) *
            rounds[Math.floor(random() * rounds.length)];
    } else if (kind > 0.96) {
        size *= 14;
    }
    return Math.max(10 ** -info.sizeDigits, round(size, info.sizeDigits));
}

/** Orders waiting in the book run larger than the trades that fill them. */
const restingSize = (info: MarketInfo, random: Random) =>
    round(orderSize(info, random) * (random() < 0.45 ? 9 : 1), info.sizeDigits);

const DEPTH = 110;

/** Adds levels until the side is deep enough, further apart as it goes. */
function fillSide(levels: Level[], up: boolean, from: number, info: MarketInfo, random: Random) {
    const sign = up ? 1 : -1;
    let price = levels.length ? levels[levels.length - 1][0] : from;
    while (levels.length < DEPTH) {
        const gap =
            1 -
            Math.log(1 - random()) *
                ((info.samplePrice * 0.000012) / info.tick) *
                (1 + levels.length / 40);
        price += sign * info.tick * Math.ceil(gap);
        const distance = 1 + levels.length / 12;
        levels.push([
            round(price, info.priceDigits),
            round(restingSize(info, random) * distance, info.sizeDigits),
        ]);
    }
}

function moveBook(
    market: Markets[MarketId],
    trade: Trade,
    info: MarketInfo,
    random: Random
) {
    const { price, side } = trade;
    const bid = side === 'sell' ? price : price - info.tick;
    const ask = bid + info.tick;
    const half = info.tick / 2;
    const bids = market.bids.filter((level) => level[0] < bid - half);
    const asks = market.asks.filter((level) => level[0] > ask + half);
    bids.unshift([round(bid, info.priceDigits), restingSize(info, random)]);
    asks.unshift([round(ask, info.priceDigits), restingSize(info, random)]);

    for (const levels of [bids, asks]) {
        // A jump leaves a hole, which is soon filled.
        const sign = levels === asks ? 1 : -1;
        const usual = Math.max(2 * info.tick, info.samplePrice * 0.00003);
        for (let i = 1; i < 12 && levels[i]; i++) {
            const gap = Math.abs(levels[i][0] - levels[i - 1][0]);
            if (gap > usual * 2.5) {
                const price = levels[i - 1][0] + sign * usual * (0.4 + random());
                levels.splice(i, 0, [
                    round(price, info.priceDigits),
                    restingSize(info, random),
                ]);
            }
        }

        // Orders come and go near the best price.
        const index = 1 + Math.floor(random() ** 2 * 14);
        if (random() < 0.3 && levels.length > 40) {
            levels.splice(index, 1);
        } else if (levels[index]) {
            levels[index] = [levels[index][0], restingSize(info, random)];
        }
    }
    fillSide(bids, false, bid, info, random);
    fillSide(asks, true, ask, info, random);
    market.bids = bids;
    market.asks = asks;
}

function nextTrade(
    market: Markets[MarketId],
    info: MarketInfo,
    random: Random,
    time: number,
    id: number
): Trade {
    const previous = market.trades[0]?.side ?? 'buy';
    // Trades cluster: the next is usually on the same side as the last.
    const side: Side =
        random() < 0.72 ? previous : random() < 0.5 ? 'buy' : 'sell';
    const best = side === 'buy' ? market.asks[0] : market.bids[0];
    let price = best[0];
    // Most trades fill at the touch. Some walk up the book.
    if (random() < 0.16) {
        const steps = 1 + Math.floor(random() ** 3 * 6);
        price = (side === 'buy' ? market.asks : market.bids)[steps][0];
    }
    // Lean back towards the starting price over a long visit.
    const drift = market.last / info.samplePrice - 1;
    if (Math.abs(drift) > 0.004 && random() < 0.5) {
        const back: Side = drift > 0 ? 'sell' : 'buy';
        price = (back === 'buy' ? market.asks : market.bids)[2][0];
        return { id, time, price, size: orderSize(info, random), side: back };
    }
    return { id, time, price, size: orderSize(info, random), side };
}

/** Milliseconds to the next trade: usually a short pause, often a burst. */
function pause(random: Random): number {
    return random() < 0.4
        ? 60 + random() * 160
        : 350 - Math.log(1 - random()) * 900;
}

export function createSampleMarkets(now = Date.now()): Markets {
    const markets = {} as Markets;
    for (const id of MARKET_IDS) {
        const info = MARKETS[id];
        const random = seeded(info.seed + 500);
        const base = baseCandles(info, now);
        const day = base.slice(-96);
        const market = {
            last: info.samplePrice,
            direction: -1,
            open: day[0].open,
            high: Math.max(...day.map((candle) => candle.high)),
            low: Math.min(...day.map((candle) => candle.low)),
            volume: day.reduce((sum, candle) => sum + candle.volume, 0),
            candles: Object.fromEntries(
                INTERVALS.map((interval) => [interval, group(base, interval)])
            ) as Record<Interval, Candle[]>,
            bids: [] as Level[],
            asks: [] as Level[],
            trades: [] as Trade[],
        } satisfies Markets[MarketId];
        fillSide(market.bids, false, info.samplePrice, info, random);
        fillSide(market.asks, true, info.samplePrice, info, random);
        markets[id] = market;

        // A page of earlier trades, so the list starts full.
        let time = now - 75_000;
        for (let i = 0; i < 60; i++) {
            const trade = nextTrade(market, info, random, time, i);
            moveBook(market, trade, info, random);
            applyTrade(market, trade, false);
            time += pause(random);
        }
    }
    return markets;
}

/** Keeps the sample markets trading. Returns a function that stops them. */
export function runSampleFeed(
    markets: Markets,
    onTrade: (id: MarketId, trade: Trade) => void
): () => void {
    const timers = new Map<MarketId, ReturnType<typeof setTimeout>>();
    for (const id of MARKET_IDS) {
        const info = MARKETS[id];
        const next = () => {
            const market = markets[id];
            const trade = nextTrade(
                market,
                info,
                Math.random,
                Date.now(),
                (market.trades[0]?.id ?? 0) + 1
            );
            moveBook(market, trade, info, Math.random);
            applyTrade(market, trade);
            onTrade(id, trade);
            timers.set(id, setTimeout(next, pause(Math.random)));
        };
        timers.set(id, setTimeout(next, pause(Math.random)));
    }
    return () => timers.forEach((timer) => clearTimeout(timer));
}
