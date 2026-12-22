import { type PanelApi, PanelApiImpl } from '../../api/panelApi';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { GridviewComponent } from '../../gridview/gridviewComponent';
import { GridviewPanel } from '../../gridview/gridviewPanel';
import type { Parameters } from '../../panel/types';
import { PaneviewComponent } from '../../paneview/paneviewComponent';
import { Orientation } from '../../splitview/splitview';
import { SplitviewComponent } from '../../splitview/splitviewComponent';
import { SplitviewPanel } from '../../splitview/splitviewPanel';

interface TestPanel {
    readonly params: Parameters | undefined;
    readonly api: Omit<PanelApi, 'setVisible'>;
}

interface TestLayout {
    add(params?: Parameters): void;
    panel(): TestPanel;
    toJSON(): unknown;
    fromJSON(data: any): void;
    dispose(): void;
}

const createPart = () => ({
    element: document.createElement('div'),
    init: () => {},
    layout: () => {},
    update: () => {},
    toJSON: () => ({}),
    dispose: () => {},
});

class TestGridviewPanel extends GridviewPanel {
    getComponent() {
        return createPart();
    }
}

class TestSplitviewPanel extends SplitviewPanel {
    getComponent() {
        return createPart();
    }
}

const root = () => document.createElement('div');

const layouts: Record<string, () => TestLayout> = {
    dockview: () => {
        const cut = new DockviewComponent(root(), {
            createComponent: createPart,
        });
        cut.layout(500, 500);
        return {
            add: (params) =>
                cut.addPanel({ id: 'panel', component: 'default', params }),
            panel: () => cut.getGroupPanel('panel')!,
            toJSON: () => cut.toJSON(),
            fromJSON: (data) => cut.fromJSON(data),
            dispose: () => cut.dispose(),
        };
    },
    gridview: () => {
        const cut = new GridviewComponent(root(), {
            proportionalLayout: true,
            orientation: Orientation.VERTICAL,
            createComponent: (options) =>
                new TestGridviewPanel(options.id, options.name),
        });
        cut.layout(500, 500);
        return {
            add: (params) =>
                cut.addPanel({ id: 'panel', component: 'default', params }),
            panel: () => cut.getPanel('panel') as TestGridviewPanel,
            toJSON: () => cut.toJSON(),
            fromJSON: (data) => cut.fromJSON(data),
            dispose: () => cut.dispose(),
        };
    },
    splitview: () => {
        const cut = new SplitviewComponent(root(), {
            orientation: Orientation.VERTICAL,
            createComponent: (options) =>
                new TestSplitviewPanel(options.id, options.name),
        });
        cut.layout(500, 500);
        return {
            add: (params) =>
                cut.addPanel({ id: 'panel', component: 'default', params }),
            panel: () => cut.getPanel('panel')!,
            toJSON: () => cut.toJSON(),
            fromJSON: (data) => cut.fromJSON(data),
            dispose: () => cut.dispose(),
        };
    },
    paneview: () => {
        const cut = new PaneviewComponent(root(), {
            createComponent: createPart,
        });
        cut.layout(500, 500);
        return {
            add: (params) =>
                cut.addPanel({
                    id: 'panel',
                    component: 'default',
                    title: 'panel',
                    params,
                }),
            panel: () => cut.getPanel('panel') as unknown as TestPanel,
            toJSON: () => cut.toJSON(),
            fromJSON: (data) => cut.fromJSON(data),
            dispose: () => cut.dispose(),
        };
    },
};

describe('panelApi', () => {
    describe.each(Object.keys(layouts))('%s getParameters', (type) => {
        let layout: TestLayout;

        beforeEach(() => {
            layout = layouts[type]();
        });

        afterEach(() => {
            layout.dispose();
        });

        test('returns the params the panel was added with', () => {
            layout.add({ a: 1 });

            expect(layout.panel().api.getParameters()).toEqual({ a: 1 });
        });

        test('is empty for a panel added without params', () => {
            layout.add();

            expect(layout.panel().api.getParameters()).toEqual({});
        });

        test('returns the merged params after a partial update', () => {
            layout.add({ a: 1 });
            const panel = layout.panel();

            panel.api.updateParameters({ b: 2 });

            expect(panel.api.getParameters()).toEqual({ a: 1, b: 2 });
            expect(panel.api.getParameters()).toBe(panel.params);
        });

        test('omits a param that was updated to undefined', () => {
            layout.add({ a: 1, b: 2 });
            const { api } = layout.panel();

            api.updateParameters({ a: undefined });

            expect(Object.keys(api.getParameters())).toEqual(['b']);
        });

        test('returns the restored params after fromJSON', () => {
            layout.add({ a: 1 });
            const state = JSON.parse(JSON.stringify(layout.toJSON()));

            layout.fromJSON(state);

            expect(layout.panel().api.getParameters()).toEqual({ a: 1 });
        });

        test('is merged inside onDidParametersChange, which reports the change', () => {
            layout.add({ a: 1 });
            const { api } = layout.panel();
            const calls: Parameters[] = [];
            const disposable = api.onDidParametersChange((event) => {
                calls.push({ event, params: api.getParameters() });
            });

            api.updateParameters({ b: 2 });

            expect(calls).toEqual([
                { event: { b: 2 }, params: { a: 1, b: 2 } },
            ]);
            disposable.dispose();
        });
    });

    test('getParameters is empty before the api is attached to a panel', () => {
        const api = new PanelApiImpl('panel', 'default');

        expect(api.getParameters()).toEqual({});
        api.dispose();
    });

    test('dockview getParameters returns the restored params of a reused panel', () => {
        const cut = new DockviewComponent(root(), {
            createComponent: createPart,
        });
        cut.layout(500, 500);
        const panel = cut.addPanel({
            id: 'panel',
            component: 'default',
            params: { a: 1 },
        });
        const state = JSON.parse(JSON.stringify(cut.toJSON()));
        panel.api.updateParameters({ a: 2, b: 2 });

        cut.fromJSON(state, { reuseExistingPanels: true });

        expect(cut.getGroupPanel('panel')).toBe(panel);
        expect(panel.api.getParameters()).toEqual({ a: 1 });
        cut.dispose();
    });
});
