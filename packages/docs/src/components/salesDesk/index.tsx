import React from 'react';
import {
    type AddPanelOptions,
    type DockviewApi,
    DockviewReact,
} from 'dockview-react';
import {
    clearLayout,
    GroupActions,
    inMiddle,
    type Layout,
    LayoutBar,
    usePopoutTheme,
} from '../desk/layouts';
import { createDeskTheme, DeskTab } from '../desk/theme';
import { ByShopPanel, OverTimePanel } from './charts';
import { createSales, dateOf } from './data';
import {
    ByMonthPanel,
    FiltersPanel,
    ProductsPanel,
    ReceiptsPanel,
} from './panels';
import { openProduct, ProductPanel } from './product';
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

const theme = createDeskTheme('sales-desk');

const components = {
    filters: FiltersPanel,
    time: OverTimePanel,
    shops: ByShopPanel,
    products: ProductsPanel,
    months: ByMonthPanel,
    receipts: ReceiptsPanel,
    product: ProductPanel,
};

const add = (
    api: DockviewApi,
    id: Exclude<keyof typeof components, 'product'>,
    options?: Partial<AddPanelOptions>
) =>
    api.addPanel({
        id,
        component: id,
        title: TITLES[id],
        ...options,
    } as AddPanelOptions);

const TITLES = {
    filters: 'Filters',
    time: 'Over time',
    shops: 'Shop by shop',
    products: 'Products',
    months: 'By month',
    receipts: 'Receipts',
};

function addFilters(api: DockviewApi, collapsed: boolean) {
    api.addEdgeGroup('left', {
        id: 'left',
        initialSize: 220,
        minimumSize: 160,
        collapsed,
    });
    add(api, 'filters', { position: { referenceGroup: 'left' } });
}

const LAYOUTS: Layout[] = [
    {
        name: 'Overview',
        build: (api) => {
            clearLayout(api);
            addFilters(api, false);
            add(api, 'time', inMiddle);
            add(api, 'months', {
                position: { referencePanel: 'time', direction: 'below' },
                initialHeight: 250,
            });
            add(api, 'products', {
                position: { referencePanel: 'time', direction: 'right' },
                initialWidth: 318,
            });
            add(api, 'shops', {
                position: { referencePanel: 'time' },
                inactive: true,
            });
            add(api, 'receipts', {
                position: { referencePanel: 'months' },
                inactive: true,
            });
            openProduct(api, 0, { x: 400, y: 290, width: 290, height: 190 });
        },
    },
    {
        name: 'Shops',
        build: (api) => {
            clearLayout(api);
            addFilters(api, false);
            add(api, 'shops', inMiddle);
            add(api, 'months', {
                position: { referencePanel: 'shops', direction: 'below' },
                initialHeight: 220,
            });
            add(api, 'time', {
                position: { referencePanel: 'shops', direction: 'right' },
                initialWidth: 460,
            });
            add(api, 'products', {
                position: { referencePanel: 'months' },
                inactive: true,
            });
            add(api, 'receipts', {
                position: { referencePanel: 'months' },
                inactive: true,
            });
        },
    },
    {
        name: 'Tables',
        build: (api) => {
            clearLayout(api);
            addFilters(api, true);
            add(api, 'months', inMiddle);
            add(api, 'receipts', {
                position: { referencePanel: 'months', direction: 'below' },
                initialHeight: 230,
            });
            add(api, 'products', {
                position: { referencePanel: 'receipts', direction: 'right' },
                initialWidth: 330,
            });
            add(api, 'time', {
                position: { referencePanel: 'months' },
                inactive: true,
            });
            add(api, 'shops', {
                position: { referencePanel: 'months' },
                inactive: true,
            });
        },
    },
];

function ReportBar() {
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
    const [api, setApi] = React.useState<DockviewApi>();
    usePopoutTheme(api);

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
                className="desk desk-frame sales-desk"
                role="region"
                aria-label="Example reporting layout. Drag a tab to rearrange it."
            >
                <LayoutBar
                    api={api}
                    layouts={LAYOUTS}
                    storageKey="dockview-landing-reporting"
                />
                <ReportBar />
                <div className="desk-dock">
                    <DockviewReact
                        theme={theme}
                        components={components}
                        defaultTabComponent={DeskTab}
                        rightHeaderActionsComponent={GroupActions}
                        floatingGroupDragHandle="tabbar"
                        onReady={(event) => {
                            LAYOUTS[0].build(event.api);
                            setApi(event.api);
                        }}
                    />
                </div>
            </div>
        </ReportContext.Provider>
    );
}
