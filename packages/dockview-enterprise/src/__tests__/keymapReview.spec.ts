import { fireEvent } from '@testing-library/dom';
import { DockviewComponent, IContentRenderer } from 'dockview-core';

/**
 * Review evidence for DV-117 / DV-135 / DV-149: how the enterprise keyboard modules'
 * document capture listeners interact with panel content and host vetoes.
 */
class InputPanel implements IContentRenderer {
    element = document.createElement('div');
    input = document.createElement('input');
    constructor() {
        this.element.appendChild(this.input);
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

/**
 * Review evidence for DV-117 / DV-135: how the enterprise keyboard modules'
 * document capture listeners interact with panel content and host vetoes.
 */
describe('enterprise keymap review', () => {
    let container: HTMLElement;
    let panels: InputPanel[];

    function make(keyboardNavigation: any): DockviewComponent {
        container = document.createElement('div');
        document.body.appendChild(container);
        panels = [];
        const dockview = new DockviewComponent(container, {
            createComponent: () => {
                const p = new InputPanel();
                panels.push(p);
                return p;
            },
            keyboardNavigation,
        });
        dockview.layout(1000, 1000);
        dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addPanel({
            id: 'p2',
            component: 'default',
            position: { direction: 'right' },
        });
        return dockview;
    }

    afterEach(() => {
        container.remove();
    });

    test.each([
        [
            'ctrl+shift+arrowleft (select word left)',
            { key: 'ArrowLeft', ctrlKey: true, shiftKey: true },
        ],
        ['ctrl+[ (outdent in code editors)', { key: '[', ctrlKey: true }],
        ['ctrl+m', { key: 'm', ctrlKey: true }],
    ])('a text input inside a panel keeps %s', (_name, init) => {
        make(true);
        const input = panels[0].input;
        input.focus();
        const notCancelled = fireEvent.keyDown(input, init);
        expect(notCancelled).toBe(true);
    });

    test('a host veto from a window capture listener runs first but is ignored', () => {
        const dockview = make(true);
        dockview.addPanel({ id: 'p3', component: 'default' });
        const group = dockview.getGroupPanel('p3')!.group;
        const veto = (e: KeyboardEvent) => e.preventDefault();
        window.addEventListener('keydown', veto, true);
        try {
            expect(group.activePanel?.id).toBe('p3');
            fireEvent.keyDown(panels[2].element, { key: ']', ctrlKey: true });
        } finally {
            window.removeEventListener('keydown', veto, true);
        }
        // nextTab still ran despite the host's preventDefault.
        expect(group.activePanel?.id).not.toBe('p3');
    });

    test('docking keys are configurable at runtime though not in the type', () => {
        make({ keymap: { dock: 'ctrl+shift+m' } });
        const content = panels[0].element;
        expect(fireEvent.keyDown(content, { key: 'm', ctrlKey: true })).toBe(
            true
        );
    });
});
