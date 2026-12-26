import { fireEvent } from '@testing-library/dom';
import { DockviewComponent, type IContentRenderer } from 'dockview-core';

class FieldPanel implements IContentRenderer {
    readonly element = document.createElement('div');
    readonly input = document.createElement('input');
    readonly checkbox = document.createElement('input');
    readonly textarea = document.createElement('textarea');
    readonly editable = document.createElement('div');
    readonly plain = document.createElement('div');
    readonly shadowInput = document.createElement('input');

    constructor() {
        this.checkbox.type = 'checkbox';
        this.editable.setAttribute('contenteditable', 'true');
        this.editable.appendChild(document.createElement('span'));
        this.plain.tabIndex = 0;
        const shadowHost = document.createElement('div');
        shadowHost.attachShadow({ mode: 'open' }).appendChild(this.shadowInput);
        this.element.append(
            this.input,
            this.checkbox,
            this.textarea,
            this.editable,
            this.plain,
            shadowHost
        );
    }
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

type Field = 'input' | 'textarea' | 'contenteditable' | 'shadow input';

const SHORTCUTS: [string, KeyboardEventInit][] = [
    ['nextTab', { key: ']', ctrlKey: true }],
    ['prevTab', { key: '[', ctrlKey: true }],
    ['focusTabs', { key: '\\', ctrlKey: true, shiftKey: true }],
    ['togglePin', { key: 'Enter', ctrlKey: true, shiftKey: true }],
    ['dock', { key: 'm', ctrlKey: true }],
    ['focusGroupLeft', { key: 'ArrowLeft', ctrlKey: true, shiftKey: true }],
    ['focusGroupRight', { key: 'ArrowRight', ctrlKey: true, shiftKey: true }],
    ['focusGroupUp', { key: 'ArrowUp', ctrlKey: true, shiftKey: true }],
    ['focusGroupDown', { key: 'ArrowDown', ctrlKey: true, shiftKey: true }],
];

const FIELDS: Field[] = [
    'input',
    'textarea',
    'contenteditable',
    'shadow input',
];

describe('keyboard shortcuts in editable fields', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let panels: FieldPanel[];

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        panels = [];
        dockview = new DockviewComponent(container, {
            createComponent: () => {
                const p = new FieldPanel();
                panels.push(p);
                return p;
            },
            keyboardNavigation: true,
        });
        dockview.layout(1000, 1000);
        dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({ id: 'p2', component: 'default' });
        dockview.addPanel({
            id: 'p3',
            component: 'default',
            position: { direction: 'right' },
        });
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    function groupOf(id: string) {
        const panel = dockview.getGroupPanel(id);
        if (!panel) {
            throw new Error(`no panel ${id}`);
        }
        return panel.group;
    }

    function field(panel: FieldPanel, name: Field): HTMLElement {
        switch (name) {
            case 'input':
                return panel.input;
            case 'textarea':
                return panel.textarea;
            case 'contenteditable':
                return panel.editable.firstChild as HTMLElement;
            case 'shadow input':
                return panel.shadowInput;
        }
    }

    const cases = FIELDS.flatMap((f) =>
        SHORTCUTS.map(([name, init]) => [name, f, init] as const)
    );

    test.each(cases)('%s is left to a focused %s', (_name, f, init) => {
        const before = dockview.toJSON();
        const target = field(panels[1], f);
        expect(fireEvent.keyDown(target, init)).toBe(true);
        expect(dockview.toJSON()).toEqual(before);
    });

    test.each(SHORTCUTS)('%s still works from a checkbox', (_name, init) => {
        expect(fireEvent.keyDown(panels[1].checkbox, init)).toBe(false);
    });

    test('a contenteditable="false" island is not a text field', () => {
        const island = document.createElement('span');
        island.setAttribute('contenteditable', 'false');
        panels[1].element.appendChild(island);
        expect(fireEvent.keyDown(island, { key: ']', ctrlKey: true })).toBe(
            false
        );
    });

    test.each(FIELDS)('F6 moves focus out of a focused %s', (f) => {
        const target = field(panels[1], f);
        const left = groupOf('p2');
        const right = groupOf('p3');
        expect(dockview.activeGroup).toBe(right);
        dockview.doSetGroupActive(left);

        expect(fireEvent.keyDown(target, { key: 'F6' })).toBe(false);
        expect(dockview.activeGroup).toBe(right);

        expect(fireEvent.keyDown(target, { key: 'F6', shiftKey: true })).toBe(
            false
        );
    });

    test('nextTab still switches tabs from a non-editable panel element', () => {
        const group = groupOf('p2');
        dockview.doSetGroupActive(group);
        expect(group.activePanel?.id).toBe('p2');
        expect(
            fireEvent.keyDown(panels[1].plain, { key: ']', ctrlKey: true })
        ).toBe(false);
        expect(group.activePanel?.id).toBe('p1');
    });

    test('nextTab still switches tabs from a tab', () => {
        const group = groupOf('p2');
        dockview.doSetGroupActive(group);
        const tab = group.element.querySelector('.dv-tab') as HTMLElement;
        expect(fireEvent.keyDown(tab, { key: ']', ctrlKey: true })).toBe(false);
        expect(group.activePanel?.id).toBe('p1');
    });
});

describe('dock shortcuts and an open context menu', () => {
    test.each([
        ['focusNextGroup', { key: 'F6' }] as [string, KeyboardEventInit],
        ...SHORTCUTS,
    ])('%s does nothing from the menu', (_name, init) => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => new FieldPanel(),
            keyboardNavigation: true,
            pinnedTabs: { enabled: true },
            getTabContextMenuItems: () => ['close'],
        });
        dockview.layout(1000, 600);
        dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({ id: 'p2', component: 'default' });
        dockview.addPanel({
            id: 'p3',
            component: 'default',
            position: { direction: 'right' },
        });
        const tab = container.querySelector<HTMLElement>(
            '.dv-tab[aria-label="p2"]'
        )!;
        tab.focus();
        fireEvent.contextMenu(tab);
        const item = container.querySelector<HTMLElement>(
            '.dv-context-menu-item'
        )!;
        item.focus();
        const before = JSON.stringify(dockview.toJSON());

        // `true`: nothing prevented it, so nothing acted on it
        expect(fireEvent.keyDown(item, init)).toBe(true);

        expect(JSON.stringify(dockview.toJSON())).toBe(before);
        expect(document.activeElement).toBe(item);

        dockview.dispose();
        container.remove();
    });
});
