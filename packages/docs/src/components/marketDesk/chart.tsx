import React from 'react';
import { useColorMode } from '@docusaurus/theme-common';
import { useDesk, useStore } from './store';
import {
    type Candle,
    format,
    type Interval,
    INTERVALS,
    lastOf,
    type Level,
    MARKETS,
} from './markets';

type Draw = (
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    color: (name: string) => string
) => void;

/** Redraws after every render, and when the panel changes size. */
function Canvas(props: { draw: Draw }) {
    const ref = React.useRef<HTMLCanvasElement>(null);
    const [size, setSize] = React.useState({ width: 0, height: 0 });
    // The colours come from CSS, so a change of theme needs a new drawing.
    useColorMode();

    React.useEffect(() => {
        const parent = ref.current.parentElement;
        const observer = new ResizeObserver(() =>
            setSize({ width: parent.clientWidth, height: parent.clientHeight })
        );
        observer.observe(parent);
        return () => observer.disconnect();
    }, []);

    React.useEffect(() => {
        const canvas = ref.current;
        const { width, height } = size;
        if (!width || !height) {
            return;
        }
        const ratio = window.devicePixelRatio || 1;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        const context = canvas.getContext('2d');
        const style = getComputedStyle(canvas);
        context.scale(ratio, ratio);
        context.font = `11px ${style.fontFamily}`;
        context.textBaseline = 'middle';
        props.draw(context, width, height, (name) =>
            style.getPropertyValue(`--desk-${name}`).trim()
        );
    });

    return <canvas ref={ref} aria-hidden="true" />;
}

function line(
    context: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number
) {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
}

/** The nearest round number at or above a raw axis step. */
function roundStep(raw: number): number {
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10]
        .map((multiple) => multiple * magnitude)
        .find((step) => step >= raw);
}

const INTERVAL_LABELS: Record<Interval, string> = {
    15: '15m',
    60: '1h',
    1440: '1D',
};
const PRICE_AXIS = 64;
const TIME_AXIS = 22;
const CANDLE = 7;

const utc = (time: number, options: Intl.DateTimeFormatOptions) =>
    new Date(time).toLocaleString('en-GB', { timeZone: 'UTC', ...options });

function timeLabel(candle: Candle, interval: Interval): string | undefined {
    const date = new Date(candle.time);
    const hour = date.getUTCHours();
    if (interval === 1440) {
        return date.getUTCDate() === 1
            ? utc(candle.time, { month: 'short' })
            : undefined;
    }
    if (hour === 0 && date.getUTCMinutes() === 0) {
        return String(date.getUTCDate());
    }
    return interval === 15 && hour % 6 === 0 && date.getUTCMinutes() === 0
        ? `${String(hour).padStart(2, '0')}:00`
        : undefined;
}

export function ChartPanel() {
    const store = useStore();
    const { markets, selected, orders, interval } = useDesk();
    const [cursor, setCursor] = React.useState<{ x: number; y: number }>();
    const [hovered, setHovered] = React.useState<number>();
    const market = markets[selected];
    const { priceDigits } = MARKETS[selected];
    const all = market.candles[interval];
    const shown = all.find((candle) => candle.time === hovered) ?? lastOf(all);

    const layout = (width: number) => {
        const right = width - PRICE_AXIS;
        const room = right - CANDLE * 4;
        const count = Math.min(all.length, Math.max(1, Math.floor(room / CANDLE)));
        return { right, left: room - count * CANDLE, candles: all.slice(-count) };
    };

    const draw: Draw = (context, width, height, color) => {
        if (!all.length) {
            return;
        }
        const { right, left, candles } = layout(width);
        const bottom = height - TIME_AXIS;
        let low = Math.min(...candles.map((candle) => candle.low));
        let high = Math.max(...candles.map((candle) => candle.high));
        const range = high - low || high * 0.001;
        // Space for the price summary above and the volume bars below.
        high += range * 0.16;
        low -= range * 0.2;
        const toY = (price: number) => ((high - price) / (high - low)) * bottom;
        const open = orders.filter(
            (order) =>
                order.market === selected &&
                !order.filled &&
                order.price < high &&
                order.price > low
        );
        const tags = [market.last, ...open.map((order) => order.price)].map(toY);

        // Grid and axes
        context.lineWidth = 1;
        const step = roundStep((high - low) / (bottom / 46));
        const digits = Math.min(
            priceDigits,
            Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))
        );
        for (let price = Math.ceil(low / step) * step; price < high; price += step) {
            const y = Math.round(toY(price)) + 0.5;
            context.strokeStyle = color('grid');
            line(context, 0, y, right, y);
            if (!tags.some((tag) => Math.abs(tag - y) < 15)) {
                context.fillStyle = color('muted');
                context.fillText(format(price, digits), right + 7, y);
            }
        }
        context.textAlign = 'center';
        let previousLabel = -Infinity;
        candles.forEach((candle, i) => {
            const label = timeLabel(candle, interval);
            const x = Math.round(left + (i + 0.5) * CANDLE) + 0.5;
            if (!label || x - previousLabel < 46 || x < 16 || x > right - 16) {
                return;
            }
            previousLabel = x;
            context.strokeStyle = color('grid');
            line(context, x, 0, x, bottom);
            context.fillStyle = color('muted');
            context.fillText(label, x, bottom + TIME_AXIS / 2);
        });
        context.textAlign = 'left';

        // Candles, with volume behind them
        const maxVolume = Math.max(...candles.map((candle) => candle.volume));
        const body = CANDLE - 2;
        candles.forEach((candle, i) => {
            const x = Math.round(left + i * CANDLE + 1);
            const barHeight = (candle.volume / maxVolume) * bottom * 0.17;
            context.fillStyle = color(candle.close >= candle.open ? 'up' : 'down');
            context.globalAlpha = 0.4;
            context.fillRect(x, bottom - barHeight, body, barHeight);
            context.globalAlpha = 1;
            const top = Math.round(toY(Math.max(candle.open, candle.close)));
            const base = Math.round(toY(Math.min(candle.open, candle.close)));
            const wick = Math.round(toY(candle.high));
            context.fillRect(
                x + Math.floor(body / 2),
                wick,
                1,
                Math.max(1, Math.round(toY(candle.low)) - wick)
            );
            context.fillRect(x, top, body, Math.max(1, base - top));
        });

        context.strokeStyle = color('border');
        line(context, right + 0.5, 0, right + 0.5, height);
        line(context, 0, bottom + 0.5, width, bottom + 0.5);

        const priceTag = (y: number, price: number, background: string) => {
            context.fillStyle = background;
            context.fillRect(right + 1, y - 9, PRICE_AXIS - 1, 18);
            context.fillStyle = '#fff';
            context.fillText(format(price, priceDigits), right + 7, y + 0.5);
        };

        for (const order of open) {
            const y = Math.round(toY(order.price)) + 0.5;
            const side = color(order.side === 'buy' ? 'up' : 'down');
            const text = `${order.side === 'buy' ? 'Buy' : 'Sell'} ${order.size}`;
            const boxWidth = Math.ceil(context.measureText(text).width) + 12;
            const x = Math.round(right - boxWidth - 28) + 0.5;
            context.strokeStyle = side;
            line(context, 0, y, right, y);
            context.fillStyle = color('background');
            context.fillRect(x, y - 9, boxWidth, 18);
            context.strokeRect(x, y - 9, boxWidth, 18);
            context.fillStyle = side;
            context.fillText(text, x + 6, y + 0.5);
            priceTag(y, order.price, side);
        }

        const current = lastOf(all);
        const trend = color(current.close >= current.open ? 'up' : 'down');
        const lastY = Math.round(toY(market.last)) + 0.5;
        context.strokeStyle = trend;
        context.setLineDash([1, 3]);
        line(context, 0, lastY, right, lastY);
        context.setLineDash([]);
        priceTag(lastY, market.last, trend);

        // Crosshair
        if (cursor && cursor.x < right && cursor.y < bottom) {
            const index = Math.floor((cursor.x - left) / CANDLE);
            const candle = candles[index];
            const x = Math.round(left + (index + 0.5) * CANDLE) + 0.5;
            context.strokeStyle = color('muted');
            context.setLineDash([4, 4]);
            line(context, x, 0, x, bottom);
            line(context, 0, cursor.y + 0.5, right, cursor.y + 0.5);
            context.setLineDash([]);
            priceTag(
                cursor.y,
                high - (cursor.y / bottom) * (high - low),
                color('crosshair')
            );
            if (candle) {
                const text = utc(candle.time, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    ...(interval !== 1440 && {
                        hour: '2-digit',
                        minute: '2-digit',
                    }),
                });
                const boxWidth = context.measureText(text).width + 14;
                const boxX = Math.max(0, Math.min(x - boxWidth / 2, right - boxWidth));
                context.fillStyle = color('crosshair');
                context.fillRect(boxX, bottom + 1, boxWidth, TIME_AXIS - 2);
                context.fillStyle = '#fff';
                context.fillText(text, boxX + 7, bottom + TIME_AXIS / 2);
            }
        }
    };

    const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - box.left;
        const { left, candles } = layout(box.width);
        setCursor({ x, y: Math.round(event.clientY - box.top) });
        setHovered(candles[Math.floor((x - left) / CANDLE)]?.time);
    };
    const onPointerLeave = () => {
        setCursor(undefined);
        setHovered(undefined);
    };

    const change = shown ? shown.close - shown.open : 0;
    const tone = change >= 0 ? 'up' : 'down';

    return (
        <div className="desk-panel">
            <div className="desk-tools">
                {INTERVALS.map((option) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={option === interval}
                        onClick={() => store.setInterval(option)}
                    >
                        {INTERVAL_LABELS[option]}
                    </button>
                ))}
            </div>
            <div
                className="desk-canvas"
                onPointerMove={onPointerMove}
                onPointerLeave={onPointerLeave}
            >
                <Canvas draw={draw} />
                {shown && (
                    <div className="desk-summary">
                        {selected}/USD · {INTERVAL_LABELS[interval]}
                        <span className="desk-ohlc">
                            {(['open', 'high', 'low', 'close'] as const).map((key) => (
                                <React.Fragment key={key}>
                                    {key[0].toUpperCase()}
                                    <b className={tone}>
                                        {format(shown[key], priceDigits)}
                                    </b>
                                </React.Fragment>
                            ))}
                            <b className={tone}>
                                {change >= 0 ? '+' : '−'}
                                {format(Math.abs(change / shown.open) * 100, 2)}%
                            </b>
                        </span>
                        <br />
                        Vol
                        <b className={tone}>
                            {format(shown.volume, shown.volume > 1000 ? 0 : 2)}
                        </b>
                    </div>
                )}
            </div>
        </div>
    );
}

export function DepthPanel() {
    const { markets, selected } = useDesk();
    const { bids, asks } = markets[selected];
    const { priceDigits } = MARKETS[selected];

    const draw: Draw = (context, width, height, color) => {
        if (!bids.length || !asks.length) {
            return;
        }
        const bottom = height - TIME_AXIS;
        const middle = (asks[0][0] + bids[0][0]) / 2;
        const reach = Math.min(
            middle - lastOf(bids)[0],
            lastOf(asks)[0] - middle
        );
        const running = (levels: Level[]): Level[] => {
            let total = 0;
            return levels
                .filter(([price]) => Math.abs(price - middle) <= reach)
                .map(([price, size]) => [price, (total += size)]);
        };
        const sides = [running(bids), running(asks)];
        const max = Math.max(...sides.map((side) => lastOf(side)?.[1] ?? 0)) * 1.12;
        const toX = (price: number) => ((price - middle + reach) / (2 * reach)) * width;
        const toY = (total: number) => bottom - (total / max) * bottom;

        context.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
            const y = Math.round((bottom * i) / 4) + 0.5;
            context.strokeStyle = color('grid');
            line(context, 0, y, width, y);
            context.fillStyle = color('muted');
            context.fillText(format((max * (4 - i)) / 4, max > 100 ? 0 : 1), 8, y - 9);
        }

        sides.forEach((side, i) => {
            if (!side.length) {
                return;
            }
            const edge = i === 0 ? 0 : width;
            const tone = color(i === 0 ? 'up' : 'down');
            let y = bottom;
            context.beginPath();
            context.moveTo(toX(side[0][0]), bottom);
            for (const [price, total] of side) {
                context.lineTo(toX(price), y);
                y = toY(total);
                context.lineTo(toX(price), y);
            }
            context.lineTo(edge, y);
            context.strokeStyle = tone;
            context.lineWidth = 1.5;
            context.stroke();
            context.lineTo(edge, bottom);
            context.globalAlpha = 0.16;
            context.fillStyle = tone;
            context.fill();
            context.globalAlpha = 1;
        });

        context.textAlign = 'center';
        context.fillStyle = color('muted');
        const marks = width < 340 ? [-0.6, 0, 0.6] : [-0.75, -0.375, 0, 0.375, 0.75];
        for (const mark of marks) {
            const price = middle + mark * reach;
            context.fillText(
                format(price, priceDigits),
                toX(price),
                bottom + TIME_AXIS / 2
            );
        }
        context.textAlign = 'left';
    };

    return (
        <div className="desk-panel">
            <div className="desk-canvas">
                <Canvas draw={draw} />
            </div>
        </div>
    );
}
