import React from 'react';
import type {
    AddPanelOptions,
    DockviewApi,
    FloatingGroupOptions,
    IDockviewPanelProps,
} from 'dockview-react';
import { Canvas, type Draw, line } from '../desk/canvas';
import { drawLine } from './charts';
import { CATEGORIES, PRODUCTS } from './data';
import { changeOf, formatValue, useReport, WEEKS } from './report';

/** Shows the panel for a product, adding it to the layout the first time. */
export function openProduct(
    api: DockviewApi,
    product: number,
    floating: FloatingGroupOptions = {
        // Each one opens a little further along than the last.
        x: 300 + (api.panels.length % 6) * 28,
        y: 90 + (api.panels.length % 6) * 24,
        width: 290,
        height: 212,
    }
) {
    const id = `product-${product}`;
    const existing = api.getPanel(id);
    if (existing) {
        existing.api.setActive();
        return;
    }
    // Later products join the first as tabs.
    const other = api.panels.find((panel) => panel.id.startsWith('product-'));
    api.addPanel({
        id,
        component: 'product',
        title: PRODUCTS[product].name,
        params: { product, closable: true },
        ...(other
            ? { position: { referencePanel: other.id } }
            : { floating }),
    } as AddPanelOptions);
}

export function ProductPanel({
    api,
    params: { product },
}: IDockviewPanelProps<{ product: number }>) {
    const { report, measure } = useReport();
    const now = report.product.now[product];
    const change = changeOf(now, report.product.before[product]);
    const weeks = [product * WEEKS, (product + 1) * WEEKS] as const;
    const { category, price } = PRODUCTS[product];

    const draw: Draw = (context, width, height, color) => {
        const lines = [
            report.productWeeks.before.slice(...weeks),
            report.productWeeks.now.slice(...weeks),
        ];
        const max = Math.max(1, ...lines[0], ...lines[1]);
        const toX = (week: number) => 14 + (week / (WEEKS - 1)) * (width - 28);
        const toY = (value: number) =>
            height - 12 - (Math.max(0, value) / max) * (height - 20);
        context.strokeStyle = color('border');
        context.lineWidth = 1;
        line(context, 14, height - 11.5, width - 14, height - 11.5);
        context.lineJoin = 'round';
        context.lineWidth = 1.5;
        context.strokeStyle = color('before');
        drawLine(context, lines[0], toX, toY);
        context.lineWidth = 2;
        context.strokeStyle = color('series');
        drawLine(context, lines[1], toX, toY);
    };

    return (
        <div className="desk-panel">
            <div className="sales-product">
                <strong>{formatValue(now, measure)}</strong>
                <span className="muted">
                    {change && `${change} on last year`}
                </span>
                <span className="muted">
                    {CATEGORIES[category]}, £{price} each
                </span>
            </div>
            <div className="desk-canvas">
                <Canvas draw={draw} api={api} />
            </div>
        </div>
    );
}
