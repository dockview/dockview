import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewOptions } from '../../dockview/options';
import type { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

function present<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) {
        throw new Error('expected a value');
    }
    return value;
}

/**
 * DV-125: closing a tab with a key on the focused tab or a middle-click is
 * configurable (`tabCloseGestures`), vetoable with `preventDefault()`, and
 * stopped by `locked`. The close button and context menu are unaffected.
 */
describe('tabCloseGestures', () => {
    let container: HTMLElement;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        container.remove();
    });

    function createDockview(
        options: Partial<DockviewOptions> = {}
    ): DockviewComponent {
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            ...options,
        });
        dockview.layout(1000, 600);
        dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({ id: 'p2', component: 'default' });
        dockview.addPanel({ id: 'p3', component: 'default' });
        return dockview;
    }

    function tabOf(dockview: DockviewComponent, id: string): HTMLElement {
        const el = dockview.element.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        );
        return present(el);
    }

    function groupOf(dockview: DockviewComponent, id: string) {
        return present(dockview.getGroupPanel(id)).api.group;
    }

    function panelIds(dockview: DockviewComponent): string[] {
        return dockview.panels.map((p) => p.id);
    }

    function middleClick(el: HTMLElement): boolean {
        fireEvent.mouseDown(el, { button: 1 });
        return fireEvent(
            el,
            new MouseEvent('auxclick', {
                button: 1,
                bubbles: true,
                cancelable: true,
            })
        );
    }

    describe('keys', () => {
        test('Delete closes the focused tab by default', () => {
            const dockview = createDockview();
            fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p3']);
        });

        test('Cmd+Backspace closes the focused tab by default', () => {
            const dockview = createDockview();
            fireEvent.keyDown(tabOf(dockview, 'p2'), {
                key: 'Backspace',
                metaKey: true,
            });
            expect(panelIds(dockview)).toEqual(['p1', 'p3']);
        });

        test('plain Backspace does not close by default', () => {
            const dockview = createDockview();
            fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Backspace' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('custom keys replace the default', () => {
            const dockview = createDockview({
                tabCloseGestures: { keys: ['meta+backspace', 'ctrl+w'] },
            });
            fireEvent.keyDown(tabOf(dockview, 'p1'), { key: 'Delete' });
            fireEvent.keyDown(tabOf(dockview, 'p1'), { key: 'Backspace' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);

            fireEvent.keyDown(tabOf(dockview, 'p1'), {
                key: 'Backspace',
                metaKey: true,
            });
            fireEvent.keyDown(tabOf(dockview, 'p2'), {
                key: 'w',
                ctrlKey: true,
            });
            expect(panelIds(dockview)).toEqual(['p3']);
        });

        test('a single string binding works', () => {
            const dockview = createDockview({
                tabCloseGestures: { keys: 'backspace' },
            });
            fireEvent.keyDown(tabOf(dockview, 'p1'), { key: 'Backspace' });
            expect(panelIds(dockview)).toEqual(['p2', 'p3']);
        });

        test('keys: false turns keyboard close off', () => {
            const dockview = createDockview({
                tabCloseGestures: { keys: false },
            });
            fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('updateOptions applies to later key presses', () => {
            const dockview = createDockview();
            dockview.updateOptions({ tabCloseGestures: { keys: false } });
            fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('a host preventDefault on the tab element vetoes the close', () => {
            const dockview = createDockview();
            const tab = tabOf(dockview, 'p2');
            tab.addEventListener('keydown', (e) => e.preventDefault());
            fireEvent.keyDown(tab, { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('a host preventDefault in a capture listener vetoes the close', () => {
            const dockview = createDockview();
            const veto = (e: KeyboardEvent) => {
                if (e.key === 'Delete') {
                    e.preventDefault();
                }
            };
            document.addEventListener('keydown', veto, true);
            try {
                fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            } finally {
                document.removeEventListener('keydown', veto, true);
            }
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('a host preventDefault in a bubble listener on document is too late', () => {
            // dockview listens on the tab list, so this runs after it.
            const dockview = createDockview();
            const veto = (e: KeyboardEvent) => e.preventDefault();
            document.addEventListener('keydown', veto);
            try {
                fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            } finally {
                document.removeEventListener('keydown', veto);
            }
            expect(panelIds(dockview)).toEqual(['p1', 'p3']);
        });

        test('a host preventDefault vetoes arrow navigation too', () => {
            const dockview = createDockview();
            const tab = tabOf(dockview, 'p1');
            tab.focus();
            tab.addEventListener('keydown', (e) => e.preventDefault());
            fireEvent.keyDown(tab, { key: 'ArrowRight' });
            expect(document.activeElement).toBe(tab);
        });

        test('the strip keeps a Tab stop when the tab that holds it goes', () => {
            const dockview = createDockview();
            const active = dockview.activePanel!;
            const tab = tabOf(dockview, active.id);
            tab.focus();
            fireEvent.keyDown(tab, { key: 'ArrowLeft' });
            const other = dockview.panels.find(
                ({ id }) => tabOf(dockview, id).tabIndex === 0
            )!;
            expect(other).not.toBe(active);

            other.api.close();
            expect(dockview.activePanel).toBe(active);
            expect(tab.tabIndex).toBe(0);
        });

        test('locked root stops keyboard close', () => {
            const dockview = createDockview({ locked: true });
            fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test.each([
            true,
            'no-drop-target',
        ] as const)('locked group (%s) stops keyboard close', (locked) => {
            const dockview = createDockview();
            groupOf(dockview, 'p2').locked = locked;
            fireEvent.keyDown(tabOf(dockview, 'p2'), { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('an unlocked group next to a locked one still closes', () => {
            const dockview = createDockview();
            dockview.addPanel({
                id: 'p4',
                component: 'default',
                position: { referencePanel: 'p1', direction: 'right' },
            });
            groupOf(dockview, 'p1').locked = true;
            fireEvent.keyDown(tabOf(dockview, 'p4'), { key: 'Delete' });
            fireEvent.keyDown(tabOf(dockview, 'p1'), { key: 'Delete' });
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('arrows, Home and End still work in a locked group', () => {
            const dockview = createDockview({ locked: true });
            const tab = tabOf(dockview, 'p1');
            tab.focus();
            fireEvent.keyDown(tab, { key: 'End' });
            expect(document.activeElement).toBe(tabOf(dockview, 'p3'));
        });
    });

    describe('middle-click', () => {
        test('closes the tab by default (vanilla default tab)', () => {
            const dockview = createDockview();
            middleClick(tabOf(dockview, 'p2'));
            expect(panelIds(dockview)).toEqual(['p1', 'p3']);
        });

        test('the middle-button mousedown is default-prevented (no autoscroll)', () => {
            const dockview = createDockview();
            const notCancelled = fireEvent.mouseDown(tabOf(dockview, 'p2'), {
                button: 1,
            });
            expect(notCancelled).toBe(false);
            const leftNotCancelled = fireEvent.mouseDown(
                tabOf(dockview, 'p2'),
                { button: 0 }
            );
            expect(leftNotCancelled).toBe(true);
        });

        test('closes a tab with a custom tab renderer', () => {
            const dockview = new DockviewComponent(container, {
                createComponent: () => new TestPanel(),
                createTabComponent: () => ({
                    element: document.createElement('span'),
                    init: () => {
                        // noop
                    },
                }),
            });
            dockview.layout(1000, 600);
            dockview.addPanel({
                id: 'c1',
                component: 'default',
                tabComponent: 'custom',
            });
            dockview.addPanel({
                id: 'c2',
                component: 'default',
                tabComponent: 'custom',
            });
            const inner = present(tabOf(dockview, 'c1').querySelector('span'));
            middleClick(inner);
            expect(panelIds(dockview)).toEqual(['c2']);
        });

        test('a right-button auxclick does nothing', () => {
            const dockview = createDockview();
            fireEvent(
                tabOf(dockview, 'p2'),
                new MouseEvent('auxclick', { button: 2, bubbles: true })
            );
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('middleClick: false turns it off', () => {
            const dockview = createDockview({
                tabCloseGestures: { middleClick: false },
            });
            const mdNotCancelled = fireEvent.mouseDown(tabOf(dockview, 'p2'), {
                button: 1,
            });
            expect(mdNotCancelled).toBe(true);
            middleClick(tabOf(dockview, 'p2'));
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('a host preventDefault inside the tab vetoes the close', () => {
            const dockview = new DockviewComponent(container, {
                createComponent: () => new TestPanel(),
                createTabComponent: () => {
                    const element = document.createElement('span');
                    element.addEventListener('auxclick', (e) =>
                        e.preventDefault()
                    );
                    return {
                        element,
                        init: () => {
                            // noop
                        },
                    };
                },
            });
            dockview.layout(1000, 600);
            dockview.addPanel({
                id: 'c1',
                component: 'default',
                tabComponent: 'custom',
            });
            middleClick(present(tabOf(dockview, 'c1').querySelector('span')));
            expect(panelIds(dockview)).toEqual(['c1']);
        });

        test('locked root stops middle-click close', () => {
            const dockview = createDockview({ locked: true });
            middleClick(tabOf(dockview, 'p2'));
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });

        test('locked group stops middle-click close', () => {
            const dockview = createDockview();
            groupOf(dockview, 'p2').locked = 'no-drop-target';
            middleClick(tabOf(dockview, 'p2'));
            expect(panelIds(dockview)).toEqual(['p1', 'p2', 'p3']);
        });
    });

    describe('unaffected by locked', () => {
        test('the close button still closes in a locked group', () => {
            const dockview = createDockview({ locked: true });
            groupOf(dockview, 'p2').locked = true;
            const btn = present(
                tabOf(dockview, 'p2').querySelector<HTMLElement>(
                    '.dv-default-tab-action'
                )
            );
            fireEvent.click(btn);
            expect(panelIds(dockview)).toEqual(['p1', 'p3']);
        });
    });
});
