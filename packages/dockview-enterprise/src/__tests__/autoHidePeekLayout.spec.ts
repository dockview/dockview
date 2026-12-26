import { fireEvent } from '@testing-library/dom';
import {
    DockviewComponent,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
} from 'dockview-core';

type Size = { width: number; height: number };

describe('auto-hide peek layout (DV-139)', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    /** `api.width/height` each time a panel reported `isVisible: true`. */
    let sizeWhenShown: Record<string, Size[]>;
    /** The last `layout()` call each panel's renderer received. */
    let lastLayout: Record<string, Size>;
    /** Every `layout()` call each panel's renderer received. */
    let layouts: Record<string, Size[]>;

    class Recorder implements IContentRenderer {
        readonly element = document.createElement('div');

        constructor(private readonly id: string) {}

        init(params: GroupPanelPartInitParameters): void {
            sizeWhenShown[this.id] = [];
            layouts[this.id] = [];
            params.api.onDidVisibilityChange((event) => {
                if (event.isVisible) {
                    sizeWhenShown[this.id].push({
                        width: params.api.width,
                        height: params.api.height,
                    });
                }
            });
        }

        layout(width: number, height: number): void {
            lastLayout[this.id] = { width, height };
            layouts[this.id].push({ width, height });
        }
    }

    let strip: Size;
    const EXPANDED = 200;

    beforeEach(() => {
        sizeWhenShown = {};
        lastLayout = {};
        layouts = {};
        strip = { width: 35, height: 800 };
        container = document.createElement('div');
        document.body.appendChild(container);

        dockview = new DockviewComponent(container, {
            createComponent: (options) => new Recorder(options.id),
            autoHideEdgeGroups: true,
        });
        dockview.layout(1000, 1000);
        dockview.addEdgeGroup('left', {
            id: 'edge-left',
            initialSize: EXPANDED,
        });
        for (const id of ['p1', 'p2']) {
            dockview.addPanel({
                id,
                component: 'x',
                position: { referenceGroup: 'edge-left', direction: 'within' },
            });
        }
        dockview.autoHideEdgeGroup('left');
        // only record what happens from the collapsed strip on
        sizeWhenShown = { p1: [], p2: [] };
        layouts = { p1: [], p2: [] };

        // jsdom has no layout: give the strip a size so the peek has one.
        const stripElement = dockview.getEdgeGroupPanel('left')?.element;
        jest.spyOn(
            Element.prototype,
            'getBoundingClientRect'
        ).mockImplementation(function (this: Element) {
            return this === stripElement
                ? new DOMRect(0, 0, strip.width, strip.height)
                : new DOMRect(0, 0, 0, 0);
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
        dockview.dispose();
        container.remove();
    });

    function peekContentSize(): Size {
        const clip =
            container.ownerDocument.querySelector<HTMLElement>(
                '.dv-edge-peek-clip'
            );
        if (!clip) {
            throw new Error('no peek');
        }
        return {
            width: Number.parseFloat(clip.style.width),
            height: Number.parseFloat(clip.style.height),
        };
    }

    function tabs(): HTMLElement[] {
        return Array.from(
            dockview
                .getEdgeGroupPanel('left')
                ?.element.querySelectorAll<HTMLElement>('.dv-tab') ?? []
        );
    }

    test('a peeked panel reports the peek size when it reports visible', () => {
        fireEvent.click(tabs()[1]);

        const size = peekContentSize();
        expect(size.width).toBe(EXPANDED);
        expect(sizeWhenShown.p2).toEqual([size]);
        expect(lastLayout.p2).toEqual(size);
    });

    test.each([
        ['right', { width: 35, height: 800 }],
        ['top', { width: 800, height: 35 }],
        ['bottom', { width: 800, height: 35 }],
    ] as const)('a peek on the %s edge lays its panel out at the peek size', (position, rect) => {
        dockview.addEdgeGroup(position, {
            id: `edge-${position}`,
            initialSize: EXPANDED,
        });
        const id = `p-${position}`;
        dockview.addPanel({
            id,
            component: 'x',
            position: {
                referenceGroup: `edge-${position}`,
                direction: 'within',
            },
        });
        dockview.autoHideEdgeGroup(position);
        const edgeStrip = dockview.getEdgeGroupPanel(position)?.element;
        jest.spyOn(
            Element.prototype,
            'getBoundingClientRect'
        ).mockImplementation(function (this: Element) {
            return this === edgeStrip
                ? new DOMRect(0, 0, rect.width, rect.height)
                : new DOMRect(0, 0, 0, 0);
        });

        dockview.peekEdgeGroup(position, true);

        const size = peekContentSize();
        expect(size.width).toBeGreaterThan(0);
        expect(size.height).toBeGreaterThan(0);
        expect(lastLayout[id]).toEqual(size);
    });

    test('peeking an inactive panel lays it out only at the peek size', () => {
        fireEvent.click(tabs()[0]);

        const size = peekContentSize();
        expect(layouts.p1.length).toBeGreaterThan(0);
        expect(layouts.p1).toEqual(layouts.p1.map(() => size));
    });

    test('switching the peeked panel lays the new one out at the peek size', () => {
        fireEvent.click(tabs()[1]);
        fireEvent.click(tabs()[0]);

        const size = peekContentSize();
        expect(sizeWhenShown.p1).toEqual([size]);
        expect(lastLayout.p1).toEqual(size);
    });

    test('laying the dock out again keeps the peek size', () => {
        fireEvent.click(tabs()[1]);
        const size = peekContentSize();

        dockview.layout(1000, 1000);

        expect(lastLayout.p2).toEqual(size);
        expect(dockview.getGroupPanel('p2')?.api.width).toBe(size.width);
    });

    test('a peek resized with the dock lays the panel out at the new size', () => {
        fireEvent.click(tabs()[1]);
        const before = peekContentSize();

        strip = { width: 35, height: 600 };
        dockview.layout(1000, 800);

        const after = peekContentSize();
        expect(after.height).toBeLessThan(before.height);
        expect(lastLayout.p2).toEqual(after);
    });

    test('resizing the group while it peeks resizes the peek', () => {
        fireEvent.click(tabs()[1]);
        layouts.p2 = [];

        dockview.getEdgeGroup('left')?.setSize({ width: EXPANDED + 60 });

        const size = peekContentSize();
        expect(size.width).toBe(EXPANDED + 60);
        expect(layouts.p2).toEqual([size]);
        expect(dockview.getEdgeGroup('left')?.isCollapsed()).toBe(true);
    });

    test('closing the peek lays the panel out at the strip size again', () => {
        const stripSize = lastLayout.p2;
        fireEvent.click(tabs()[1]);
        expect(lastLayout.p2).not.toEqual(stripSize);

        fireEvent.click(tabs()[1]);

        expect(lastLayout.p2).toEqual(stripSize);
    });

    /** The layouts `p2` receives when the left edge group expands without a
     *  peek: each at the docked size. */
    function plainExpandLayouts(): Size[] {
        layouts = { p1: [], p2: [] };
        dockview.pinEdgeGroup('left');
        const plain = layouts.p2.slice();
        dockview.autoHideEdgeGroup('left');
        return plain;
    }

    test('pinning a peek lays the panel out only at the docked size', () => {
        const plain = plainExpandLayouts();
        expect(plain.length).toBeGreaterThan(0);
        expect(plain[0].width).toBe(EXPANDED);
        fireEvent.click(tabs()[1]);
        layouts.p2 = [];

        const pin =
            container.ownerDocument.querySelector<HTMLElement>(
                '.dv-edge-peek-pin'
            );
        if (!pin) {
            throw new Error('no pin button');
        }
        pin.click();

        expect(dockview.getEdgeGroup('left')?.isCollapsed()).toBe(false);
        expect(layouts.p2).toEqual(plain);
    });

    test('expanding from a peek lays the panel out only at the docked size', () => {
        const plain = plainExpandLayouts();
        fireEvent.click(tabs()[1]);
        layouts.p2 = [];

        dockview.getEdgeGroup('left')?.expand();

        expect(layouts.p2).toEqual(plain);
    });
});
