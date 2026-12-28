import {
    createGridview,
    createPaneview,
    createSplitview,
} from '../api/entryPoints';
import { GridviewPanel } from '../gridview/gridviewPanel';
import { Orientation } from '../splitview/splitview';
import { SplitviewPanel } from '../splitview/splitviewPanel';

const part = () => ({
    element: document.createElement('div'),
    init: () => {},
    update: () => {},
    dispose: () => {},
});

class TestSplitviewPanel extends SplitviewPanel {
    getComponent() {
        return part();
    }
}

class TestGridviewPanel extends GridviewPanel {
    getComponent() {
        return part();
    }
}

// the three APIs have no type in common
const VIEWS: Record<string, () => any> = {
    splitview: () =>
        createSplitview(document.createElement('div'), {
            orientation: Orientation.HORIZONTAL,
            createComponent: ({ id, name }) => new TestSplitviewPanel(id, name),
        }),
    gridview: () =>
        createGridview(document.createElement('div'), {
            orientation: Orientation.HORIZONTAL,
            createComponent: ({ id, name }) => new TestGridviewPanel(id, name),
        }),
    paneview: () =>
        createPaneview(document.createElement('div'), {
            createComponent: part,
        }),
};
const sizesOf = (view: string, api: any) =>
    api.panels.map(({ width, height }: { width: number; height: number }) =>
        view === 'paneview' ? height : width
    );
const LIMITS: Record<string, object> = {
    'a maximum': { maximumSize: 200, maximumWidth: 200, maximumBodySize: 200 },
    'a minimum': { minimumSize: 700, minimumWidth: 700, minimumBodySize: 700 },
};
const REST: Record<string, (api: any) => void> = {
    alone: () => {},
    'beside another': (api) => add(api, 'b'),
    'beside a hidden one': (api) => {
        add(api, 'b');
        api.getPanel('b').api.setVisible(false);
    },
};

const add = (api: any, id: string, options: object = {}) =>
    api.addPanel({
        id,
        component: 'x',
        title: id,
        isExpanded: true,
        ...(api.panels.length && {
            position: { referencePanel: 'a', direction: 'right' },
        }),
        ...options,
    });

/** A panel keeps to its size limits, also right after a layout is loaded. */
describe.each(Object.keys(VIEWS))('size limits in a %s', (view) => {
    const cells = Object.keys(LIMITS).flatMap((limit) =>
        Object.keys(REST).map((rest) => [limit, rest] as const)
    );

    test.each(cells)('loading a panel with %s, %s', (limit, rest) => {
        const api = VIEWS[view]();
        api.layout(1000, 1000);
        add(api, 'a', LIMITS[limit]);
        REST[rest](api);
        api.layout(1000, 1000);
        const layout = JSON.parse(JSON.stringify(api.toJSON()));

        const other = VIEWS[view]();
        other.layout(1000, 1000);
        other.fromJSON(layout);

        expect(sizesOf(view, other)).toEqual(sizesOf(view, api));
        expect(JSON.parse(JSON.stringify(other.toJSON()))).toEqual(layout);
    });

    if (view !== 'paneview') {
        test.each(cells)('setting %s, %s', (limit, rest) => {
            const api = VIEWS[view]();
            api.layout(1000, 1000);
            add(api, 'a');
            REST[rest](api);

            api.getPanel('a').api.setConstraints(LIMITS[limit]);

            const sizes = sizesOf(view, api);
            api.layout(1200, 1200);
            api.layout(1000, 1000);
            expect(sizes).toEqual(sizesOf(view, api));
        });
    }

    test('a hidden panel keeps its size as the others are laid out again', () => {
        const api = VIEWS[view]();
        api.layout(1000, 1000);
        add(api, 'a', LIMITS['a maximum']);
        REST['beside a hidden one'](api);
        const before = JSON.stringify(api.toJSON());

        for (let i = 0; i < 3; i++) {
            api.layout(1200, 1200);
            api.layout(1000, 1000);
        }

        expect(JSON.stringify(api.toJSON())).toBe(before);
    });
});
