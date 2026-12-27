import { fireEvent } from '@testing-library/dom';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import type { IContentRenderer } from '../../dockview/types';
import { FloatingTitleBar } from '../../dockview/components/titlebar/floatingTitleBar';
import { VoidContainer } from '../../dockview/components/titlebar/voidContainer';
import { TabGroupChip } from '../../dockview/components/titlebar/tabGroupChip';
import { PointerDragSource } from '../../dnd/pointer/pointerDragSource';
import { DefaultHeader } from '../../paneview/defaultPaneviewHeader';
import type { ITabGroup } from '../../dockview/tabGroup';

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

type TitleBarPart = new (
    accessor: DockviewComponent,
    group: DockviewGroupPanel
) => { element: HTMLElement };

/**
 * DV-134: core input handlers skip their default action when a host listener
 * that ran first already called `preventDefault()`.
 */
describe('core handlers respect preventDefault', () => {
    /** Adds a one-shot listener on `el` that calls `preventDefault()`. */
    function vetoOn(el: Element, type: string): void {
        el.addEventListener(type, (e) => e.preventDefault(), { once: true });
    }

    describe('tab contextmenu (tab.ts)', () => {
        function setup() {
            const container = document.createElement('div');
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
                id: 'p1',
                component: 'default',
                tabComponent: 'custom',
            });
            const inner = present(
                dockview.element.querySelector('.dv-tab span')
            );
            const show = jest.spyOn(
                present(dockview.contextMenuService),
                'show'
            );
            return { inner, show };
        }

        test('opens the menu without a veto', () => {
            const { inner, show } = setup();
            fireEvent.contextMenu(inner);
            expect(show).toHaveBeenCalledTimes(1);
        });

        test('a host preventDefault stops the built-in menu', () => {
            const { inner, show } = setup();
            vetoOn(inner, 'contextmenu');
            fireEvent.contextMenu(inner);
            expect(show).not.toHaveBeenCalled();
        });

        test('a host preventDefault on contextmenu stops the touch long-press menu', () => {
            jest.useFakeTimers();
            try {
                const { inner, show } = setup();
                vetoOn(inner, 'contextmenu');
                fireEvent.pointerDown(inner, {
                    pointerId: 1,
                    pointerType: 'touch',
                    bubbles: true,
                    cancelable: true,
                });
                jest.advanceTimersByTime(500);
                expect(show).not.toHaveBeenCalled();
                // let the one-shot contextmenu guard expire
                jest.advanceTimersByTime(500);
            } finally {
                jest.useRealTimers();
            }
        });

        test('a vetoed touch long-press still cancels the pending drag', () => {
            jest.useFakeTimers();
            const cancel = jest.spyOn(
                PointerDragSource.prototype,
                'cancelPending'
            );
            try {
                const { inner } = setup();
                vetoOn(inner, 'contextmenu');
                fireEvent.pointerDown(inner, {
                    pointerId: 1,
                    pointerType: 'touch',
                    bubbles: true,
                    cancelable: true,
                });
                jest.advanceTimersByTime(500);
                expect(cancel).toHaveBeenCalledTimes(1);
                jest.advanceTimersByTime(500);
            } finally {
                cancel.mockRestore();
                jest.useRealTimers();
            }
        });
    });

    describe('tab group chip (tabGroupChip.ts)', () => {
        function setup() {
            const chip = new TabGroupChip();
            const toggle = jest.fn();
            chip.init({
                tabGroup: fromPartial<ITabGroup>({
                    id: 'tg',
                    collapsed: false,
                    toggle,
                    onDidChange: () => ({ dispose: jest.fn() }),
                    onDidCollapseChange: () => ({ dispose: jest.fn() }),
                }),
                api: fromPartial({}),
            });
            const menu = jest.fn();
            chip.onContextMenu(menu);
            const label = chip.element.firstElementChild ?? chip.element;
            return { chip, toggle, menu, label };
        }

        test('click toggles without a veto', () => {
            const { chip, toggle } = setup();
            fireEvent.click(chip.element);
            expect(toggle).toHaveBeenCalledTimes(1);
        });

        test('a host preventDefault stops the toggle', () => {
            const { toggle, label } = setup();
            vetoOn(label, 'click');
            fireEvent.click(label);
            expect(toggle).not.toHaveBeenCalled();
        });

        test('contextmenu fires without a veto', () => {
            const { chip, menu } = setup();
            fireEvent.contextMenu(chip.element);
            expect(menu).toHaveBeenCalledTimes(1);
        });

        test('a host preventDefault stops the chip menu', () => {
            const { menu, label } = setup();
            vetoOn(label, 'contextmenu');
            fireEvent.contextMenu(label);
            expect(menu).not.toHaveBeenCalled();
        });

        /** Holds a touch press on `el` past the long-press delay. */
        function longPress(el: Element): void {
            jest.useFakeTimers();
            try {
                fireEvent.pointerDown(el, {
                    pointerId: 1,
                    pointerType: 'touch',
                    bubbles: true,
                    cancelable: true,
                });
                jest.advanceTimersByTime(500);
                fireEvent.pointerUp(window, {
                    pointerId: 1,
                    pointerType: 'touch',
                });
                // let the one-shot guards expire
                jest.advanceTimersByTime(500);
            } finally {
                jest.useRealTimers();
            }
        }

        test('a touch long-press opens the chip menu', () => {
            const { menu, label } = setup();
            longPress(label);
            expect(menu).toHaveBeenCalledTimes(1);
        });

        test('a host preventDefault on contextmenu stops the long-press chip menu', () => {
            const { menu, label } = setup();
            vetoOn(label, 'contextmenu');
            longPress(label);
            expect(menu).not.toHaveBeenCalled();
        });
    });

    // Custom chip renderer contextmenu (tabGroups.ts) is covered in
    // components/titlebar/tabGroups.spec.ts.

    describe.each<[string, TitleBarPart]>([
        ['floating title bar', FloatingTitleBar],
        ['void container', VoidContainer],
    ])('%s pointerdown', (_name, Ctor) => {
        function setup() {
            const doSetGroupActive = jest.fn();
            const accessor = fromPartial<DockviewComponent>({
                options: {},
                doSetGroupActive,
                onDidOptionsChange: () => ({ dispose: jest.fn() }),
            });
            const group = fromPartial<DockviewGroupPanel>({
                id: 'g',
                size: 1,
                api: fromPartial({ location: { type: 'grid' } }),
            });
            const cut = new Ctor(accessor, group);
            return { cut, doSetGroupActive };
        }

        test('activates the group without a veto', () => {
            const { cut, doSetGroupActive } = setup();
            fireEvent.pointerDown(cut.element);
            expect(doSetGroupActive).toHaveBeenCalledTimes(1);
        });

        test('a host preventDefault stops the activation', () => {
            const { cut, doSetGroupActive } = setup();
            // A listener on the element would run after dockview's, so veto
            // from an ancestor in the capture phase.
            const parent = document.createElement('div');
            parent.appendChild(cut.element);
            parent.addEventListener('pointerdown', (e) => e.preventDefault(), {
                capture: true,
                once: true,
            });
            fireEvent.pointerDown(cut.element);
            expect(doSetGroupActive).not.toHaveBeenCalled();
        });
    });

    describe('watermark pointerdown (dockviewGroupPanelModel.ts)', () => {
        function setup() {
            const container = document.createElement('div');
            document.body.appendChild(container);
            const dockview = new DockviewComponent(container, {
                createComponent: () => new TestPanel(),
            });
            dockview.layout(1000, 600);
            const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
            const empty = dockview.addGroup({
                referencePanel: 'p1',
                direction: 'right',
            });
            dockview.doSetGroupActive(p1.group);
            const watermark = present(
                empty.element.querySelector<HTMLElement>('.dv-watermark')
            );
            return { container, dockview, empty, watermark };
        }

        test('activates the empty group without a veto', () => {
            const { container, dockview, empty, watermark } = setup();
            fireEvent.pointerDown(watermark);
            expect(dockview.activeGroup).toBe(empty);
            container.remove();
        });

        test('a host preventDefault stops the activation', () => {
            const { container, dockview, empty, watermark } = setup();
            container.addEventListener(
                'pointerdown',
                (e) => e.preventDefault(),
                { capture: true, once: true }
            );
            fireEvent.pointerDown(watermark);
            expect(dockview.activeGroup).not.toBe(empty);
            container.remove();
        });
    });

    describe('paneview default header click (defaultPaneviewHeader.ts)', () => {
        function setup() {
            const header = new DefaultHeader();
            const setExpanded = jest.fn();
            header.init(
                fromPartial({
                    title: 't',
                    api: fromPartial({
                        isExpanded: true,
                        setExpanded,
                        onDidExpansionChange: () => ({ dispose: jest.fn() }),
                    }),
                })
            );
            const child = document.createElement('span');
            header.element.appendChild(child);
            return { header, setExpanded, child };
        }

        test('toggles without a veto', () => {
            const { header, setExpanded } = setup();
            fireEvent.click(header.element);
            expect(setExpanded).toHaveBeenCalledWith(false);
        });

        test('a host preventDefault stops the toggle', () => {
            const { setExpanded, child } = setup();
            vetoOn(child, 'click');
            fireEvent.click(child);
            expect(setExpanded).not.toHaveBeenCalled();
        });
    });
});
