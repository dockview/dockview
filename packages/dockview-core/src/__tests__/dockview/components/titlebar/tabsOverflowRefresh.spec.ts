import { DockviewComponent } from '../../../../dockview/dockviewComponent';

const rect = (left: number, width: number): DOMRect =>
    ({
        left,
        right: left + width,
        top: 0,
        bottom: 30,
        width,
        height: 30,
    }) as DOMRect;

/**
 * jsdom has no layout, so each item's width is set here and items sit one
 * after the other in a strip 300px wide.
 */
describe('tab overflow is measured again', () => {
    let resize: (element: Element) => void;
    let observed: Map<Element, () => void>;
    let dockview: DockviewComponent;
    const widths = new Map<Element, number>();

    beforeEach(() => {
        widths.clear();
        observed = new Map();
        jest.spyOn(window, 'ResizeObserver').mockImplementation((callback) => {
            const own = new Set<Element>();
            return {
                observe: (element: Element) => {
                    own.add(element);
                    observed.set(element, () =>
                        callback(
                            [{ target: element } as ResizeObserverEntry],
                            {} as ResizeObserver
                        )
                    );
                },
                unobserve: (element: Element) => {
                    own.delete(element);
                    observed.delete(element);
                },
                disconnect: () => own.forEach((el) => observed.delete(el)),
            };
        });
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation(
            (callback) => window.setTimeout(() => callback(0), 0)
        );
        jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) =>
            window.clearTimeout(id)
        );
        resize = (element) => observed.get(element)!();

        const container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
    });

    afterEach(() => {
        dockview.dispose();
        document.body.replaceChildren();
        jest.restoreAllMocks();
    });

    /** Past the microtasks and frames that measure the strip. */
    const settle = () =>
        new Promise<void>((resolve) => window.setTimeout(resolve, 10));
    const strip = () =>
        document.querySelector<HTMLElement>('.dv-tabs-container')!;
    const items = () =>
        Array.from(
            strip().querySelectorAll<HTMLElement>('.dv-tab, .dv-tab-group-chip')
        );
    const badge = () =>
        document.querySelector('.dv-tabs-overflow-dropdown-default')
            ?.textContent ?? '0';

    function layOut(): void {
        const widthOf = (item: Element) => widths.get(item) ?? 100;
        const list = strip();
        jest.spyOn(list, 'clientWidth', 'get').mockReturnValue(300);
        jest.spyOn(list, 'scrollWidth', 'get').mockImplementation(() =>
            items().reduce((sum, item) => sum + widthOf(item), 0)
        );
        list.getBoundingClientRect = () => rect(0, 300);
        for (const item of items()) {
            item.getBoundingClientRect = () => {
                const all = items();
                const before = all.slice(0, all.indexOf(item));
                return rect(
                    before.reduce((sum, each) => sum + widthOf(each), 0),
                    widthOf(item)
                );
            };
        }
    }

    async function setup(count: number): Promise<HTMLElement[]> {
        for (let i = 1; i <= count; i++) {
            dockview.addPanel({ id: `p${i}`, component: 'default' });
        }
        layOut();
        await settle();
        return items();
    }

    test('when a tab that is not active changes size', async () => {
        const [first] = await setup(4);
        expect(badge()).toBe('1');

        widths.set(first, 250);
        resize(first);
        await settle();
        expect(badge()).toBe('3');

        widths.set(first, 0);
        resize(first);
        await settle();
        expect(badge()).toBe('0');
    });

    test('when a tab group chip is added or changes size', async () => {
        await setup(3);
        expect(badge()).toBe('0');

        const { model } = dockview.groups[0];
        const tabGroup = model.createTabGroup({ label: 'A' });
        model.addPanelToTabGroup(tabGroup.id, 'p1');
        layOut();
        await settle();
        expect(badge()).toBe('1');

        const chip = strip().querySelector('.dv-tab-group-chip')!;
        widths.set(chip, 150);
        resize(chip);
        await settle();
        expect(badge()).toBe('2');
    });

    test('not for a tab that has closed', async () => {
        const [first] = await setup(4);
        expect(observed.has(first)).toBe(true);

        dockview.removePanel(dockview.getGroupPanel('p1')!);
        await settle();
        expect(observed.has(first)).toBe(false);
        expect(badge()).toBe('0');
    });
});
