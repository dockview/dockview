import React from 'react';
import { type DockviewApi, DockviewReact } from 'dockview-react';
import { DeskTab, deskTheme } from '../desk/theme';
import { ByShopPanel, OverTimePanel } from './charts';
import { createSales, dateOf } from './data';
import {
    ByMonthPanel,
    FiltersPanel,
    ProductsPanel,
    ReceiptsPanel,
} from './panels';
import {
    buildReport,
    changeOf,
    type Filters,
    formatValue,
    type Measure,
    MEASURES,
    NO_FILTERS,
    ReportContext,
    type ReportState,
    useReport,
} from './report';
import '../desk/desk.scss';
import './salesDesk.scss';

const components = {
    filters: FiltersPanel,
    time: OverTimePanel,
    shops: ByShopPanel,
    products: ProductsPanel,
    months: ByMonthPanel,
    receipts: ReceiptsPanel,
};

function buildLayout(api: DockviewApi) {
    api.clear();
    const add = (
        id: keyof typeof components,
        title: string,
        options?: object
    ) => api.addPanel({ id, component: id, title, ...options });

    add('time', 'Over time');
    add('filters', 'Filters', {
        position: { referencePanel: 'time', direction: 'left' },
        initialWidth: 196,
    });
    add('months', 'By month', {
        position: { referencePanel: 'time', direction: 'below' },
        initialHeight: 282,
    });
    add('products', 'Products', {
        position: { referencePanel: 'time', direction: 'right' },
        initialWidth: 318,
    });
    // Tabs behind the first panel in their group.
    add('shops', 'Shop by shop', {
        position: { referencePanel: 'time' },
        inactive: true,
    });
    add('receipts', 'Receipts', {
        position: { referencePanel: 'months' },
        inactive: true,
    });
}

function ReportBar({ onReset }: { onReset: () => void }) {
    const { sales, report, measure, filters, setMeasure, clear } = useReport();
    const month = (day: number) =>
        dateOf(sales, day).toLocaleString('en-GB', {
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
        });
    const filtered = Object.values(filters).some((value) => value?.length);
    return (
        <div className="desk-bar">
            {(Object.keys(MEASURES) as Measure[]).map((option) => {
                const { now, before } = report.totals[option];
                return (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={option === measure}
                        className="sales-measure"
                        onClick={() => setMeasure(option)}
                    >
                        {MEASURES[option].label}
                        <b>
                            {formatValue(now, option)}
                            <span>{changeOf(now, before)}</span>
                        </b>
                    </button>
                );
            })}
            <span className="desk-note">
                Sample data, {month(sales.split)} to {month(sales.days - 1)}
            </span>
            {filtered && (
                <button type="button" className="desk-reset" onClick={clear}>
                    Clear filters
                </button>
            )}
            <button type="button" className="desk-reset" onClick={onReset}>
                Reset layout
            </button>
        </div>
    );
}

/**
 * The second live layout on the landing page: a sales report on made-up
 * figures. Picking something in one panel filters the others.
 */
export default function SalesDesk() {
    const [sales] = React.useState(() => createSales());
    const [measure, setMeasure] = React.useState<Measure>('sales');
    const [filters, setFilters] = React.useState<Filters>(NO_FILTERS);
    const api = React.useRef<DockviewApi>(null);

    const state = React.useMemo<ReportState>(
        () => ({
            sales,
            report: buildReport(sales, measure, filters),
            measure,
            filters,
            setMeasure,
            setWeeks: (weeks) => setFilters((from) => ({ ...from, weeks })),
            toggle: (filter, value) =>
                setFilters((from) => ({
                    ...from,
                    [filter]: from[filter].includes(value)
                        ? from[filter].filter((other) => other !== value)
                        : [...from[filter], value],
                })),
            clear: () => setFilters(NO_FILTERS),
        }),
        [sales, measure, filters]
    );

    return (
        <ReportContext.Provider value={state}>
            <div
                className="desk sales-desk"
                role="region"
                aria-label="Example reporting layout. Drag a tab to rearrange it."
            >
                <ReportBar onReset={() => api.current && buildLayout(api.current)} />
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
        </ReportContext.Provider>
    );
}
