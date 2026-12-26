import { createContext, useContext } from 'react';
import { CATEGORIES, dateOf, PLACES, PRODUCTS, type Sales, SHOPS } from './data';

export type Measure = 'sales' | 'profit' | 'items' | 'receipts';

export const MEASURES: Record<Measure, { label: string; money: boolean }> = {
    sales: { label: 'Sales', money: true },
    profit: { label: 'Gross profit', money: true },
    items: { label: 'Items sold', money: false },
    receipts: { label: 'Receipts', money: false },
};

/** What each filter picks from. An empty filter lets everything through. */
export interface Filters {
    shop: number[];
    category: number[];
    place: number[];
    product: number[];
    /** First and last week, both included. */
    weeks: [number, number] | null;
}

export type ListFilter = Exclude<keyof Filters, 'weeks'>;

export const NO_FILTERS: Filters = {
    shop: [],
    category: [],
    place: [],
    product: [],
    weeks: null,
};

export const WEEKS = 52;

/** This year's figures, with last year's to compare against. */
export interface Pair {
    now: Float64Array;
    before: Float64Array;
}

const pair = (length: number): Pair => ({
    now: new Float64Array(length),
    before: new Float64Array(length),
});

export interface Report {
    totals: Record<Measure, { now: number; before: number }>;
    /** By filter value, ignoring that filter, so the other values still show. */
    shop: Pair;
    category: Pair;
    place: Pair;
    product: Pair;
    weeks: Pair;
    /** One list of weeks after another, a list for each shop. */
    shopWeeks: Pair;
    /** The same for each product. */
    productWeeks: Pair;
    /** Product by month, and shop by month. Each row holds twelve months. */
    productMonths: Pair;
    shopMonths: Pair;
    /** The latest receipts, newest first, and how many there are in all. */
    latest: number[];
    receipts: number;
}

const LATEST = 150;

/** Week number of a day counted from the start of a year of figures. */
function weekOf(dayOfYear: number, length: number): number {
    // The odd day or two left over from 52 weeks come off the start.
    return Math.floor((dayOfYear - (length - WEEKS * 7)) / 7);
}

/** The first day of a week, counted from the start of the data. */
export function weekStart(sales: Sales, week: number): number {
    return sales.days - (WEEKS - week) * 7;
}

const maskOf = (picked: number[], length: number) =>
    Uint8Array.from({ length }, (_, i) =>
        picked.length === 0 || picked.includes(i) ? 1 : 0
    );

export function buildReport(
    sales: Sales,
    measure: Measure,
    filters: Filters
): Report {
    const shops = maskOf(filters.shop, SHOPS.length);
    const categories = maskOf(filters.category, CATEGORIES.length);
    const places = maskOf(filters.place, PLACES.length);
    const products = maskOf(filters.product, PRODUCTS.length);
    const [from, to] = filters.weeks ?? [-1, WEEKS];

    const totals = {
        sales: { now: 0, before: 0 },
        profit: { now: 0, before: 0 },
        items: { now: 0, before: 0 },
        receipts: { now: 0, before: 0 },
    };
    const report: Report = {
        totals,
        shop: pair(SHOPS.length),
        category: pair(CATEGORIES.length),
        place: pair(PLACES.length),
        product: pair(PRODUCTS.length),
        weeks: pair(WEEKS),
        shopWeeks: pair(WEEKS * SHOPS.length),
        productWeeks: pair(WEEKS * PRODUCTS.length),
        productMonths: pair(12 * PRODUCTS.length),
        shopMonths: pair(12 * SHOPS.length),
        latest: [],
        receipts: 0,
    };

    // The month of each day, counted from the first month of its year.
    const firstMonth = sales.start.getUTCMonth();
    const monthOf = Uint8Array.from({ length: sales.days }, (_, day) =>
        (dateOf(sales, day).getUTCMonth() - firstMonth + 12) % 12
    );

    for (let i = sales.count - 1; i >= 0; i--) {
        const day = sales.day[i];
        const isNow = day >= sales.split;
        const when = isNow ? 'now' : 'before';
        const week = isNow
            ? weekOf(day - sales.split, sales.days - sales.split)
            : weekOf(day, sales.split);
        const shop = sales.shop[i];
        const product = sales.product[i];
        const category = PRODUCTS[product].category;
        const place = sales.place[i];

        const shopOut = 1 - shops[shop];
        const categoryOut = 1 - categories[category];
        const placeOut = 1 - places[place];
        const productOut = 1 - products[product];
        const weekOut = week >= from && week <= to ? 0 : 1;
        const out = shopOut + categoryOut + placeOut + productOut + weekOut;
        if (out > 1 && !(out === 2 && weekOut && (shopOut || productOut))) {
            continue;
        }

        const value =
            measure === 'sales'
                ? sales.total[i]
                : measure === 'profit'
                  ? sales.profit[i]
                  : measure === 'items'
                    ? sales.items[i]
                    : 1;

        // Each panel ignores the filter that it sets.
        if (out === shopOut + weekOut && week >= 0) {
            report.shopWeeks[when][shop * WEEKS + week] += value;
        }
        if (out === productOut + weekOut && week >= 0) {
            report.productWeeks[when][product * WEEKS + week] += value;
        }
        if (out === weekOut && week >= 0) {
            report.weeks[when][week] += value;
        }
        if (out === shopOut) {
            report.shop[when][shop] += value;
        }
        if (out === categoryOut) {
            report.category[when][category] += value;
        }
        if (out === placeOut) {
            report.place[when][place] += value;
        }
        if (out === productOut) {
            report.product[when][product] += value;
        }
        if (out > 0) {
            continue;
        }

        const month = monthOf[day];
        report.productMonths[when][product * 12 + month] += value;
        report.shopMonths[when][shop * 12 + month] += value;
        totals.sales[when] += sales.total[i];
        totals.profit[when] += sales.profit[i];
        totals.items[when] += sales.items[i];
        totals.receipts[when] += 1;
        if (isNow) {
            report.receipts++;
            if (report.latest.length < LATEST) {
                report.latest.push(i);
            }
        }
    }
    return report;
}

export interface ReportState {
    sales: Sales;
    report: Report;
    measure: Measure;
    filters: Filters;
    setMeasure: (measure: Measure) => void;
    setWeeks: (weeks: Filters['weeks']) => void;
    /** Adds a value to a filter, or takes it out again. */
    toggle: (filter: ListFilter, value: number) => void;
    clear: () => void;
}

export const ReportContext = createContext<ReportState | null>(null);
export const useReport = () => useContext(ReportContext);

const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

export function formatValue(value: number, measure: Measure): string {
    const text = whole.format(Math.abs(value));
    const sign = value <= -0.5 ? '−' : '';
    return `${sign}${MEASURES[measure].money ? '£' : ''}${text}`;
}

/** 12,345 as 12.3k, for axes and table cells. */
export function formatShort(value: number, measure: Measure): string {
    const size = Math.abs(value);
    const text =
        size >= 1e6
            ? `${(size / 1e6).toFixed(size >= 1e7 ? 0 : 2)}m`
            : size >= 1000
              ? `${(size / 1000).toFixed(size >= 1e5 ? 0 : 1)}k`
              : whole.format(size);
    return `${value <= -0.5 ? '−' : ''}${MEASURES[measure].money ? '£' : ''}${text}`;
}

/** The change since last year, or nothing where there is no last year. */
export function changeOf(now: number, before: number): string | undefined {
    if (before <= 0 || now > before * 10) {
        return undefined;
    }
    const change = ((now / before - 1) * 100).toFixed(1);
    if (Number(change) === 0) {
        return '0.0%';
    }
    return `${change.replace('-', '−').replace(/^(?=\d)/, '+')}%`;
}
