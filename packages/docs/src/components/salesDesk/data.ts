/**
 * Two years of made-up sales for a small chain of bike shops. Every figure in
 * the report is added up from these rows.
 */

export const SHOPS = ['Bristol', 'Leeds', 'Glasgow', 'Cardiff', 'Norwich'];
/** Opened part way through last year. */
export const NEW_SHOP = SHOPS.indexOf('Norwich');
export const CATEGORIES = [
    'Bikes',
    'Parts',
    'Accessories',
    'Clothing',
    'Workshop',
];
export const PLACES = ['In shop', 'Online'];

interface Product {
    name: string;
    category: number;
    price: number;
    /** Share of the price that is profit. */
    margin: number;
    /** How often it sells, next to the others. */
    weight: number;
    /** Sells above its average in summer (1) or in winter (-1). */
    season: number;
    /** Change in how often it sells over a year. */
    growth: number;
}

const product = (
    name: string,
    category: number,
    price: number,
    margin: number,
    weight: number,
    season: number,
    growth: number
): Product => ({ name, category, price, margin, weight, season, growth });

export const PRODUCTS: Product[] = [
    product('Hybrid commuter', 0, 649, 0.27, 3.1, 0.55, 0.04),
    product('Electric step-through', 0, 1895, 0.22, 1.05, 0.4, 0.38),
    product('Steel tourer', 0, 1240, 0.29, 0.75, 0.6, -0.06),
    product('Gravel bike', 0, 1450, 0.25, 0.8, 0.5, 0.12),
    product('Kids 20"', 0, 279, 0.24, 2.3, 0.35, -0.11),
    product('Folding bike', 0, 985, 0.23, 0.6, 0.3, 0.03),
    product('Inner tube', 1, 6.5, 0.61, 38, 0.3, 0.02),
    product('Folding tyre', 1, 38, 0.42, 13, 0.25, 0.05),
    product('Brake pads', 1, 14, 0.52, 15, -0.05, 0.01),
    product('Chain', 1, 27, 0.46, 9.5, 0, 0.07),
    product('Wheel, 700c', 1, 145, 0.34, 1.9, 0.1, -0.09),
    product('Saddle', 1, 62, 0.44, 2.9, 0.3, -0.02),
    product('Helmet', 2, 58, 0.45, 8.2, 0.4, 0.03),
    product('D-lock', 2, 46, 0.48, 7.4, 0.15, 0.09),
    product('Light set', 2, 42, 0.51, 10, -0.8, 0.06),
    product('Mudguards', 2, 34, 0.49, 5.1, -0.6, -0.04),
    product('Pannier', 2, 72, 0.43, 3.6, 0.25, 0.14),
    product('Track pump', 2, 36, 0.47, 3.9, 0.1, -0.07),
    product('Rain jacket', 3, 115, 0.5, 3.4, -0.55, 0.08),
    product('Merino jersey', 3, 85, 0.54, 2.6, -0.2, -0.05),
    product('Winter gloves', 3, 32, 0.56, 5.6, -0.95, 0.02),
    product('Bib shorts', 3, 78, 0.53, 2.4, 0.75, -0.13),
    product('Full service', 4, 129, 0.63, 5.4, 0.45, 0.16),
    product('Basic service', 4, 65, 0.66, 8.8, 0.4, 0.05),
    product('Puncture repair', 4, 16, 0.71, 14, 0.2, -0.03),
    product('Wheel truing', 4, 28, 0.7, 4.2, 0.1, 0.01),
];

/** Rows are held in columns, oldest first, to keep adding them up quick. */
export interface Sales {
    count: number;
    /** Days since `start`. */
    day: Uint16Array;
    minute: Uint16Array;
    shop: Uint8Array;
    product: Uint8Array;
    place: Uint8Array;
    items: Uint8Array;
    total: Float32Array;
    profit: Float32Array;
    /** First day of last year's figures. */
    start: Date;
    /** Days from `start` to the first day of this year's figures. */
    split: number;
    days: number;
    /** The twelve months of this year's figures. */
    months: string[];
}

const DAY = 24 * 60 * 60_000;

/** A small seeded generator, so everyone sees the same shape of year. */
function createRandom(seed: number) {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

/** The last 24 full months. */
export function createSales(now = new Date()): Sales {
    const random = createRandom(20);
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const start = new Date(Date.UTC(year - 2, month, 1));
    const split = (Date.UTC(year - 1, month, 1) - start.getTime()) / DAY;
    const days = (Date.UTC(year, month, 1) - start.getTime()) / DAY;

    const shopSize = [23, 19, 15, 11, 9];
    const newShopOpened = 171;
    const weekdays = [0.75, 0.62, 0.7, 0.78, 0.86, 1.08, 1.85];
    const rows: number[][] = [];
    // Good and bad spells last a week or two.
    let spell = 1;

    for (let day = 0; day < days; day++) {
        const date = new Date(start.getTime() + day * DAY);
        const dayOfYear =
            (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / DAY;
        // 1 in early June and -1 in early December.
        const summer = Math.cos(((dayOfYear - 158) / 365) * 2 * Math.PI);
        spell += (1 - spell) * 0.12 + (random() - 0.5) * 0.16;

        let trade = spell * (1 + 0.24 * summer) * weekdays[date.getUTCDay()];
        const monthOfYear = date.getUTCMonth();
        const dayOfMonth = date.getUTCDate();
        if (monthOfYear === 10 && dayOfMonth >= 23 && dayOfMonth <= 30) {
            trade *= 1.75; // Black Friday
        } else if (monthOfYear === 11 && dayOfMonth >= 6 && dayOfMonth < 24) {
            trade *= 1.55;
        } else if (monthOfYear === 11 && dayOfMonth >= 25 && dayOfMonth < 27) {
            trade *= 0.05;
        }

        const years = day / 365;
        let sum = 0;
        const odds = PRODUCTS.map(
            ({ weight, season, growth }) =>
                (sum +=
                    weight *
                    (1 + season * summer * 0.9) *
                    (1 + growth) ** years)
        );

        for (let shop = 0; shop < SHOPS.length; shop++) {
            let busy = shopSize[shop] * trade * (0.8 + random() * 0.4);
            if (shop === NEW_SHOP) {
                busy *= Math.min(1.25, Math.max(0, (day - newShopOpened) / 130));
            } else if (shop === 2) {
                busy *= 1 - 0.07 * years;
            }
            const count = Math.floor(busy + random());
            for (let i = 0; i < count; i++) {
                const pick = random() * sum;
                const index = odds.findIndex((odd) => odd >= pick);
                const { price, margin, category } = PRODUCTS[index];
                const several = price < 50 && category !== 4 && random() < 0.28;
                const items = several ? 2 + Math.floor(random() * 2.4) : 1;
                const discount =
                    random() < 0.14 ? [0.05, 0.1, 0.1, 0.2][(random() * 4) | 0] : 0;
                const total =
                    Math.round(price * items * (1 - discount) * 100) / 100;
                const online =
                    category !== 4 && random() < (category === 0 ? 0.12 : 0.31);
                rows.push([
                    day,
                    // 9:00 to 17:59, and later online
                    online
                        ? 7 * 60 + Math.floor(random() * 16 * 60)
                        : 9 * 60 + Math.floor(((random() + random()) / 2) * 540),
                    shop,
                    index,
                    online ? 1 : 0,
                    items,
                    total,
                    total - price * items * (1 - margin),
                ]);
            }
        }
    }

    rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const column = <T extends { [index: number]: number }>(
        type: new (length: number) => T,
        index: number
    ): T => {
        const values = new type(rows.length);
        rows.forEach((row, i) => (values[i] = row[index]));
        return values;
    };

    return {
        count: rows.length,
        day: column(Uint16Array, 0),
        minute: column(Uint16Array, 1),
        shop: column(Uint8Array, 2),
        product: column(Uint8Array, 3),
        place: column(Uint8Array, 4),
        items: column(Uint8Array, 5),
        total: column(Float32Array, 6),
        profit: column(Float32Array, 7),
        start,
        split,
        days,
        months: Array.from({ length: 12 }, (_, i) =>
            new Date(Date.UTC(year - 1, month + i, 1)).toLocaleString('en-GB', {
                month: 'short',
                timeZone: 'UTC',
            })
        ),
    };
}

export function dateOf(sales: Sales, day: number): Date {
    return new Date(sales.start.getTime() + day * DAY);
}
