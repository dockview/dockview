import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';

/** Focus and position of the free overflow list, opened from its button. */
describe('overflow list focus', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    const nextFrame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
    const query = (selector: string) =>
        container.querySelector<HTMLElement>(selector)!;
    const button = () => query('.dv-tabs-overflow-dropdown-root > button');
    const list = () => query('.dv-tabs-overflow-container');
    const press = (key: string) =>
        fireEvent.keyDown(document.activeElement!, { key });

    beforeEach(async () => {
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => undefined,
            }),
        });
        dockview.layout(1000, 600);
        for (const id of ['p1', 'p2', 'p3']) {
            dockview.addPanel({ id, component: 'default' });
        }
        // let the strip measure itself first
        await nextFrame();
        // jsdom measures nothing, so say which tabs are clipped
        (
            dockview.groups[0].model as any
        ).tabsContainer.tabs._onOverflowTabsChange.fire({
            tabs: ['p1', 'p2'],
            tabGroups: [],
            pinnedTabs: [],
            reset: false,
        });
        button().focus();
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('the list opens at the bottom left of the button', () => {
        jest.spyOn(button(), 'getBoundingClientRect').mockReturnValue({
            left: 300,
            bottom: 35,
            width: 40,
            height: 20,
        } as DOMRect);
        // not at the pointer
        fireEvent.click(button(), { clientX: 320, clientY: 20 });
        const { left, top } = list().parentElement!.style;
        expect([left, top]).toEqual(['300px', '35px']);
    });

    test('Escape closes the list and focuses the button', async () => {
        fireEvent.click(button());
        await nextFrame();
        expect(list().contains(document.activeElement)).toBe(true);
        expect(button().getAttribute('aria-expanded')).toBe('true');

        press('Escape');
        expect(list()).toBeNull();
        expect(document.activeElement).toBe(button());
        expect(button().getAttribute('aria-expanded')).toBe('false');
    });

    test('a second click closes the list', () => {
        fireEvent.click(button());
        fireEvent.click(button());
        expect(list()).toBeNull();
        expect(document.activeElement).toBe(button());
    });

    test('Enter activates the chosen tab and focuses it', async () => {
        // jsdom has no scrollIntoView
        const tab = query('.dv-tab[aria-label="p2"]');
        tab.scrollIntoView = jest.fn();
        fireEvent.click(button());
        await nextFrame();
        press('ArrowDown');
        press('Enter');
        expect(list()).toBeNull();
        expect(dockview.activePanel?.id).toBe('p2');
        expect(document.activeElement).toBe(tab);
    });
});
