import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';

/**
 * Where each key puts focus in a strip of p1 to p5, with some of the tabs in a
 * collapsed tab group. `tab-strip-keys.spec.ts` covers a real layout.
 */
describe('tab strip keys beside a collapsed tab group', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
        for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
            dockview.addPanel({ id, component: 'default' });
        }
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const tab = (id: string) =>
        container.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        )!;

    async function collapse(...ids: string[]) {
        const { model } = dockview.groups[0];
        const tabGroup = model.createTabGroup();
        for (const id of ids) {
            model.addPanelToTabGroup(tabGroup.id, id);
        }
        tabGroup.collapse();
        // chips and the collapsed state render on a microtask
        await Promise.resolve();
        return tabGroup;
    }

    test.each([
        { key: 'ArrowRight', from: 'p1', hidden: ['p2', 'p3'], to: 'p4' },
        { key: 'ArrowLeft', from: 'p4', hidden: ['p2', 'p3'], to: 'p1' },
        { key: 'Home', from: 'p5', hidden: ['p1', 'p2'], to: 'p3' },
        { key: 'End', from: 'p1', hidden: ['p4', 'p5'], to: 'p3' },
        { key: 'ArrowRight', from: 'p3', hidden: ['p4', 'p5'], to: 'p3' },
        { key: 'ArrowLeft', from: 'p3', hidden: ['p1', 'p2'], to: 'p3' },
        { key: 'Delete', from: 'p1', hidden: ['p2', 'p3'], to: 'p4' },
        { key: 'Delete', from: 'p3', hidden: ['p4', 'p5'], to: 'p2' },
    ])('$key on $from with $hidden hidden focuses $to', async ({
        key,
        from,
        hidden,
        to,
    }) => {
        dockview.getGroupPanel(from)!.api.setActive();
        await collapse(...hidden);
        tab(from).focus();

        fireEvent.keyDown(tab(from), { key });

        expect(document.activeElement).toBe(tab(to));
        expect(tab(to).tabIndex).toBe(0);
    });

    test.each([
        { key: 'Enter', toggles: true },
        { key: ' ', toggles: true },
        { key: 'a', toggles: false },
    ])('"$key" on the chip toggles the group: $toggles', async ({
        key,
        toggles,
    }) => {
        const tabGroup = await collapse('p2', 'p3');
        const chip =
            container.querySelector<HTMLElement>('.dv-tab-group-chip')!;

        const notPrevented = fireEvent.keyDown(chip, { key });

        expect(tabGroup.collapsed).toBe(!toggles);
        // Space would scroll the page
        expect(notPrevented).toBe(key !== ' ');
    });
});
