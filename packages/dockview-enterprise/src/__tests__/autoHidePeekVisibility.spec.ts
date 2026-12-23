import { fireEvent } from '@testing-library/dom';
import {
    DockviewComponent,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type IDockviewPanel,
} from 'dockview-core';

interface Seen {
    visibility: boolean[];
    inPeekWhenShown: boolean[];
}

describe('auto-hide peek and panel visibility (DV-121)', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let seen: Record<string, Seen>;

    class Recorder implements IContentRenderer {
        readonly element = document.createElement('div');

        constructor(private readonly id: string) {}

        init(params: GroupPanelPartInitParameters): void {
            const record: Seen = {
                visibility: [params.api.isVisible],
                inPeekWhenShown: [],
            };
            seen[this.id] = record;
            params.api.onDidVisibilityChange((event) => {
                record.visibility.push(event.isVisible);
                if (event.isVisible) {
                    record.inPeekWhenShown.push(
                        this.element.closest('.dv-edge-peek') !== null
                    );
                }
            });
        }
    }

    function create(
        extra: Partial<DockviewComponent['options']> = {}
    ): DockviewComponent {
        const component = new DockviewComponent(container, {
            createComponent: (options) => new Recorder(options.id),
            autoHideEdgeGroups: true,
            ...extra,
        });
        component.layout(1000, 1000);
        component.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        for (const id of ['p1', 'p2']) {
            component.addPanel({
                id,
                component: 'x',
                title: id,
                position: { referenceGroup: 'edge-left', direction: 'within' },
            });
        }
        component.autoHideEdgeGroup('left');
        return component;
    }

    function panel(id: string): IDockviewPanel {
        const found = dockview.getGroupPanel(id);
        if (!found) {
            throw new Error(`no panel ${id}`);
        }
        return found;
    }

    beforeEach(() => {
        seen = {};
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('auto-hiding hides the active panel', () => {
        dockview = create();
        expect(dockview.getEdgeGroup('left')?.isCollapsed()).toBe(true);
        expect(panel('p2').api.isVisible).toBe(false);
        expect(seen.p2.visibility).toEqual([false, true, false]);
    });

    test('opening a peek reports true with the content already in the peek, and closing it reports false', () => {
        dockview = create();
        seen.p2.visibility.length = 0;
        seen.p2.inPeekWhenShown.length = 0;

        dockview.api.peekEdgeGroup('left', true);
        expect(panel('p2').api.isVisible).toBe(true);
        expect(seen.p2.inPeekWhenShown).toEqual([true]);

        dockview.api.peekEdgeGroup('left', false);
        expect(panel('p2').api.isVisible).toBe(false);
        expect(seen.p2.visibility).toEqual([true, false]);
    });

    test('switching the peeked tab moves visibility between panels', () => {
        dockview = create();
        seen.p1.visibility.length = 0;
        seen.p2.visibility.length = 0;
        const tabs = Array.from(
            dockview
                .getEdgeGroupPanel('left')
                ?.element.querySelectorAll('.dv-tab') ?? []
        );

        fireEvent.click(tabs[1]); // peek p2
        fireEvent.click(tabs[0]); // switch to p1
        expect(panel('p1').api.isVisible).toBe(true);
        expect(panel('p2').api.isVisible).toBe(false);
        expect(seen.p2.visibility).toEqual([true, false]);
        expect(seen.p1.visibility).toEqual([true]);
    });

    test('expanding from a peek keeps the panel visible with no false in between', () => {
        dockview = create();
        dockview.api.peekEdgeGroup('left', true);
        seen.p2.visibility.length = 0;

        dockview.getEdgeGroup('left')?.expand();
        expect(panel('p2').api.isVisible).toBe(true);
        expect(seen.p2.visibility).not.toContain(false);
    });

    test('pinning a peek keeps the panel visible with no events', () => {
        dockview = create();
        dockview.api.peekEdgeGroup('left', true);
        seen.p2.visibility.length = 0;

        dockview.api.pinEdgeGroup('left');
        expect(dockview.getEdgeGroup('left')?.isCollapsed()).toBe(false);
        expect(panel('p2').api.isVisible).toBe(true);
        expect(seen.p2.visibility).toEqual([]);
    });

    test('hiding the edge while it peeks closes the peek', () => {
        dockview = create();
        dockview.api.peekEdgeGroup('left', true);
        seen.p2.visibility.length = 0;

        dockview.api.setEdgeGroupVisible('left', false);
        expect(dockview.getEdgeGroupPanel('left')?.api.isPeeking()).toBe(false);
        expect(document.querySelector('.dv-edge-peek')).toBeNull();
        expect(panel('p2').api.isVisible).toBe(false);
        expect(seen.p2.visibility).toEqual([false]);
    });

    test("renderer 'always': the overlay is shown after the peek reports true", async () => {
        dockview = create({ defaultRenderer: 'always' });
        await new Promise((resolve) => setTimeout(resolve, 50));
        const host = (): HTMLElement | null =>
            panel('p2').view.content.element.parentElement;
        const states: string[] = [];
        panel('p2').api.onDidVisibilityChange((event) => {
            states.push(
                `${event.isVisible}:${host()?.style.visibility || 'shown'}`
            );
        });

        dockview.api.peekEdgeGroup('left', true);
        await new Promise((resolve) => setTimeout(resolve, 50));
        // as for any `always` panel, the next frame pass shows the overlay
        expect(states[0]).toBe('true:hidden');
        expect(host()?.style.visibility).toBe('');
    });
});
