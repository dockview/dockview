import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewPanelRenderer } from '../../overlay/overlayRenderContainer';
import type { IContentRenderer } from '../../dockview/types';
import type { IDockviewPanel } from '../../dockview/dockviewPanel';
import { _resetMissingModuleWarnings } from '../../dockview/modules';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

function create(defaultRenderer?: DockviewPanelRenderer): DockviewComponent {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
        defaultRenderer,
    });
    dockview.layout(1000, 800);
    return dockview;
}

/** Mounted the `'always'` way: in the overlay render container. */
const inOverlay = (panel: IDockviewPanel) =>
    !!panel.view.content.element.closest('.dv-render-overlay');

/**
 * Without the LazyRendering module (dockview-enterprise), `'lazy'` renders as
 * `'always'` and says which module it needs.
 */
describe("renderer: 'lazy' without the LazyRendering module", () => {
    let consoleError: jest.SpyInstance;

    beforeEach(() => {
        _resetMissingModuleWarnings();
        consoleError = jest
            .spyOn(console, 'error')
            .mockImplementation(() => undefined);
    });

    afterEach(() => {
        consoleError.mockRestore();
    });

    const messages = () => consoleError.mock.calls.map((call) => call[0]);

    test('defaultRenderer creates every panel and keeps hidden ones mounted', () => {
        const dockview = create('lazy');
        const a = dockview.addPanel({ id: 'a', component: 'x' });
        const b = dockview.addPanel({ id: 'b', component: 'x' });

        expect(a.api.isContentCreated).toBe(true);
        expect(b.api.isContentCreated).toBe(true);
        expect(inOverlay(a)).toBe(true);
        expect(messages()).toEqual([
            expect.stringMatching(/defaultRenderer: 'lazy'.*LazyRendering/),
        ]);
        dockview.dispose();
    });

    test("a panel's own renderer logs the same, once", () => {
        const dockview = create();
        const a = dockview.addPanel({
            id: 'a',
            component: 'x',
            renderer: 'lazy',
        });
        const b = dockview.addPanel({ id: 'b', component: 'x' });
        b.api.setRenderer('lazy');

        expect(a.api.renderer).toBe('lazy');
        expect(inOverlay(a)).toBe(true);
        expect(messages()).toEqual([
            expect.stringMatching(/renderer: 'lazy'.*LazyRendering/),
        ]);
        dockview.dispose();
    });

    test('setRenderer logs it for a panel created with another renderer', () => {
        const dockview = create();
        const a = dockview.addPanel({ id: 'a', component: 'x' });
        _resetMissingModuleWarnings();

        a.api.setRenderer('lazy');

        expect(messages()).toEqual([
            expect.stringMatching(/renderer: 'lazy'.*LazyRendering/),
        ]);
        dockview.dispose();
    });

    test('a reused panel the restored layout makes lazy logs it', () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        const json = dockview.toJSON();
        json.panels.a = { ...json.panels.a, renderer: 'lazy' };
        _resetMissingModuleWarnings();

        dockview.fromJSON(json, { reuseExistingPanels: true });

        expect(dockview.getGroupPanel('a')?.api.renderer).toBe('lazy');
        expect(messages()).toEqual([
            expect.stringMatching(/renderer: 'lazy'.*LazyRendering/),
        ]);
        dockview.dispose();
    });

    test('an inactive lazy panel added to a group is rendered like always', () => {
        const dockview = create('lazy');
        dockview.addPanel({ id: 'a', component: 'x' });
        const b = dockview.addPanel({
            id: 'b',
            component: 'x',
            inactive: true,
        });

        expect(inOverlay(b)).toBe(true);
        dockview.dispose();
    });

    test('a lazy panel round-trips through toJSON', () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x', renderer: 'lazy' });

        const json = dockview.toJSON();
        dockview.fromJSON(json);

        expect(json.panels.a.renderer).toBe('lazy');
        expect(dockview.getGroupPanel('a')?.api.renderer).toBe('lazy');
        dockview.dispose();
    });
});
