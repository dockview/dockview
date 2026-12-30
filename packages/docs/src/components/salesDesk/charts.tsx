import React from 'react';
import type { IDockviewPanelProps } from 'dockview-react';
import { Canvas, type Draw, line, roundStep } from '../desk/canvas';
import { dateOf, NEW_SHOP, type Sales, SHOPS } from './data';
import {
    changeOf,
    formatShort,
    formatValue,
    useReport,
    WEEKS,
    weekStart,
} from './report';

const LEFT = 52;
const RIGHT = 14;
const TOP = 34;
const BOTTOM = 22;

const dayLabel = (sales: Sales, day: number) =>
    dateOf(sales, day).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
    });

/** The weeks in which each month begins, with the name of the month. */
function monthTicks(sales: Sales): { week: number; label: string }[] {
    const ticks = [];
    let previous = -1;
    for (let week = 0; week < WEEKS; week++) {
        const date = dateOf(sales, weekStart(sales, week));
        if (date.getUTCMonth() !== previous) {
            previous = date.getUTCMonth();
            ticks.push({
                week,
                label: date.toLocaleString('en-GB', {
                    month: 'short',
                    timeZone: 'UTC',
                }),
            });
        }
    }
    return ticks;
}

export function drawLine(
    context: CanvasRenderingContext2D,
    values: ArrayLike<number>,
    toX: (week: number) => number,
    toY: (value: number) => number
) {
    context.beginPath();
    for (let week = 0; week < values.length; week++) {
        context.lineTo(toX(week), toY(values[week]));
    }
    context.stroke();
}

export function OverTimePanel({ api }: IDockviewPanelProps) {
    const { sales, report, measure, filters, setWeeks } = useReport();
    const [hovered, setHovered] = React.useState<number>();
    const [drag, setDrag] = React.useState<{ from: number; to: number }>();
    const { now, before } = report.weeks;
    const range = drag
        ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)]
        : filters.weeks;

    const draw: Draw = (context, width, height, color) => {
        const right = width - RIGHT;
        const bottom = height - BOTTOM;
        const toX = (week: number) =>
            LEFT + (week / (WEEKS - 1)) * (right - LEFT);
        const half = (toX(1) - toX(0)) / 2;
        const max = Math.max(1, ...now, ...before);
        const step = roundStep(max / Math.max(2, (bottom - TOP) / 48));
        const top = Math.ceil(max / step) * step;
        const toY = (value: number) =>
            bottom - (Math.max(0, value) / top) * (bottom - TOP);

        if (range) {
            const x = Math.max(LEFT, toX(range[0]) - half);
            context.fillStyle = color('selected');
            context.fillRect(
                x,
                TOP,
                Math.min(right, toX(range[1]) + half) - x,
                bottom - TOP
            );
        }

        context.lineWidth = 1;
        context.textAlign = 'right';
        for (let value = 0; value <= top + step / 2; value += step) {
            const y = Math.round(toY(value)) + 0.5;
            context.strokeStyle = color(value === 0 ? 'border' : 'grid');
            line(context, LEFT, y, right, y);
            context.fillStyle = color('muted');
            context.fillText(formatShort(value, measure).replace('.0', ''), LEFT - 9, y);
        }

        context.textAlign = 'center';
        const every = right - LEFT < 420 ? 2 : 1;
        monthTicks(sales).forEach(({ week, label }, i) => {
            if (i % every === 0 && toX(week) < right - 10) {
                context.fillText(label, toX(week), bottom + BOTTOM / 2 + 1);
            }
        });
        context.textAlign = 'left';

        context.lineJoin = 'round';
        context.lineWidth = 1.5;
        context.strokeStyle = color('before');
        drawLine(context, before, toX, toY);
        context.lineWidth = 2;
        context.strokeStyle = color('series');
        drawLine(context, now, toX, toY);

        if (hovered !== undefined) {
            const x = Math.round(toX(hovered)) + 0.5;
            context.lineWidth = 1;
            context.strokeStyle = color('muted');
            line(context, x, TOP, x, bottom);
            for (const [values, tone] of [
                [before, 'before'],
                [now, 'series'],
            ] as const) {
                context.beginPath();
                context.arc(x, toY(values[hovered]), 4, 0, 2 * Math.PI);
                context.fillStyle = color(tone);
                context.strokeStyle = color('background');
                context.lineWidth = 2;
                context.fill();
                context.stroke();
            }
        }
    };

    const weekAt = (event: React.PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const share =
            (event.clientX - box.left - LEFT) / (box.width - LEFT - RIGHT);
        return Math.min(WEEKS - 1, Math.max(0, Math.round(share * (WEEKS - 1))));
    };

    const onPointerUp = () => {
        if (drag) {
            setWeeks(
                drag.from === drag.to ? null : (range as [number, number])
            );
            setDrag(undefined);
        }
    };

    const change =
        hovered !== undefined && changeOf(now[hovered], before[hovered]);

    return (
        <div className="desk-panel">
            <div
                className="desk-canvas"
                onPointerMove={(event) => {
                    const week = weekAt(event);
                    setHovered(week);
                    if (drag) {
                        setDrag({ ...drag, to: week });
                    }
                }}
                onPointerDown={(event) => {
                    if (event.button === 0) {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        const week = weekAt(event);
                        setDrag({ from: week, to: week });
                    }
                }}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(undefined)}
                onPointerLeave={() => setHovered(undefined)}
            >
                <Canvas draw={draw} api={api} />
                <div className="desk-summary sales-legend">
                    <span className="sales-key sales-key--now">
                        This year
                        {hovered !== undefined && (
                            <b>{formatValue(now[hovered], measure)}</b>
                        )}
                    </span>
                    <span className="sales-key">
                        Last year
                        {hovered !== undefined && (
                            <b>{formatValue(before[hovered], measure)}</b>
                        )}
                    </span>
                    {hovered !== undefined ? (
                        <span>
                            Week of {dayLabel(sales, weekStart(sales, hovered))}
                            {change && `, ${change}`}
                        </span>
                    ) : (
                        <span className="sales-hint">
                            Drag across to pick dates
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}

/** The same chart for each shop, on one scale so they can be compared. */
export function ByShopPanel({ api }: IDockviewPanelProps) {
    const { report, measure, filters, toggle } = useReport();
    const { now, before } = report.shopWeeks;
    const max = Math.max(1, ...now, ...before);
    const change = (shop: number) =>
        changeOf(report.shop.now[shop], report.shop.before[shop]);

    return (
        <div className="desk-scroll sales-shops">
            {SHOPS.map((name, shop) => {
                const slice = [shop * WEEKS, (shop + 1) * WEEKS] as const;
                const draw: Draw = (context, width, height, color) => {
                    const toX = (week: number) =>
                        (week / (WEEKS - 1)) * (width - 2) + 1;
                    const toY = (value: number) =>
                        height - 1 - (Math.max(0, value) / max) * (height - 4);
                    context.strokeStyle = color('border');
                    context.lineWidth = 1;
                    line(context, 0, height - 0.5, width, height - 0.5);
                    context.lineJoin = 'round';
                    context.strokeStyle = color('before');
                    drawLine(context, before.slice(...slice), toX, toY);
                    context.lineWidth = 1.5;
                    context.strokeStyle = color('series');
                    drawLine(context, now.slice(...slice), toX, toY);
                };
                const off =
                    filters.shop.length > 0 && !filters.shop.includes(shop);
                return (
                    <button
                        key={name}
                        type="button"
                        aria-pressed={filters.shop.includes(shop)}
                        className={off ? 'sales-off' : undefined}
                        onClick={() => toggle('shop', shop)}
                    >
                        <strong>{name}</strong>
                        <span>
                            {formatShort(report.shop.now[shop], measure)}
                            <span className="muted">
                                {change(shop) ??
                                    (shop === NEW_SHOP ? 'New last year' : '–')}
                            </span>
                        </span>
                        <span className="sales-mini">
                            <Canvas draw={draw} api={api} />
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
