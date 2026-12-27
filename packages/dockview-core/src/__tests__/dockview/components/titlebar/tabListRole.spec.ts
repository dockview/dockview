import { DockviewComponent } from '../../../../dockview/dockviewComponent';
import { IContentRenderer } from '../../../../dockview/types';

class TestPanel implements IContentRenderer {
    readonly element = document.createElement('div');

    init(): void {
        // noop
    }
}

describe('the tablist of a tab strip', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        dockview.layout(1000, 1000);
        for (const id of ['p1', 'p2', 'p3']) {
            dockview.addPanel({ id, component: 'default' });
        }
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const strip = () => container.querySelector('.dv-tabs-container')!;

    /** The one `tablist`, checked to be the only one. */
    const tablist = () => {
        const lists = container.querySelectorAll('[role="tablist"]');
        expect(lists).toHaveLength(1);
        return lists[0];
    };

    /** The titles of the tabs the `tablist` owns, in its order. */
    const owned = () =>
        tablist()
            .getAttribute('aria-owns')!
            .split(' ')
            .map((id) =>
                document.getElementById(id)!.getAttribute('aria-label')
            );

    /** Chips are rendered on a microtask. */
    const rendered = () => Promise.resolve();

    const groupTab = async (panelId: string) => {
        const groupId = dockview.groups[0].id;
        const tabGroup = dockview.api.createTabGroup({ groupId });
        dockview.api.addPanelToTabGroup({
            groupId,
            tabGroupId: tabGroup.id,
            panelId,
        });
        await rendered();
        return tabGroup;
    };

    test('is the strip while it holds only tabs', () => {
        expect(tablist()).toBe(strip());
        expect(tablist().hasAttribute('aria-owns')).toBe(false);
    });

    test('with a chip, is an element that owns the tabs, until the chip goes', async () => {
        const tabGroup = await groupTab('p2');

        expect(tablist()).not.toBe(strip());
        expect(tablist().childElementCount).toBe(0);
        expect(strip().hasAttribute('aria-orientation')).toBe(false);
        expect(owned()).toEqual(['p1', 'p2', 'p3']);

        dockview.api.dissolveTabGroup({
            groupId: dockview.groups[0].id,
            tabGroupId: tabGroup.id,
        });
        await rendered();
        expect(tablist()).toBe(strip());
        expect(strip().getAttribute('aria-orientation')).toBe('horizontal');
    });

    test('follows tabs that are added, moved and closed', async () => {
        await groupTab('p2');

        dockview.addPanel({ id: 'p4', component: 'default' });
        expect(owned()).toEqual(['p1', 'p2', 'p3', 'p4']);

        const p4 = dockview.getGroupPanel('p4')!;
        p4.api.moveTo({ index: 0 });
        expect(owned()).toEqual(['p4', 'p1', 'p2', 'p3']);

        dockview.getGroupPanel('p1')!.api.close();
        expect(owned()).toEqual(['p4', 'p2', 'p3']);
    });

    test('takes the orientation of the strip', async () => {
        await groupTab('p2');

        dockview.groups[0].api.setHeaderPosition('left');
        expect(tablist().getAttribute('aria-orientation')).toBe('vertical');
        expect(strip().hasAttribute('aria-orientation')).toBe(false);
    });
});
