import React from 'react';
import type { IDockviewPanelProps } from 'dockview-react';
import { CATEGORIES, dateOf, PLACES, PRODUCTS, SHOPS } from './data';
import {
    changeOf,
    formatShort,
    formatValue,
    type ListFilter,
    useReport,
} from './report';
import { openProduct } from './product';

function FilterGroup(props: {
    title: string;
    filter: ListFilter & ('shop' | 'category' | 'place');
    names: string[];
}) {
    const { report, measure, filters, toggle } = useReport();
    const picked = filters[props.filter];
    return (
        <fieldset>
            <legend>{props.title}</legend>
            {props.names.map((name, i) => (
                <label key={name}>
                    <input
                        type="checkbox"
                        checked={picked.includes(i)}
                        onChange={() => toggle(props.filter, i)}
                    />
                    {name}
                    <span className="muted">
                        {formatShort(report[props.filter].now[i], measure)}
                    </span>
                </label>
            ))}
        </fieldset>
    );
}

export function FiltersPanel() {
    return (
        <div className="desk-scroll sales-filters">
            <FilterGroup title="Shop" filter="shop" names={SHOPS} />
            <FilterGroup
                title="Category"
                filter="category"
                names={CATEGORIES}
            />
            <FilterGroup title="Bought" filter="place" names={PLACES} />
        </div>
    );
}

export function ProductsPanel({ containerApi }: IDockviewPanelProps) {
    const { report, measure, filters, toggle } = useReport();
    const { now, before } = report.product;
    const rows = PRODUCTS.map((product, i) => ({ ...product, i, value: now[i] }))
        .filter(({ value }) => value > 0)
        .sort((a, b) => b.value - a.value);
    const max = rows[0]?.value ?? 1;

    return (
        <div className="desk-panel">
            <div className="sales-bar sales-bar--head">
                <span>Product</span>
                <span>vs last year</span>
                <span>This year</span>
            </div>
            <div className="desk-scroll">
                {rows.map(({ name, i, value }) => (
                    <div
                        key={name}
                        className={`sales-bar${
                            filters.product.length > 0 &&
                            !filters.product.includes(i)
                                ? ' sales-off'
                                : ''
                        }`}
                    >
                        <i style={{ width: `${(value / max) * 100}%` }} />
                        <button
                            type="button"
                            aria-pressed={filters.product.includes(i)}
                            onClick={() => toggle('product', i)}
                        >
                            {name}
                        </button>
                        <span className="muted">
                            {changeOf(value, before[i]) ?? '–'}
                        </span>
                        <span>{formatShort(value, measure)}</span>
                        <button
                            type="button"
                            className="sales-open"
                            onClick={() => openProduct(containerApi, i)}
                        >
                            Open
                        </button>
                    </div>
                ))}
                {rows.length === 0 && <p>Nothing sold</p>}
            </div>
        </div>
    );
}

interface Row {
    key: string;
    name: string;
    now: number[];
    before: number;
    /** The category that opens and closes the rows beneath it. */
    group?: number;
    child?: boolean;
}

const addUp = (values: ArrayLike<number>) =>
    Array.from(values).reduce((sum, value) => sum + value, 0);

export function ByMonthPanel() {
    const { sales, report, measure } = useReport();
    const [rowsBy, setRowsBy] = React.useState<'category' | 'shop'>('category');
    const [open, setOpen] = React.useState<number[]>([0]);

    const toRow = (
        key: string,
        name: string,
        from: typeof report.shopMonths,
        indexes: number[]
    ): Row => ({
        key,
        name,
        now: sales.months.map((_, month) =>
            indexes.reduce((sum, i) => sum + from.now[i * 12 + month], 0)
        ),
        before: indexes.reduce(
            (sum, i) => sum + addUp(from.before.slice(i * 12, i * 12 + 12)),
            0
        ),
    });

    const rows: Row[] =
        rowsBy === 'shop'
            ? SHOPS.map((name, i) => toRow(name, name, report.shopMonths, [i]))
            : CATEGORIES.flatMap((name, group) => {
                  const inside = PRODUCTS.map((product, i) => ({ product, i }))
                      .filter(({ product }) => product.category === group)
                      .map(({ i }) => i);
                  const parent = {
                      ...toRow(name, name, report.productMonths, inside),
                      group,
                  };
                  const children = open.includes(group)
                      ? inside.map((i) => ({
                            ...toRow(
                                `${name}-${i}`,
                                PRODUCTS[i].name,
                                report.productMonths,
                                [i]
                            ),
                            child: true,
                        }))
                      : [];
                  return [parent, ...children];
              });
    const shown = rows.filter((row) => addUp(row.now) + row.before > 0);
    const total = toRow(
        'total',
        'Total',
        report.shopMonths,
        SHOPS.map((_, i) => i)
    );

    const renderCells = (row: Row, shaded: boolean) => {
        const max = Math.max(1, ...row.now);
        const sum = addUp(row.now);
        return (
            <>
                {row.now.map((value, month) => (
                    <td
                        key={month}
                        style={
                            shaded
                                ? ({
                                      '--shade': `${Math.max(0, (value / max) ** 2) * 100}%`,
                                  } as React.CSSProperties)
                                : undefined
                        }
                    >
                        {value ? formatShort(value, measure) : '–'}
                    </td>
                ))}
                <td>
                    <b>{formatShort(sum, measure)}</b>
                </td>
                <td className="muted">{changeOf(sum, row.before) ?? '–'}</td>
            </>
        );
    };

    return (
        <div className="desk-panel">
            <div className="desk-tools">
                {(['category', 'shop'] as const).map((option) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={rowsBy === option}
                        onClick={() => setRowsBy(option)}
                    >
                        {option === 'category' ? 'By category' : 'By shop'}
                    </button>
                ))}
                <span className="muted sales-scale">
                    Deeper blue is a better month for that row
                </span>
            </div>
            <div className="desk-scroll">
                <table className="sales-months">
                    <thead>
                        <tr>
                            <th aria-label={rowsBy} />
                            {sales.months.map((month) => (
                                <th key={month}>{month}</th>
                            ))}
                            <th>Total</th>
                            <th>vs last year</th>
                        </tr>
                    </thead>
                    <tbody>
                        {shown.map((row) => (
                            <tr
                                key={row.key}
                                className={row.child ? 'sales-child' : undefined}
                            >
                                <th scope="row">
                                    {row.group === undefined ? (
                                        row.name
                                    ) : (
                                        <button
                                            type="button"
                                            aria-expanded={open.includes(
                                                row.group
                                            )}
                                            onClick={() =>
                                                setOpen(
                                                    open.includes(row.group)
                                                        ? open.filter(
                                                              (group) =>
                                                                  group !==
                                                                  row.group
                                                          )
                                                        : [...open, row.group]
                                                )
                                            }
                                        >
                                            {row.name}
                                        </button>
                                    )}
                                </th>
                                {renderCells(row, true)}
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr>
                            <th scope="row">Total</th>
                            {renderCells(total, false)}
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );
}

export function ReceiptsPanel() {
    const { sales, report } = useReport();
    const time = (minute: number) =>
        [Math.floor(minute / 60), minute % 60]
            .map((part) => String(part).padStart(2, '0'))
            .join(':');
    return (
        <div className="desk-scroll">
            <table className="desk-wide">
                <thead>
                    <tr>
                        <th>Date</th>
                        <th>Shop</th>
                        <th>Product</th>
                        <th>Bought</th>
                        <th>Items</th>
                        <th>Total</th>
                        <th>Gross profit</th>
                    </tr>
                </thead>
                <tbody>
                    {report.latest.map((i) => (
                        <tr key={i}>
                            <td className="muted">
                                {dateOf(sales, sales.day[i]).toLocaleString(
                                    'en-GB',
                                    {
                                        day: 'numeric',
                                        month: 'short',
                                        timeZone: 'UTC',
                                    }
                                )}{' '}
                                {time(sales.minute[i])}
                            </td>
                            <td>{SHOPS[sales.shop[i]]}</td>
                            <td>{PRODUCTS[sales.product[i]].name}</td>
                            <td>{PLACES[sales.place[i]]}</td>
                            <td>{sales.items[i]}</td>
                            <td>£{sales.total[i].toFixed(2)}</td>
                            <td>
                                {sales.profit[i] < 0 && '−'}£
                                {Math.abs(sales.profit[i]).toFixed(2)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p>
                {report.receipts > report.latest.length
                    ? `The latest ${report.latest.length} of ${formatValue(
                          report.receipts,
                          'receipts'
                      )} receipts`
                    : report.receipts === 0 && 'No receipts'}
            </p>
        </div>
    );
}
