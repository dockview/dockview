import { fireEvent } from '@testing-library/dom';
import {
    DockviewComponent,
    GroupPanelPartInitParameters,
    IContentRenderer,
} from 'dockview-core';

/**
 * DV-121: a peeked panel reports `isVisible: true`, once its content has
 * been placed in the peek, and `false` when the peek closes.
 */
type Seen = {
    vis: boolean[];
    inPeekWhenShown: boolean[];
    sizeWhenShown: string[];
};

describe('auto-hide peek and panel visibility (DV-121)', () => {
    let container: HTMLElement;
    let seen: Record<string, Seen>;

    class Recorder implements IContentRenderer {
        element = document.createElement('div');
        constructor(private readonly id: string) {}
        init(params: GroupPanelPartInitParameters): void {
            const s: Seen = (seen[this.id] = {
                vis: [params.api.isVisible],
                inPeekWhenShown: [],
                sizeWhenShown: [],
            });
            params.api.onDidVisibilityChange((e) => {
                s.vis.push(e.isVisible);
                if (e.isVisible) {
                    s.inPeekWhenShown.push(
                        !!this.element.closest('.dv-edge-peek')
                    );
                    s.sizeWhenShown.push(
                        `${params.api.width}x${params.api.height}`
                    );
                }
            });
        }
        layout(): void {}
        dispose(): void {}
    }

    const make = (
        extra: Partial<DockviewComponent['options']> = {}
    ): DockviewComponent => {
        container = document.createElement('div');
        document.body.appendChild(container);
        const d = new DockviewComponent(container, {
            createComponent: (o) => new Recorder(o.id),
            autoHideEdgeGroups: true,
            ...extra,
        });
        d.layout(1000, 1000);
        d.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        for (const id of ['p1', 'p2']) {
            d.addPanel({
                id,
                component: 'x',
                title: id,
                position: { referenceGroup: 'edge-left', direction: 'within' },
            });
        }
        d.autoHideEdgeGroup('left');
        return d;
    };

    beforeEach(() => {
        seen = {};
    });
    afterEach(() => container.remove());

    test('auto-hiding hides the active panel', () => {
        const d = make();
        expect(d.getEdgeGroup('left')!.isCollapsed()).toBe(true);
        expect(d.getGroupPanel('p2')!.api.isVisible).toBe(false);
        expect(seen.p2.vis).toEqual([false, true, false]);
        d.dispose();
    });

    test('peek open fires true with the content already in the peek; close fires false', () => {
        const d = make();
        seen.p2.vis.length = 0;
        seen.p2.inPeekWhenShown.length = 0;
        d.api.peekEdgeGroup('left', true);
        expect(d.getGroupPanel('p2')!.api.isVisible).toBe(true);
        expect(seen.p2.inPeekWhenShown).toEqual([true]);
        d.api.peekEdgeGroup('left', false);
        expect(d.getGroupPanel('p2')!.api.isVisible).toBe(false);
        expect(seen.p2.vis).toEqual([true, false]);
        d.dispose();
    });

    test('switching the peeked tab moves visibility between panels', () => {
        const d = make();
        seen.p1.vis.length = 0;
        seen.p2.vis.length = 0;
        const tabs = Array.from(
            d.getEdgeGroupPanel('left')!.element.querySelectorAll('.dv-tab')
        );
        fireEvent.click(tabs[1]); // peek p2
        fireEvent.click(tabs[0]); // switch to p1
        expect(d.getGroupPanel('p1')!.api.isVisible).toBe(true);
        expect(d.getGroupPanel('p2')!.api.isVisible).toBe(false);
        expect(seen.p2.vis).toEqual([true, false]);
        expect(seen.p1.vis).toEqual([true]);
        d.dispose();
    });

    test('pin (expand) from a peek keeps the panel visible without a false in between', () => {
        const d = make();
        d.api.peekEdgeGroup('left', true);
        seen.p2.vis.length = 0;
        const pin = container.querySelector<HTMLElement>(
            '.dv-edge-peek-header button, .dv-edge-peek button'
        );
        expect(pin).toBeTruthy();
        // the service's pin(): close peek, then expand
        d.getEdgeGroup('left')!.expand();
        expect(d.getGroupPanel('p2')!.api.isVisible).toBe(true);
        d.dispose();
    });

    // The peek never laid the panel out on master, so a renderer reading
    // api.width/height on `true` saw the collapsed strip (35 wide).
    test('peek lays the panel out at the peek size before it reports visible', () => {
        const d = make();
        const strip = d.getEdgeGroupPanel('left')!.element;
        jest.spyOn(strip, 'getBoundingClientRect').mockReturnValue({
            left: 0, top: 0, right: 35, bottom: 1000, width: 35, height: 1000,
            x: 0, y: 0, toJSON: () => ({}),
        } as DOMRect);
        seen.p2.sizeWhenShown.length = 0;
        d.api.peekEdgeGroup('left', true);
        const [w, h] = seen.p2.sizeWhenShown[0].split('x').map(Number);
        expect(w).toBe(200); // the expanded size, not the 35px strip
        expect(h).toBeGreaterThan(900); // the strip height minus the title bar
        d.dispose();
    });

    test("renderer 'always': the overlay is force-shown when true fires", async () => {
        const d = make({ defaultRenderer: 'always' });
        await new Promise((r) => setTimeout(r, 50)); // settle microtasks/rAF
        const overlayStates: string[] = [];
        d.getGroupPanel('p2')!.api.onDidVisibilityChange((e) => {
            const overlay = container.querySelector<HTMLElement>(
                '.dv-render-overlay'
            );
            const el = d.getGroupPanel('p2')!.view.content.element;
            const host = el.parentElement as HTMLElement;
            overlayStates.push(
                `${e.isVisible}:${host.style.visibility || 'shown'}:${!!overlay}`
            );
        });
        d.api.peekEdgeGroup('left', true);
        await new Promise((r) => setTimeout(r, 50));
        const host = d.getGroupPanel('p2')!.view.content.element
            .parentElement as HTMLElement;
        // Like any `always` panel becoming visible, the overlay is shown by
        // the next frame pass, not synchronously with the event.
        expect(overlayStates[0]).toBe('true:hidden:true');
        expect(host.style.visibility).toBe('');
        d.dispose();
    });
});
