import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewComponentOptions } from '../../dockview/options';
import { IContentRenderer } from '../../dockview/types';

/** DV-114 review prototype: closable-only slice of the capability seam. */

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

function create(
    options: Partial<DockviewComponentOptions> = {}
): DockviewComponent {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
        ...options,
    });
    dockview.layout(1000, 600);
    dockview.addPanel({ id: 'a', component: 'tool' });
    dockview.addPanel({ id: 'b', component: 'doc' });
    dockview.addPanel({ id: 'c', component: 'doc' });
    return dockview;
}

const tabOf = (d: DockviewComponent, id: string): HTMLElement =>
    d.getGroupPanel(id)!.view.tab.element.closest<HTMLElement>('.dv-tab')!;

const menuItem = (label: string): HTMLElement | undefined =>
    Array.from(
        document.querySelectorAll<HTMLElement>('.dv-context-menu-item')
    ).find((el) => el.textContent === label);

const PERMANENT_A: Partial<DockviewComponentOptions> = {
    resolveCapabilities: (n) =>
        n.kind === 'panel' && n.panel.id === 'a'
            ? { closable: false }
            : undefined,
};

describe('DV-114 prototype: closable', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('defaults to all-true without a resolver', () => {
        const d = create();
        expect(d.getGroupPanel('a')!.api.capabilities).toEqual({
            closable: true,
            movable: true,
            floatable: true,
            popoutable: true,
        });
    });

    test('host resolver narrows one panel only', () => {
        const d = create(PERMANENT_A);
        expect(d.getGroupPanel('a')!.api.capabilities.closable).toBe(false);
        expect(d.getGroupPanel('b')!.api.capabilities.closable).toBe(true);
    });

    test('a module resolver cannot widen what the host removed', () => {
        const d = create(PERMANENT_A);
        d.registerCapabilityResolver(() => ({ closable: true }));
        expect(d.getGroupPanel('a')!.api.capabilities.closable).toBe(false);
    });

    test('a module resolver can narrow further, and unregistering restores', () => {
        const d = create();
        const reg = d.registerCapabilityResolver(() => ({ closable: false }));
        expect(d.getGroupPanel('b')!.api.capabilities.closable).toBe(false);
        reg.dispose();
        expect(d.getGroupPanel('b')!.api.capabilities.closable).toBe(true);
    });

    test('default tab hides its close button and ignores a synthetic click', () => {
        const d = create(PERMANENT_A);
        const action = tabOf(d, 'a').querySelector<HTMLElement>(
            '.dv-default-tab-action'
        )!;
        expect(action.hidden).toBe(true);
        fireEvent.click(action);
        expect(d.getGroupPanel('a')).toBeTruthy();
    });

    test.each(['Delete', 'Backspace'])(
        '%s does not close a non-closable tab and leaves the event unhandled',
        (key) => {
            const d = create(PERMANENT_A);
            const ev = new KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
            });
            tabOf(d, 'a').dispatchEvent(ev);
            expect(d.getGroupPanel('a')).toBeTruthy();
            expect(ev.defaultPrevented).toBe(false);
            fireEvent.keyDown(tabOf(d, 'b'), { key });
            expect(d.getGroupPanel('b')).toBeUndefined();
        }
    );

    test('context menu: Close is disabled, Close All skips the permanent panel', () => {
        const d = create({
            ...PERMANENT_A,
            getTabContextMenuItems: () => ['close', 'closeAll'],
        });
        fireEvent.contextMenu(tabOf(d, 'a'));
        expect(
            menuItem('Close')!.classList.contains(
                'dv-context-menu-item--disabled'
            )
        ).toBe(true);
        fireEvent.click(menuItem('Close All')!);
        expect(d.panels.map((p) => p.id)).toEqual(['a']);
    });

    test('API mutators are not gated (ticket: gating is a module decision)', () => {
        const d = create(PERMANENT_A);
        d.getGroupPanel('a')!.api.close();
        expect(d.getGroupPanel('a')).toBeUndefined();
    });

    test('free read-only recipe: everything closable:false survives every stock route', () => {
        const d = create({
            resolveCapabilities: () => ({ closable: false }),
            getTabContextMenuItems: () => ['closeOthers', 'closeAll'],
        });
        fireEvent.keyDown(tabOf(d, 'b'), { key: 'Delete' });
        fireEvent.click(
            tabOf(d, 'b').querySelector<HTMLElement>('.dv-default-tab-action')!
        );
        fireEvent.contextMenu(tabOf(d, 'b'));
        fireEvent.click(menuItem('Close All')!);
        expect(d.panels).toHaveLength(3);
    });
});
