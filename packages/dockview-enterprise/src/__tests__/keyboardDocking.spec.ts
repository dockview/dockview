import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from 'dockview-core';
import { registerModules } from 'dockview-core';
import {
    DockviewGroupPanel,
    IContentRenderer,
    IDockviewPanel,
} from 'dockview-core';
import { KeyboardDockingModule } from '../keyboardDockingService';
import { withHostVeto } from './__test_utils__/hostVeto';

// Keyboard docking (spatial focus + Ctrl+M move mode) ships in the default
// `Modules` bundle, but register it explicitly here so this spec is
// self-contained regardless of the jest setup. `registerModules` dedups by
// name, so this is a no-op when the bundle is already registered.
registerModules([KeyboardDockingModule]);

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

/**
 * KeyboardNavigationModule: keyboard docking thin vertical. Ctrl+M enters move
 * mode, arrows cycle the target, Enter docks (tab-into), Escape cancels.
 */
describe('accessibility: keyboard docking', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (
        keyboardNavigation: boolean | { keymap?: Record<string, string> }
    ): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
    };

    const twoGroups = (): void => {
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            title: 'P2',
            position: { direction: 'right' },
        });
    };

    const region = (): HTMLElement =>
        container.querySelector('.dv-live-region') as HTMLElement;

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('target another group, centre, Enter → tab-into (groups merge)', () => {
        make(true);
        twoGroups(); // p1, p2 in separate groups; p2 active, targeting its own group
        expect(dockview.groups).toHaveLength(2);

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).toContain('Moving P2');

        // move the target to p1's group, then pick the group (edge phase)
        fireEvent.keyDown(dockview.element, { key: 'ArrowRight' });
        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        expect(region().textContent).toContain('Tab into');

        // commit centre (tab-into)
        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        expect(dockview.groups).toHaveLength(1);
    });

    test('a hidden group is not a target', () => {
        make(true);
        twoGroups();
        dockview.getGroupPanel('p1')!.group.api.setVisible(false);

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        fireEvent.keyDown(dockview.element, { key: 'ArrowRight' });
        expect(region().textContent).toContain('P2');
        expect(region().textContent).toContain('1 of 1');
    });

    test('a collapsed edge group is a target, a hidden one is not', () => {
        make(true);
        twoGroups();
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        dockview.addPanel({
            id: 'p3',
            component: 'default',
            title: 'P3',
            position: { referenceGroup: 'edge', direction: 'within' },
        });
        dockview.getEdgeGroup('left')!.collapse();

        // it starts on the group of the panel that moves
        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).toContain('P3, 3 of 3');
        fireEvent.keyDown(dockview.element, { key: 'Escape' });

        dockview.getGroupPanel('p1')!.api.setActive();
        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        fireEvent.keyDown(dockview.element, { key: 'ArrowLeft' });
        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        expect(dockview.getGroupPanel('p1')!.group.id).toBe('edge');

        dockview.setEdgeGroupVisible('left', false);
        dockview.getGroupPanel('p2')!.api.setActive();
        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).toContain('1 of 1');
    });

    test('split a tab out of a single group to an edge (creates a group)', () => {
        make(true);
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
        expect(dockview.groups).toHaveLength(1); // p1, p2 are tabs in one group

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        fireEvent.keyDown(dockview.element, { key: 'Enter' }); // pick the (only) group
        fireEvent.keyDown(dockview.element, { key: 'ArrowLeft' }); // left edge = split
        expect(region().textContent).toContain('Split left of');

        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        expect(dockview.groups).toHaveLength(2);
    });

    describe('into a locked group', () => {
        // p1's group is the target: Ctrl+M, ArrowRight to it, Enter to pick it.
        const pickP1Group = () => {
            fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
            fireEvent.keyDown(dockview.element, { key: 'ArrowRight' });
            fireEvent.keyDown(dockview.element, { key: 'Enter' });
        };
        const p1Group = () => dockview.getGroupPanel('p1')!.group;

        test.each([
            true,
            'no-drop-target',
        ] as const)('tab-into is not allowed (locked: %p)', (locked) => {
            make(true);
            twoGroups();
            p1Group().locked = locked;

            pickP1Group();
            // The refused landing gets no drop preview.
            expect(container.querySelector('.dv-drop-target')).toBeNull();
            fireEvent.keyDown(dockview.element, { key: 'Enter' });

            expect(region().textContent).toBe('That move is not allowed.');
            expect(
                container.querySelector('.dv-keyboard-docking-hint')
                    ?.textContent
            ).toBe('That move is not allowed.');
            expect(dockview.groups).toHaveLength(2);
            expect(p1Group().panels.map((p) => p.id)).toEqual(['p1']);
        });

        test('a split beside a group locked with true is allowed', () => {
            make(true);
            twoGroups();
            p1Group().locked = true;

            pickP1Group();
            fireEvent.keyDown(dockview.element, { key: 'ArrowLeft' });
            fireEvent.keyDown(dockview.element, { key: 'Enter' });

            expect(dockview.groups).toHaveLength(2);
            expect(p1Group().panels.map((p) => p.id)).toEqual(['p1']);
            expect(dockview.getGroupPanel('p2')!.group).not.toBe(p1Group());
        });

        test("a split beside a 'no-drop-target' group is not allowed", () => {
            make(true);
            twoGroups();
            p1Group().locked = 'no-drop-target';
            const p2Group = dockview.getGroupPanel('p2')!.group;

            pickP1Group();
            fireEvent.keyDown(dockview.element, { key: 'ArrowLeft' });
            fireEvent.keyDown(dockview.element, { key: 'Enter' });

            expect(region().textContent).toBe('That move is not allowed.');
            expect(dockview.getGroupPanel('p2')!.group).toBe(p2Group);
        });
    });

    test('Escape cancels without changing the layout', () => {
        make(true);
        twoGroups();

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).toContain('Moving P2');

        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        expect(region().textContent).toBe('Move cancelled.');
        expect(dockview.groups).toHaveLength(2);
    });

    test('a vetoed dock key does not start a move', () => {
        make(true);
        twoGroups();

        withHostVeto('keydown', () => {
            fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        });
        expect(region().textContent ?? '').not.toContain('Moving');

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).toContain('Moving P2');
    });

    test('a host veto does not stop keys during a move', () => {
        make(true);
        twoGroups();

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        withHostVeto('keydown', () => {
            fireEvent.keyDown(dockview.element, { key: 'Escape' });
        });
        expect(region().textContent).toBe('Move cancelled.');
    });

    test('shows a visible on-screen hint mirroring the narration and removes it on cancel', () => {
        make(true);
        twoGroups();
        const hint = (): HTMLElement | null =>
            container.querySelector('.dv-keyboard-docking-hint');

        expect(hint()).toBeNull();

        // Target phase: the on-screen hint carries the same guidance the
        // LiveRegion speaks, and is aria-hidden so it is not announced twice.
        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(hint()?.textContent).toContain('Moving P2');
        expect(hint()?.textContent).toContain('Escape to cancel');
        expect(hint()?.getAttribute('aria-hidden')).toBe('true');

        // Follows the phase change into the edge phase.
        fireEvent.keyDown(dockview.element, { key: 'ArrowRight' });
        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        expect(hint()?.textContent).toContain('Tab into');

        // Removed once the move ends (edge → target → cancel).
        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        expect(hint()).toBeNull();
    });

    test('the on-screen hint mounts in the focused popout window, not the opener', () => {
        make(true);
        twoGroups();

        // Simulate a focused popout window whose document reports focus. The
        // hint must follow focus into that window (jsdom cannot open a real
        // second window, so stub the popout set the service reads).
        const popoutDoc = document.implementation.createHTMLDocument('popout');
        popoutDoc.hasFocus = () => true;
        const fakeWin = { document: popoutDoc } as unknown as Window;
        jest.spyOn(dockview, 'getPopoutWindows').mockReturnValue([fakeWin]);

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });

        // The hint is in the focused popout document, not the main container.
        expect(
            popoutDoc.querySelector('.dv-keyboard-docking-hint')?.textContent
        ).toContain('Moving P2');
        expect(container.querySelector('.dv-keyboard-docking-hint')).toBeNull();

        fireEvent.keyDown(dockview.element, { key: 'Escape' });
    });

    test('a popout whose document throws on access is skipped (hint falls back to the main window)', () => {
        make(true);
        twoGroups();

        // A closing / cross-origin popout can throw on `.document`; the focus
        // scan must swallow that and fall back to the main window.
        const fakeWin = {
            get document(): Document {
                throw new Error('window is closing');
            },
        } as unknown as Window;
        jest.spyOn(dockview, 'getPopoutWindows').mockReturnValue([fakeWin]);

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });

        // Fell back to the main container without throwing.
        expect(
            container.querySelector('.dv-keyboard-docking-hint')?.textContent
        ).toContain('Moving P2');

        fireEvent.keyDown(dockview.element, { key: 'Escape' });
    });

    test('renders the drop preview during the move and clears it on cancel', () => {
        make(true);
        twoGroups();
        expect(container.querySelector('.dv-drop-target')).toBeNull();

        // The move reuses the same drop-preview overlay a mouse drag shows, so
        // keyboard and pointer previews stay a single source of truth.
        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(container.querySelector('.dv-drop-target')).not.toBeNull();

        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        expect(container.querySelector('.dv-drop-target')).toBeNull();
    });

    test('clears the drop preview after committing a move', () => {
        make(true);
        twoGroups();

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        fireEvent.keyDown(dockview.element, { key: 'ArrowRight' }); // target the other group
        fireEvent.keyDown(dockview.element, { key: 'Enter' }); // → edge phase
        fireEvent.keyDown(dockview.element, { key: 'Enter' }); // commit (tab-into)

        expect(container.querySelector('.dv-drop-target')).toBeNull();
    });

    test('a group removed mid-move re-resolves the target against the live grid', () => {
        make(true);
        // three side-by-side groups; pC is active → the move starts on pC's group
        dockview.addPanel({ id: 'pA', component: 'default', title: 'A' });
        dockview.addPanel({
            id: 'pB',
            component: 'default',
            title: 'B',
            position: { direction: 'right' },
        });
        dockview.addPanel({
            id: 'pC',
            component: 'default',
            title: 'C',
            position: { direction: 'right' },
        });
        expect(dockview.groups).toHaveLength(3);

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        // step the target off the source's own group onto a neighbour
        fireEvent.keyDown(dockview.element, { key: 'ArrowLeft' });

        const previewed = dockview.groups.find(
            (g) => !!g.element.querySelector('.dv-drop-target')
        )!;
        expect(previewed).toBeDefined();
        expect(previewed).not.toBe(dockview.getGroupPanel('pC')!.group);

        // remove the previewed target out from under the armed move
        dockview.removeGroup(previewed);
        expect(dockview.groups).toHaveLength(2);

        // A phase change (Enter) re-renders the *same* target index. Against a
        // stale snapshot that index is now the removed, disposed group: the
        // preview would be drawn on a detached element no longer in the layout
        // (and in a real DOM the disposed drop-target teardown throws out of the
        // keydown handler, stranding the move). The fix re-resolves against the
        // live grid, so the preview lands on a group that is still present.
        expect(() => {
            fireEvent.keyDown(dockview.element, { key: 'Enter' });
        }).not.toThrow();

        const previewedAfter = dockview.groups.find(
            (g) => !!g.element.querySelector('.dv-drop-target')
        );
        expect(previewedAfter).toBeDefined();

        // the move stays coherent: committing docks into that live group and
        // tears down cleanly (attribute cleared, no dangling overlay).
        fireEvent.keyDown(dockview.element, { key: 'Enter' });
        expect(container.querySelector('[data-dv-kbd-moving]')).toBeNull();
        expect(container.querySelector('.dv-drop-target')).toBeNull();
    });

    test('Ctrl+Shift+F floats the moving panel from the target phase', () => {
        make(true);
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
        expect(dockview.groups).toHaveLength(1); // p1, p2 tabs in one group
        expect(dockview.floatingGroups).toHaveLength(0);

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).toContain('Moving P2');

        // float as a terminal action, no edge phase
        fireEvent.keyDown(dockview.element, {
            key: 'f',
            ctrlKey: true,
            shiftKey: true,
        });

        expect(region().textContent).toBe('P2 floated.');
        expect(dockview.floatingGroups).toHaveLength(1);
    });

    test('float is refused while disableFloatingGroups is set', () => {
        make(true);
        dockview.updateOptions({ disableFloatingGroups: true });
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        fireEvent.keyDown(dockview.element, {
            key: 'f',
            ctrlKey: true,
            shiftKey: true,
        });

        expect(region().textContent).toBe('That move is not allowed.');
        expect(
            container.querySelector('.dv-keyboard-docking-hint')?.textContent
        ).toBe('That move is not allowed.');
        expect(dockview.floatingGroups).toHaveLength(0);
        // the move goes on, so another target can be picked
        expect(container.querySelector('[data-dv-kbd-moving]')).not.toBeNull();
        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        expect(container.querySelector('[data-dv-kbd-moving]')).toBeNull();
    });

    test('float is rebindable', () => {
        make({ keymap: { float: 'alt+f' } });
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        // the default binding no longer floats
        fireEvent.keyDown(dockview.element, {
            key: 'f',
            ctrlKey: true,
            shiftKey: true,
        });
        expect(dockview.floatingGroups).toHaveLength(0);

        // the rebound key does
        fireEvent.keyDown(dockview.element, { key: 'f', altKey: true });
        expect(dockview.floatingGroups).toHaveLength(1);
    });

    test('does nothing when keyboardNavigation is off (default)', () => {
        make(false);
        twoGroups();

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region().textContent).not.toContain('Moving');
        expect(dockview.groups).toHaveLength(2);
    });
});

/**
 * Switch tabs within the focused group by keyboard. Ctrl+] / Ctrl+[ cycle
 * the active group's panels (wrapping round), driven by the rebindable keymap.
 */
describe('accessibility: tab switching', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (
        keyboardNavigation: boolean | { keymap?: Record<string, string> }
    ): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
    };

    const threeTabs = (): void => {
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
        dockview.addPanel({ id: 'p3', component: 'default', title: 'P3' });
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('Ctrl+] advances to the next tab and wraps round', () => {
        make(true);
        threeTabs(); // one group, p3 active
        expect(dockview.activePanel?.id).toBe('p3');

        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p1'); // wrapped past the end

        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p2');
    });

    test('Ctrl+[ steps back to the previous tab and wraps round', () => {
        make(true);
        threeTabs(); // p3 active

        fireEvent.keyDown(dockview.element, { key: '[', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p2');

        fireEvent.keyDown(dockview.element, { key: '[', ctrlKey: true });
        fireEvent.keyDown(dockview.element, { key: '[', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p3'); // wrapped past the start
    });

    test('a rebound keymap is honoured (and the default no longer fires)', () => {
        make({ keymap: { nextTab: 'alt+n' } });
        threeTabs(); // p3 active

        // default binding is overridden, so Ctrl+] does nothing now
        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p3');

        fireEvent.keyDown(dockview.element, { key: 'n', altKey: true });
        expect(dockview.activePanel?.id).toBe('p1');
    });

    test('does nothing when keyboardNavigation is off', () => {
        make(false);
        threeTabs(); // p3 active

        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p3');
    });

    test('pulls focus back into the dock after switching (so it keeps working)', () => {
        make(true);
        threeTabs(); // p3 active, single group
        const group = dockview.activeGroup!;
        // switching hides the previously focused content; without restoring
        // focus it would fall to <body> and gate out the next key
        const spy = jest.spyOn(group.model, 'focusContent');

        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });

        expect(dockview.activePanel?.id).toBe('p1');
        expect(spy).toHaveBeenCalled();
    });
});

/**
 * Pin / unpin the active panel by keyboard, Ctrl+Shift+Enter by default,
 * rebindable via `keymap.togglePin`. Inert unless `pinnedTabs.enabled`.
 */
describe('accessibility: toggle pin', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (
        keyboardNavigation: boolean | { keymap?: Record<string, string> },
        pinnedTabs?: { enabled?: boolean }
    ): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
            pinnedTabs,
        });
        dockview.layout(1000, 1000);
    };

    const twoTabs = (): void => {
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
    };

    const pressTogglePin = (): void => {
        fireEvent.keyDown(dockview.element, {
            key: 'Enter',
            ctrlKey: true,
            shiftKey: true,
        });
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('Ctrl+Shift+Enter pins then unpins the active panel', () => {
        make(true, { enabled: true });
        twoTabs(); // p2 active
        expect(dockview.activePanel?.api.isPinned).toBe(false);

        pressTogglePin();
        expect(dockview.activePanel?.api.isPinned).toBe(true);

        pressTogglePin();
        expect(dockview.activePanel?.api.isPinned).toBe(false);
    });

    test('no-op when pinnedTabs is not enabled', () => {
        make(true); // pinnedTabs undefined
        twoTabs();

        pressTogglePin();
        expect(dockview.activePanel?.api.isPinned).toBe(false);
    });

    test('a rebound keymap.togglePin is honoured (default no longer fires)', () => {
        make({ keymap: { togglePin: 'alt+p' } }, { enabled: true });
        twoTabs();

        // default binding overridden, so Ctrl+Shift+Enter does nothing now
        pressTogglePin();
        expect(dockview.activePanel?.api.isPinned).toBe(false);

        fireEvent.keyDown(dockview.element, { key: 'p', altKey: true });
        expect(dockview.activePanel?.api.isPinned).toBe(true);
    });

    test('keeps focus inside the dock after toggling', () => {
        make(true, { enabled: true });
        twoTabs();
        const group = dockview.activeGroup!;
        // pinning re-orders the strip, which can strand focus on <body>
        const spy = jest.spyOn(group.model, 'focusContent');

        pressTogglePin();

        expect(dockview.activePanel?.api.isPinned).toBe(true);
        expect(spy).toHaveBeenCalled();
    });
});

/**
 * Jump focus from panel content into the active group's tab strip
 * (Ctrl+Shift+\ by default), from where the tablist's own roving-tabindex
 * arrow navigation takes over.
 */
describe('accessibility: focus the tab strip', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (
        keyboardNavigation: boolean | { keymap?: Record<string, string> }
    ): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
    };

    const threeTabs = (): void => {
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
        dockview.addPanel({ id: 'p3', component: 'default', title: 'P3' });
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('Ctrl+Shift+\\ focuses the active group active tab', () => {
        make(true);
        threeTabs(); // one group, p3 active

        fireEvent.keyDown(dockview.element, {
            key: '\\',
            ctrlKey: true,
            shiftKey: true,
        });

        const active = document.activeElement as HTMLElement;
        expect(active?.getAttribute('role')).toBe('tab');
        expect(active?.textContent).toContain('P3');
    });

    test('a rebound focusTabs keymap is honoured (and the default no longer fires)', () => {
        make({ keymap: { focusTabs: 'alt+t' } });
        threeTabs();

        fireEvent.keyDown(dockview.element, {
            key: '\\',
            ctrlKey: true,
            shiftKey: true,
        });
        expect(
            (document.activeElement as HTMLElement)?.getAttribute('role')
        ).not.toBe('tab');

        fireEvent.keyDown(dockview.element, { key: 't', altKey: true });
        expect((document.activeElement as HTMLElement)?.textContent).toContain(
            'P3'
        );
    });

    test('does nothing when keyboardNavigation is off', () => {
        make(false);
        threeTabs();

        fireEvent.keyDown(dockview.element, {
            key: '\\',
            ctrlKey: true,
            shiftKey: true,
        });
        expect(
            (document.activeElement as HTMLElement)?.getAttribute('role')
        ).not.toBe('tab');
    });
});

/**
 * Move focus between groups by keyboard. F6 / Shift+F6 step to the next /
 * previous group in gridview order (wrapping round).
 */
describe('accessibility: group focus navigation', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (keyboardNavigation: boolean): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
    };

    const threeGroups = (): void => {
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            title: 'P2',
            position: { direction: 'right' },
        });
        dockview.addPanel({
            id: 'p3',
            component: 'default',
            title: 'P3',
            position: { direction: 'right' },
        });
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('F6 moves focus to the next group and wraps round', () => {
        make(true);
        threeGroups(); // three groups; p3's group active
        expect(dockview.activeGroup?.id).toBe(dockview.groups[2].id);

        fireEvent.keyDown(dockview.element, { key: 'F6' });
        expect(dockview.activeGroup?.id).toBe(dockview.groups[0].id); // wrapped

        fireEvent.keyDown(dockview.element, { key: 'F6' });
        expect(dockview.activeGroup?.id).toBe(dockview.groups[1].id);
    });

    test('Shift+F6 moves focus to the previous group and wraps round', () => {
        make(true);
        threeGroups(); // p3's group active (index 2)

        fireEvent.keyDown(dockview.element, { key: 'F6', shiftKey: true });
        expect(dockview.activeGroup?.id).toBe(dockview.groups[1].id);

        fireEvent.keyDown(dockview.element, { key: 'F6', shiftKey: true });
        fireEvent.keyDown(dockview.element, { key: 'F6', shiftKey: true });
        expect(dockview.activeGroup?.id).toBe(dockview.groups[2].id); // wrapped
    });

    test('does nothing when keyboardNavigation is off', () => {
        make(false);
        threeGroups();
        const before = dockview.activeGroup?.id;

        fireEvent.keyDown(dockview.element, { key: 'F6' });
        expect(dockview.activeGroup?.id).toBe(before);
    });
});

/**
 * Spatial group focus. Ctrl+Shift+Arrow focuses the group geometrically in
 * that direction. jsdom has no layout, so a clean 2x2 grid is mocked via
 * getBoundingClientRect.
 */
describe('accessibility: spatial group focus', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation: true,
        });
        dockview.layout(200, 200);
    };

    const groupOf = (panelId: string) =>
        dockview.groups.find((g) => g.panels.some((p) => p.id === panelId))!;

    const setRect = (panelId: string, left: number, top: number): void => {
        groupOf(panelId).element.getBoundingClientRect = () =>
            ({
                left,
                top,
                width: 100,
                height: 100,
                right: left + 100,
                bottom: top + 100,
                x: left,
                y: top,
                toJSON: () => ({}),
            }) as DOMRect;
    };

    const grid2x2 = (): void => {
        dockview.addPanel({ id: 'tl', component: 'default' });
        dockview.addPanel({
            id: 'tr',
            component: 'default',
            position: { referencePanel: 'tl', direction: 'right' },
        });
        dockview.addPanel({
            id: 'bl',
            component: 'default',
            position: { referencePanel: 'tl', direction: 'below' },
        });
        dockview.addPanel({
            id: 'br',
            component: 'default',
            position: { referencePanel: 'tr', direction: 'below' },
        });
        // pin a clean 2x2 geometry regardless of jsdom's (absent) layout
        setRect('tl', 0, 0);
        setRect('tr', 100, 0);
        setRect('bl', 0, 100);
        setRect('br', 100, 100);
    };

    const dir = (key: string): void => {
        fireEvent.keyDown(dockview.element, {
            key,
            ctrlKey: true,
            shiftKey: true,
        });
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('Ctrl+Shift+Right / Down focus the neighbouring group', () => {
        make();
        grid2x2();
        expect(dockview.groups).toHaveLength(4);
        groupOf('tl').api.setActive();
        expect(dockview.activeGroup).toBe(groupOf('tl'));

        dir('ArrowRight');
        expect(dockview.activeGroup).toBe(groupOf('tr'));

        groupOf('tl').api.setActive();
        dir('ArrowDown');
        expect(dockview.activeGroup).toBe(groupOf('bl'));
    });

    test('picks the dominant-axis neighbour, not a diagonal one', () => {
        make();
        grid2x2();
        groupOf('tl').api.setActive();

        // 'right' from top-left must land on top-right, never bottom-right
        dir('ArrowRight');
        expect(dockview.activeGroup).toBe(groupOf('tr'));
        expect(dockview.activeGroup).not.toBe(groupOf('br'));
    });

    test('does nothing when there is no group in that direction', () => {
        make();
        grid2x2();
        groupOf('tl').api.setActive();

        dir('ArrowLeft'); // nothing to the left of top-left
        expect(dockview.activeGroup).toBe(groupOf('tl'));
    });
});

/**
 * L4 focus management: closing a panel/group that holds focus must hand it to
 * a deterministic neighbour, never drop it on <body>. The service snapshots
 * focus before the remove and restores after if it was pulled out of the dock.
 */
describe('accessibility: focus restore on close', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (keyboardNavigation: boolean): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
    };

    // one group, two tabs; only the active tab carries aria-selected="true"
    const twoTabs = (): void => {
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
    };

    const activeTab = (): HTMLElement =>
        container.querySelector('.dv-tab[aria-selected="true"]') as HTMLElement;

    const remove = (id: string): void =>
        dockview.removePanel(dockview.panels.find((p) => p.id === id)!);

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('returns focus to a neighbour when the close pulls it out of the dock', () => {
        make(true);
        twoTabs(); // p2 active
        activeTab().focus(); // focus p2's tab, a real in-dock focusable element
        expect(container.contains(document.activeElement)).toBe(true);

        const group = dockview.activeGroup!;
        const spy = jest.spyOn(group.model, 'focusContent');

        remove('p2'); // p2's tab removed → focus falls to <body>

        expect(dockview.activePanel?.id).toBe('p1'); // neighbour activated
        expect(spy).toHaveBeenCalled(); // and focus restored to it
    });

    test('does not steal focus when focus was outside the dock', () => {
        make(true);
        twoTabs();
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        outside.focus();
        expect(container.contains(document.activeElement)).toBe(false);

        const spy = jest.spyOn(dockview.activeGroup!.model, 'focusContent');
        remove('p1'); // closing a background tab while focused elsewhere

        expect(spy).not.toHaveBeenCalled();
        outside.remove();
    });

    test('off when keyboardNavigation is disabled', () => {
        make(false);
        twoTabs();
        activeTab().focus();

        const spy = jest.spyOn(dockview.activeGroup!.model, 'focusContent');
        remove('p2');

        expect(spy).not.toHaveBeenCalled();
    });
});

/**
 * L4 focus across maximize/restore. Maximizing hides sibling groups via
 * visibility toggling and leaves the maximized group's DOM in place, so the
 * active panel keeps focus across the transition. This guards against a future
 * change that re-renders on maximize (which would silently drop focus).
 */
describe('accessibility: focus across maximize', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation: true,
        });
        dockview.layout(1000, 1000);
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('maximize and restore keep focus on the active group', () => {
        make();
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            title: 'P2',
            position: { direction: 'right' },
        });
        const group = dockview.activeGroup!;
        const tab = group.element.querySelector('.dv-tab') as HTMLElement;
        tab.focus();
        expect(container.contains(document.activeElement)).toBe(true);

        group.api.maximize();
        expect(group.api.isMaximized()).toBe(true);
        expect(container.contains(document.activeElement)).toBe(true);

        group.api.exitMaximized();
        expect(group.api.isMaximized()).toBe(false);
        expect(container.contains(document.activeElement)).toBe(true);
    });

    test('maximizing a different group restores focus into the maximized group', () => {
        make();
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            title: 'P2',
            position: { direction: 'right' },
        });
        const [g1, g2] = dockview.groups;

        // Focus lives in g1; we maximize the *other* group (g2), which hides g1.
        (g1.element.querySelector('.dv-tab') as HTMLElement).focus();
        expect(container.contains(document.activeElement)).toBe(true);

        // jsdom doesn't blur a hidden element (the whole reason this case slips
        // through in unit-land), so emulate the real browser dropping focus to
        // <body> when g1 is hidden, during the will phase, after the service
        // has already snapshotted that focus was inside the dock.
        const sub = dockview.onWillMutateLayout((e) => {
            if (e.kind === 'maximize') {
                (document.activeElement as HTMLElement | null)?.blur();
            }
        });
        // setActive (which maximize calls) does not move DOM focus, so a call to
        // the maximized group's focusContent can only come from the restore.
        const spy = jest.spyOn(g2.model, 'focusContent');

        g2.api.maximize();
        sub.dispose();

        expect(g2.api.isMaximized()).toBe(true);
        expect(spy).toHaveBeenCalled();
    });
});

/**
 * L4: Esc inside a floating group returns focus to the invoking control (the
 * last thing focused in the main dock). Runs in the bubble phase and respects
 * defaultPrevented so panel content that uses Esc keeps priority.
 */
describe('accessibility: floating group Esc returns focus', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (keyboardNavigation: boolean): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
    };

    const setup = (): void => {
        dockview.addPanel({ id: 'main', component: 'default', title: 'Main' });
        dockview.addPanel({
            id: 'float',
            component: 'default',
            title: 'Float',
            floating: true,
        });
    };

    const mainTab = (): HTMLElement =>
        Array.from(container.querySelectorAll('.dv-tab')).find(
            (t) => !(t as HTMLElement).closest('[role="dialog"]')
        ) as HTMLElement;
    const floatTab = (): HTMLElement =>
        container.querySelector('[role="dialog"] .dv-tab') as HTMLElement;

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('Esc inside a float returns focus to the invoking control', () => {
        make(true);
        setup();
        const invoker = mainTab();
        invoker.focus(); // tracked as the invoking control
        floatTab().focus(); // now focused inside the float
        expect(floatTab().closest('[role="dialog"]')).toBeTruthy();

        fireEvent.keyDown(floatTab(), { key: 'Escape', bubbles: true });
        expect(document.activeElement).toBe(invoker);
    });

    test('does not hijack Esc that panel content handles (defaultPrevented)', () => {
        make(true);
        setup();
        mainTab().focus();
        const ft = floatTab();
        ft.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
            }
        });
        ft.focus();

        fireEvent.keyDown(ft, { key: 'Escape', bubbles: true });
        expect(document.activeElement).toBe(ft); // stayed in the float
    });

    test('off when keyboardNavigation is disabled', () => {
        make(false);
        setup();
        mainTab().focus();
        const ft = floatTab();
        ft.focus();

        fireEvent.keyDown(ft, { key: 'Escape', bubbles: true });
        expect(document.activeElement).toBe(ft); // not restored
    });
});

class ButtonPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        const b1 = document.createElement('button');
        b1.textContent = 'b1';
        const b2 = document.createElement('button');
        b2.textContent = 'b2';
        this.element.append(b1, b2);
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

/**
 * L4: Tab is trapped within a floating group. At the last tabbable Tab wraps
 * to the first, at the first Shift+Tab wraps to the last, so focus doesn't leak
 * to the grid behind the (non-modal) float.
 */
describe('accessibility: floating group Tab containment', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (keyboardNavigation: boolean): void => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new ButtonPanel(),
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
        dockview.addPanel({ id: 'main', component: 'default', title: 'Main' });
        dockview.addPanel({
            id: 'float',
            component: 'default',
            title: 'Float',
            floating: true,
        });
    };

    // mirror the service's tabbable query so the test is robust to float chrome
    const tabbables = (): HTMLElement[] => {
        const float = container.querySelector('[role="dialog"]')!;
        return Array.from(
            float.querySelectorAll<HTMLElement>(
                'a[href], button:not([disabled]), input:not([disabled]), ' +
                    'select:not([disabled]), textarea:not([disabled]), [tabindex]'
            )
        ).filter((el) => el.tabIndex >= 0);
    };

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('Tab at the last tabbable wraps to the first', () => {
        make(true);
        const t = tabbables();
        expect(t.length).toBeGreaterThan(1);
        const first = t[0];
        const last = t[t.length - 1];

        last.focus();
        fireEvent.keyDown(last, { key: 'Tab', bubbles: true });
        expect(document.activeElement).toBe(first);
    });

    test('Shift+Tab at the first tabbable wraps to the last', () => {
        make(true);
        const t = tabbables();
        const first = t[0];
        const last = t[t.length - 1];

        first.focus();
        fireEvent.keyDown(first, { key: 'Tab', shiftKey: true, bubbles: true });
        expect(document.activeElement).toBe(last);
    });

    test('Tab from non-tabbable plumbing (content container) stays in the float', () => {
        // the real-browser leak: focus on the tabindex="-1" content container
        // matched no tabbable, so default Tab escaped to the grid behind
        make(true);
        const float = container.querySelector('[role="dialog"]')!;
        const content = float.querySelector(
            '.dv-content-container'
        ) as HTMLElement;
        content.focus();

        fireEvent.keyDown(content, { key: 'Tab', bubbles: true });
        expect(document.activeElement).toBe(tabbables()[0]); // not the grid
    });

    const floatContent = (): Element => {
        const content = container.querySelector(
            '[role="dialog"] .dv-content-container'
        );
        if (!content) {
            throw new Error('expected a floating content container');
        }
        return content;
    };

    test('Tab that the field itself handles stays with it', () => {
        // a code editor that indents on Tab prevents it in its own listener,
        // which runs after the document capture phase
        make(true);
        const content = floatContent();
        const editor = document.createElement('textarea');
        editor.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                e.preventDefault();
            }
        });
        content.appendChild(editor);

        editor.focus();
        fireEvent.keyDown(editor, { key: 'Tab', bubbles: true });
        expect(document.activeElement).toBe(editor);
    });

    test('Tab whose propagation content stops is left alone', () => {
        make(true);
        const editor = document.createElement('textarea');
        editor.addEventListener('keydown', (e) => e.stopPropagation());
        floatContent().appendChild(editor);

        editor.focus();
        const notCancelled = fireEvent.keyDown(editor, {
            key: 'Tab',
            bubbles: true,
            cancelable: true,
        });
        expect(notCancelled).toBe(true);
        expect(document.activeElement).toBe(editor);
    });

    test('Tab from a text input that does not handle it still cycles', () => {
        make(true);
        const content = floatContent();
        const input = document.createElement('input');
        content.appendChild(input);
        const t = tabbables();
        expect(t[t.length - 1]).toBe(input);

        input.focus();
        fireEvent.keyDown(input, { key: 'Tab', bubbles: true });
        expect(document.activeElement).toBe(t[0]);
    });

    test('off when keyboardNavigation is disabled', () => {
        make(false);
        const t = tabbables();
        const last = t[t.length - 1];

        last.focus();
        fireEvent.keyDown(last, { key: 'Tab', bubbles: true });
        expect(document.activeElement).toBe(last); // not wrapped
    });
});

/**
 * L5 i18n: the keyboard-docking narration flows through the same `messages`
 * catalog as the announcements, so a translator owns every string.
 */
describe('accessibility: docking narration i18n', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('the messages catalog localises docking narration', () => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation: true,
            messages: {
                movePickTarget: (source) => `Deplacement ${source}.`,
                moveCancelled: () => 'Annule.',
            },
        });
        dockview.layout(1000, 1000);
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            title: 'P2',
            position: { direction: 'right' },
        });
        const region = container.querySelector(
            '.dv-live-region'
        ) as HTMLElement;

        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });
        expect(region.textContent).toBe('Deplacement P2.');

        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        expect(region.textContent).toBe('Annule.');
    });
});

/**
 * While a keyboard move is armed, the default navigation keys must stand down
 * so the move isn't double-handled (the docking module owns the keys then).
 */
describe('accessibility: move-mode takes precedence over navigation', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('a navigation key (Ctrl+]) does not switch tabs while move mode is armed', () => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            keyboardNavigation: true,
        });
        dockview.layout(1000, 1000);
        // two tabs in one group; p2 is active
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            title: 'P2',
        });
        expect(dockview.activePanel?.id).toBe('p2');

        // arm keyboard docking
        fireEvent.keyDown(dockview.element, { key: 'm', ctrlKey: true });

        // a free nav key now must be ignored (no tab switch)
        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p2');

        // cancelling restores normal navigation (Ctrl+] now switches tabs)
        fireEvent.keyDown(dockview.element, { key: 'Escape' });
        fireEvent.keyDown(dockview.element, { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p1');
    });
});

/**
 * A dock mounted inside an open shadow root: document-level listeners see its
 * events retargeted to the shadow host, and `document.activeElement` is the
 * host, so the services must resolve the originating node and the shadow
 * root's `activeElement` instead.
 */
describe('accessibility: dock inside a shadow root', () => {
    let shadowHost: HTMLElement;
    let shadow: ShadowRoot;
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const make = (): void => {
        shadowHost = document.createElement('div');
        document.body.appendChild(shadowHost);
        shadow = shadowHost.attachShadow({ mode: 'open' });
        container = document.createElement('div');
        shadow.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new ButtonPanel(),
            keyboardNavigation: true,
        });
        dockview.layout(1000, 1000);
    };

    const withFloat = (): HTMLElement => {
        dockview.addPanel({ id: 'main', component: 'default', title: 'Main' });
        dockview.addPanel({
            id: 'float',
            component: 'default',
            title: 'Float',
            floating: true,
        });
        return container.querySelector('[role="dialog"]') as HTMLElement;
    };

    // composed, so it crosses the shadow boundary to the document listeners
    const key = (el: Element, init: KeyboardEventInit): void => {
        el.dispatchEvent(
            new KeyboardEvent('keydown', {
                bubbles: true,
                cancelable: true,
                composed: true,
                ...init,
            })
        );
    };

    const activeTab = (): HTMLElement =>
        container.querySelector('.dv-tab[aria-selected="true"]') as HTMLElement;

    afterEach(() => {
        dockview.dispose();
        shadowHost.remove();
    });

    test('Ctrl+] switches tabs from a key pressed inside the shadow root', () => {
        make();
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
        expect(dockview.activePanel?.id).toBe('p2');

        key(activeTab(), { key: ']', ctrlKey: true });
        expect(dockview.activePanel?.id).toBe('p1');
    });

    test('Ctrl+M enters move mode from a key pressed inside the shadow root', () => {
        make();
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });

        key(activeTab(), { key: 'm', ctrlKey: true });
        expect(
            container.querySelector('.dv-live-region')?.textContent
        ).toContain('Moving P1');
    });

    test('closing the focused panel restores focus into the dock', () => {
        make();
        dockview.addPanel({ id: 'p1', component: 'default', title: 'P1' });
        dockview.addPanel({ id: 'p2', component: 'default', title: 'P2' });
        activeTab().focus();
        expect(document.activeElement).toBe(shadowHost);
        expect(shadow.activeElement).toBe(activeTab());

        const group = dockview.activeGroup as DockviewGroupPanel;
        const spy = jest.spyOn(group.model, 'focusContent');
        dockview.removePanel(group.activePanel as IDockviewPanel); // p2

        expect(spy).toHaveBeenCalled();
    });

    test('Esc inside a float returns focus to the invoking control', () => {
        make();
        const float = withFloat();
        const invoker = Array.from(
            container.querySelectorAll<HTMLElement>('.dv-tab')
        ).find((t) => !float.contains(t)) as HTMLElement;
        const floatTab = float.querySelector('.dv-tab') as HTMLElement;

        invoker.focus();
        floatTab.focus();
        key(floatTab, { key: 'Escape' });

        expect(shadow.activeElement).toBe(invoker);
    });

    test('Esc returns to the last control after focus moved within the shadow root', () => {
        // A focus move between two controls inside the same shadow root never
        // reaches a document-level focusin listener, so it must be tracked on
        // the shadow root itself.
        make();
        const float = withFloat();
        const tab = Array.from(
            container.querySelectorAll<HTMLElement>('.dv-tab')
        ).find((t) => !float.contains(t)) as HTMLElement;
        const button = Array.from(
            container.querySelectorAll<HTMLElement>('button')
        ).find((b) => !float.contains(b)) as HTMLElement;
        const floatTab = float.querySelector('.dv-tab') as HTMLElement;

        tab.focus(); // enters the shadow root from outside
        button.focus(); // intra-root move
        floatTab.focus();
        key(floatTab, { key: 'Escape' });

        expect(shadow.activeElement).toBe(button);
    });

    test('tracks intra-root focus when the dock is moved into a shadow root later', () => {
        shadowHost = document.createElement('div');
        document.body.appendChild(shadowHost);
        shadow = shadowHost.attachShadow({ mode: 'open' });
        container = document.createElement('div');
        document.body.appendChild(container); // light DOM at construction
        dockview = new DockviewComponent(container, {
            createComponent: () => new ButtonPanel(),
            keyboardNavigation: true,
        });
        dockview.layout(1000, 1000);
        const float = withFloat();
        shadow.appendChild(container);

        const tab = Array.from(
            container.querySelectorAll<HTMLElement>('.dv-tab')
        ).find((t) => !float.contains(t)) as HTMLElement;
        const button = Array.from(
            container.querySelectorAll<HTMLElement>('button')
        ).find((b) => !float.contains(b)) as HTMLElement;
        const floatTab = float.querySelector('.dv-tab') as HTMLElement;

        tab.focus();
        button.focus();
        floatTab.focus();
        key(floatTab, { key: 'Escape' });

        expect(shadow.activeElement).toBe(button);
    });

    test('Tab wraps within a float and Shift+Tab steps back from the focused control', () => {
        make();
        const float = withFloat();
        const tabbables = Array.from(
            float.querySelectorAll<HTMLElement>('button, [tabindex]')
        ).filter((el) => el.tabIndex >= 0);
        expect(tabbables.length).toBeGreaterThan(2);
        const last = tabbables[tabbables.length - 1];

        last.focus();
        key(last, { key: 'Tab' });
        expect(shadow.activeElement).toBe(tabbables[0]);

        // Stepping back needs the float's real focused control, not the host
        // (which would read as "no index" and jump to the last tabbable).
        last.focus();
        key(last, { key: 'Tab', shiftKey: true });
        expect(shadow.activeElement).toBe(tabbables[tabbables.length - 2]);
    });
});
