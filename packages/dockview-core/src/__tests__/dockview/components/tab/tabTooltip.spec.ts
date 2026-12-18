import { DockviewComponent } from '../../../../dockview/dockviewComponent';
import {
    IContentRenderer,
    ITabRenderer,
    TabPartInitParameters,
} from '../../../../dockview/types';
import { DockviewOptions } from '../../../../dockview/options';
import { isLabelTruncated } from '../../../../dockview/components/tab/tabTooltip';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
}

/** A custom tab that keeps its init params so tests can call setTooltip. */
class CustomTab implements ITabRenderer {
    static instances: CustomTab[] = [];
    element = document.createElement('div');
    params!: TabPartInitParameters;
    constructor() {
        CustomTab.instances.push(this);
    }
    init(params: TabPartInitParameters): void {
        this.params = params;
        this.element.textContent = params.title;
    }
}

/** jsdom has no layout: fake a label's overflow. */
function fakeOverflow(
    el: HTMLElement,
    scroll: number,
    client: number,
    axis: 'width' | 'height' = 'width'
): void {
    const [s, c] =
        axis === 'width'
            ? ['scrollWidth', 'clientWidth']
            : ['scrollHeight', 'clientHeight'];
    Object.defineProperty(el, s, { configurable: true, value: scroll });
    Object.defineProperty(el, c, { configurable: true, value: client });
}

describe('tab tooltips', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    function create(options: Partial<DockviewOptions> = {}): void {
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            createTabComponent: (o) =>
                o.name === 'custom' ? new CustomTab() : undefined,
            ...options,
        });
        dockview.layout(800, 600);
    }

    function tabOf(id: string): HTMLElement {
        return container.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        )!;
    }

    function hover(id: string): string | null {
        const tab = tabOf(id);
        tab.dispatchEvent(new Event('pointerenter'));
        return tab.getAttribute('title');
    }

    function label(id: string): HTMLElement {
        return tabOf(id).querySelector<HTMLElement>('.dv-default-tab-content')!;
    }

    beforeEach(() => {
        CustomTab.instances = [];
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('no title attribute until hovered', () => {
        create();
        dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
        expect(tabOf('a').hasAttribute('title')).toBe(false);
        expect(tabOf('a').getAttribute('aria-label')).toBe('Alpha');
    });

    describe("'truncated' (default)", () => {
        test('no tooltip when the default label fits', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            expect(hover('a')).toBeNull();
        });

        test('full title when the default label is cut off', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 200, 50);
            expect(hover('a')).toBe('Alpha');
        });

        test('re-evaluated on each hover: removed once the label fits', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 200, 50);
            expect(hover('a')).toBe('Alpha');
            fakeOverflow(label('a'), 50, 50);
            expect(hover('a')).toBeNull();
        });

        test('picks up a renamed title on the next hover', () => {
            create();
            const panel = dockview.addPanel({
                id: 'a',
                component: 'x',
                title: 'Alpha',
            });
            fakeOverflow(label('a'), 200, 50);
            panel.api.setTitle('Beta');
            expect(hover('a')).toBe('Beta');
        });

        test('evaluated on keyboard focus too', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 200, 50);
            tabOf('a').focus();
            expect(tabOf('a').getAttribute('title')).toBe('Alpha');
        });

        test('custom tab without setTooltip: truncation unknown, no tooltip', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
                title: 'Alpha',
            });
            expect(hover('a')).toBeNull();
        });

        test('custom tab reports truncation via setTooltip(undefined, shouldDisplay)', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
                title: 'Alpha',
            });
            let cut = false;
            CustomTab.instances[0].params.setTooltip(undefined, () => cut);
            expect(hover('a')).toBeNull();
            cut = true;
            expect(hover('a')).toBe('Alpha');
        });
    });

    test("'always' shows the title even when it fits", () => {
        create({ tabTooltip: 'always' });
        dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
        fakeOverflow(label('a'), 50, 50);
        expect(hover('a')).toBe('Alpha');
    });

    test("'never' shows nothing, even renderer-set text", () => {
        create({ tabTooltip: 'never' });
        dockview.addPanel({
            id: 'a',
            component: 'x',
            tabComponent: 'custom',
            title: 'Alpha',
        });
        CustomTab.instances[0].params.setTooltip('Custom');
        expect(hover('a')).toBeNull();
    });

    test('option changes apply on the next hover', () => {
        create();
        dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
        fakeOverflow(label('a'), 50, 50);
        expect(hover('a')).toBeNull();
        dockview.updateOptions({ tabTooltip: 'always' });
        expect(hover('a')).toBe('Alpha');
    });

    describe('function form', () => {
        test('receives the panel and measured truncation', () => {
            const fn = jest.fn(({ panel, truncated }) =>
                truncated ? `${panel.title} (full)` : undefined
            );
            create({ tabTooltip: fn });
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            expect(hover('a')).toBeNull();
            expect(fn).toHaveBeenLastCalledWith({
                panel: dockview.getGroupPanel('a'),
                truncated: false,
            });
            fakeOverflow(label('a'), 200, 50);
            expect(hover('a')).toBe('Alpha (full)');
        });

        test('truncated is undefined for a custom tab that reports nothing', () => {
            const fn = jest.fn(() => 'x');
            create({ tabTooltip: fn });
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            hover('a');
            expect(fn).toHaveBeenLastCalledWith(
                expect.objectContaining({ truncated: undefined })
            );
        });

        test('shouldDisplay feeds truncated', () => {
            const fn = jest.fn(({ truncated }) => String(truncated));
            create({ tabTooltip: fn });
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            CustomTab.instances[0].params.setTooltip(undefined, () => true);
            expect(hover('a')).toBe('true');
        });

        test('an empty string means no tooltip', () => {
            create({ tabTooltip: () => '' });
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            expect(hover('a')).toBeNull();
        });
    });

    describe('setTooltip', () => {
        test('value wins over the option and is shown without shouldDisplay', () => {
            create({ tabTooltip: () => 'from option' });
            dockview.addPanel({
                id: 'a',
                component: 'custom',
                tabComponent: 'custom',
            });
            CustomTab.instances[0].params.setTooltip('from renderer');
            expect(hover('a')).toBe('from renderer');
        });

        test('value with shouldDisplay is gated by it', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            let show = false;
            CustomTab.instances[0].params.setTooltip('text', () => show);
            expect(hover('a')).toBeNull();
            show = true;
            expect(hover('a')).toBe('text');
        });

        test('setTooltip() with no arguments clears it', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            const { setTooltip } = CustomTab.instances[0].params;
            setTooltip('text');
            expect(hover('a')).toBe('text');
            setTooltip();
            expect(hover('a')).toBeNull();
        });

        test('state survives the panel moving to another group (new Tab, same renderer)', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            dockview.addPanel({ id: 'b', component: 'x' });
            CustomTab.instances[0].params.setTooltip('kept');
            const panel = dockview.getGroupPanel('a')!;
            const before = tabOf('a');
            dockview.addGroup({ referencePanel: 'b', direction: 'right' });
            panel.api.moveTo({ group: dockview.groups[1] });
            expect(tabOf('a')).not.toBe(before);
            expect(CustomTab.instances).toHaveLength(1);
            expect(hover('a')).toBe('kept');
        });

        test('setTooltip in the header renderer is per panel', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            dockview.addPanel({
                id: 'b',
                component: 'x',
                tabComponent: 'custom',
            });
            CustomTab.instances[0].params.setTooltip('A');
            expect(hover('a')).toBe('A');
            expect(hover('b')).toBeNull();
        });
    });

    describe('overflow dropdown', () => {
        test('overflow renderers get tabLocation headerOverflow and a no-op setTooltip', () => {
            create();
            const panel = dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
            });
            CustomTab.instances[0].params.setTooltip('header');
            const overflow = panel.view.createTabRenderer(
                'headerOverflow'
            ) as CustomTab;
            expect(overflow.params.tabLocation).toBe('headerOverflow');
            // must not clobber the header renderer's state
            overflow.params.setTooltip('overflow');
            overflow.params.setTooltip();
            expect(hover('a')).toBe('header');
        });
    });

    describe('vertical strips', () => {
        test('measures the inline axis under writing-mode: vertical-rl', () => {
            const el = document.createElement('div');
            document.body.appendChild(el);
            el.style.writingMode = 'vertical-rl';
            fakeOverflow(el, 50, 50, 'width');
            fakeOverflow(el, 300, 100, 'height');
            expect(isLabelTruncated(el)).toBe(true);
            fakeOverflow(el, 300, 100, 'width');
            fakeOverflow(el, 100, 100, 'height');
            expect(isLabelTruncated(el)).toBe(false);
            el.remove();
        });

        test('horizontal measures width', () => {
            const el = document.createElement('div');
            fakeOverflow(el, 300, 100, 'width');
            fakeOverflow(el, 10, 100, 'height');
            expect(isLabelTruncated(el)).toBe(true);
        });

        test('a hidden label (compact pinned tab) counts as truncated', () => {
            const el = document.createElement('div');
            document.body.appendChild(el);
            el.style.display = 'none';
            expect(isLabelTruncated(el)).toBe(true);
            el.remove();
        });
    });

    describe('cut off by the edge of the tab list', () => {
        /** jsdom has no layout: fake an element's box. */
        function fakeRect(
            el: Element,
            left: number,
            top: number,
            width: number,
            height: number
        ): void {
            el.getBoundingClientRect = () =>
                ({
                    left,
                    top,
                    width,
                    height,
                    right: left + width,
                    bottom: top + height,
                    x: left,
                    y: top,
                    toJSON: () => ({}),
                }) as DOMRect;
        }

        function list(id: string): HTMLElement {
            return tabOf(id).closest<HTMLElement>('.dv-tabs-container')!;
        }

        /** Strip 300px wide at x=0; place the tab at [left, left + width). */
        function place(id: string, left: number, width = 100): void {
            fakeRect(list(id), 0, 0, 300, 30);
            fakeRect(tabOf(id), left, 0, width, 30);
        }

        test('full title when the tab is cut off at the end of the strip', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50); // label itself fits
            place('a', 250);
            expect(hover('a')).toBe('Alpha');
        });

        test('full title when the tab is cut off at the start of a scrolled strip', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            place('a', -40);
            expect(hover('a')).toBe('Alpha');
        });

        test('no tooltip when the tab is entirely inside the strip', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            place('a', 100);
            expect(hover('a')).toBeNull();
        });

        test('re-evaluated on hover: removed once the tab is scrolled into view', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            place('a', 250);
            expect(hover('a')).toBe('Alpha');
            place('a', 0);
            expect(hover('a')).toBeNull();
        });

        test('a tab that is not laid out (zero size) does not count', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            fakeRect(list('a'), 0, 0, 300, 30);
            fakeRect(tabOf('a'), 500, 0, 0, 0);
            expect(hover('a')).toBeNull();
        });

        test('works for a custom tab with no renderer code', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
                title: 'Alpha',
            });
            place('a', 250);
            expect(hover('a')).toBe('Alpha');
        });

        test('shouldDisplay replaces only the label check: a cut-off tab still shows', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
                title: 'Alpha',
            });
            CustomTab.instances[0].params.setTooltip(undefined, () => false);
            place('a', 100);
            expect(hover('a')).toBeNull();
            place('a', 250);
            expect(hover('a')).toBe('Alpha');
        });

        test('renderer text with shouldDisplay shows when the tab is cut off', () => {
            create();
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
                title: 'Alpha',
            });
            CustomTab.instances[0].params.setTooltip('Custom', () => false);
            place('a', 100);
            expect(hover('a')).toBeNull();
            place('a', 250);
            expect(hover('a')).toBe('Custom');
        });

        test('the function form receives truncated: true for a cut-off tab', () => {
            const fn = jest.fn(() => 'text');
            create({ tabTooltip: fn });
            dockview.addPanel({
                id: 'a',
                component: 'x',
                tabComponent: 'custom',
                title: 'Alpha',
            });
            place('a', 100);
            hover('a');
            expect(fn).toHaveBeenLastCalledWith(
                expect.objectContaining({ truncated: undefined })
            );
            place('a', 250);
            hover('a');
            expect(fn).toHaveBeenLastCalledWith(
                expect.objectContaining({ truncated: true })
            );
        });

        test('vertical strip: cut off at the bottom', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 50, 50);
            fakeRect(list('a'), 0, 0, 30, 300);
            fakeRect(tabOf('a'), 0, 260, 30, 100);
            expect(hover('a')).toBe('Alpha');
            fakeRect(tabOf('a'), 0, 100, 30, 100);
            expect(hover('a')).toBeNull();
        });

        test("'never' ignores a cut-off tab", () => {
            create({ tabTooltip: 'never' });
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            place('a', 250);
            expect(hover('a')).toBeNull();
        });
    });

    describe('popout documents', () => {
        test('the tab element keeps its listeners when adopted into another document', () => {
            create();
            dockview.addPanel({ id: 'a', component: 'x', title: 'Alpha' });
            fakeOverflow(label('a'), 200, 50);
            const tab = tabOf('a');
            const foreign =
                document.implementation.createHTMLDocument('popout');
            foreign.body.appendChild(tab);
            tab.dispatchEvent(new Event('pointerenter'));
            expect(tab.getAttribute('title')).toBe('Alpha');
        });
    });
});
