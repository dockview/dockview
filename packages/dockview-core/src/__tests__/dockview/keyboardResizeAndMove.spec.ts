import { fireEvent } from '@testing-library/dom';
import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewComponentOptions } from '../../dockview/options';

describe('resizing and moving with the keyboard', () => {
    let container: HTMLElement;
    let outside: HTMLButtonElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;
    let announced: string[];

    const setup = (options: Partial<DockviewComponentOptions> = {}) => {
        announced = [];
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            announcer: ({ message }) => {
                announced.push(message);
            },
            ...options,
        } as DockviewComponentOptions);
        api = dockview.api;
        dockview.layout(1000, 600);
    };
    const add = (id: string, options: object = {}) =>
        api.addPanel({
            id,
            title: `T-${id}`,
            component: 'default',
            ...options,
        });
    const group = (id: string) => api.getPanel(id)!.group;
    const width = (id: string) => group(id).api.width;
    const content = (id: string) =>
        group(id).element.querySelector<HTMLElement>('.dv-content-container')!;
    const tab = (id: string) =>
        document.querySelector<HTMLElement>(
            `.dv-tab[data-tab-panel-id="${id}"]`
        )!;
    const press = (key: string, init: object = {}) =>
        fireEvent.keyDown(document.activeElement!, { key, ...init });
    const start = (el: HTMLElement) => {
        el.focus();
        return press('R', { altKey: true, shiftKey: true });
    };
    /** Every layout an app saving on `onDidLayoutChange` would store. */
    const saves = () => {
        const saved: object[] = [];
        api.onDidLayoutChange(() => saved.push(dockview.toJSON()));
        return saved;
    };
    const tick = () => new Promise((resolve) => setTimeout(resolve));
    const isResizing = () => !!document.querySelector('.dv-group-resizing');

    beforeEach(() => {
        container = document.createElement('div');
        outside = document.createElement('button');
        document.body.append(container, outside);
    });
    afterEach(() => {
        dockview.dispose();
        container.remove();
        outside.remove();
    });

    describe('resize mode', () => {
        const three = (options?: Partial<DockviewComponentOptions>) => {
            setup(options);
            add('a');
            add('b', { position: { direction: 'right' } });
            add('c', { position: { direction: 'right' } });
        };
        const widths = () => ['a', 'b', 'c'].map(width);

        test.each([
            ['its content', content],
            ['a tab', tab],
        ])('from %s: arrows resize and Enter keeps the size', (_, element) => {
            three();
            const before = width('b');
            expect(start(element('b'))).toBe(false);
            expect(group('b').element.className).toContain('dv-group-resizing');
            press('ArrowRight');
            expect(width('b')).toBe(before + 10);
            press('ArrowRight', { shiftKey: true });
            expect(width('b')).toBe(before + 60);
            press('ArrowLeft');
            expect(width('b')).toBe(before + 50);
            press('Enter');
            expect(isResizing()).toBe(false);
            expect(width('b')).toBe(before + 50);
            // the keys are its own again
            press('ArrowRight');
            expect(width('b')).toBe(before + 50);
            expect(announced.slice(-1)).toEqual([
                `Resized to ${Math.round(before + 50)} by 600 pixels.`,
            ]);
        });

        test('Escape puts every size back, however far the resize reached', () => {
            three();
            group('a').api.setSize({ width: 220 });
            const before = widths();
            start(content('b'));
            for (let i = 0; i < 12; i++) {
                press('ArrowRight', { shiftKey: true });
            }
            expect(width('a')).toBe(100);
            expect(width('c')).toBe(100);
            press('Escape');
            expect(widths()).toEqual(before);
            expect(announced.slice(-2)).toEqual([
                "Can't be resized further that way.",
                'Resize cancelled.',
            ]);
        });

        describe('is one layout change, once it ends', () => {
            const grid = () => {
                three();
                return 'b';
            };
            const edge = () => {
                setup();
                add('a');
                api.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
                add('e', { position: { referenceGroup: 'edge' } });
                dockview.layout(1000, 600, true);
                return 'e';
            };

            test.each([
                ['the grid', grid],
                ['an edge group', edge],
            ])('%s', async (_, build) => {
                const id = build();
                content(id).focus();
                await tick();
                const saved = saves();
                const before = dockview.toJSON();

                start(content(id));
                press('ArrowRight');
                await tick();
                press('ArrowRight');
                await tick();
                expect(saved).toEqual([]);
                press('Escape');
                await tick();
                expect(saved).toEqual([before]);

                start(content(id));
                press('ArrowRight');
                press('Enter');
                await tick();
                expect(saved.slice(1)).toEqual([dockview.toJSON()]);
                expect(saved[1]).not.toEqual(before);
            });
        });

        test('height, in a nested column', () => {
            setup();
            add('a');
            add('b', { position: { direction: 'right' } });
            add('c', { position: { referencePanel: 'b', direction: 'below' } });
            const before = ['a', 'b', 'c'].map((id) => [
                width(id),
                group(id).api.height,
            ]);
            start(content('c'));
            press('ArrowDown');
            press('ArrowRight');
            expect(group('c').api.height).toBe(before[2][1] + 10);
            expect(width('b')).toBe(before[1][0] + 10);
            press('Escape');
            expect(
                ['a', 'b', 'c'].map((id) => [width(id), group(id).api.height])
            ).toEqual(before);
        });

        test('a size it could not have is not kept for later', () => {
            three();
            start(content('b'));
            for (let i = 0; i < 20; i++) {
                press('ArrowRight', { shiftKey: true });
            }
            press('Enter');
            expect(widths()).toEqual([100, 800, 100]);
            group('c').api.setConstraints({ minimumWidth: 0 });
            group('a').api.setConstraints({ minimumWidth: 0 });
            dockview.layout(1000, 600, true);
            expect(widths()).toEqual([100, 800, 100]);
        });

        test('the only group has nothing to take room from', () => {
            setup();
            add('a');
            start(content('a'));
            press('ArrowRight');
            press('ArrowDown');
            expect(width('a')).toBe(1000);
            expect(announced.slice(-1)).toEqual([
                "Can't be resized further that way.",
            ]);
        });

        test('from the content of an `always` panel', () => {
            three();
            const { api: panel, view } = api.getPanel('b')!;
            panel.setRenderer('always');
            const before = width('b');
            start(view.content.element.closest('.dv-render-overlay')!);
            press('ArrowRight');
            expect(width('b')).toBe(before + 10);
            press('Escape');
            expect(width('b')).toBe(before);
        });

        test('the start key does nothing while resizing', () => {
            three();
            const before = width('b');
            start(content('b'));
            press('ArrowRight');
            announced.length = 0;
            start(content('b'));
            expect(announced).toEqual([]);
            press('Escape');
            expect(width('b')).toBe(before);
        });

        test('losing focus cancels', () => {
            three();
            const before = widths();
            start(content('b'));
            press('ArrowRight');
            outside.focus();
            expect(isResizing()).toBe(false);
            expect(widths()).toEqual(before);
        });

        test('any other key cancels, and still does what it does', () => {
            three();
            const before = widths();
            start(tab('b'));
            press('ArrowRight');
            press('Shift');
            expect(isResizing()).toBe(true);
            expect(press('k', { ctrlKey: true })).toBe(true);
            expect(isResizing()).toBe(false);
            expect(widths()).toEqual(before);
        });

        test('a layout change ends it and keeps the sizes', () => {
            three();
            const before = width('b');
            start(content('b'));
            press('ArrowRight');
            add('d');
            expect(isResizing()).toBe(false);
            expect(width('b')).toBe(before + 10);
            expect(
                announced.filter((text) => text.startsWith('Resized to'))
            ).toHaveLength(1);
        });

        test('the group closing or the dock going away ends it', () => {
            three();
            start(content('b'));
            api.getPanel('b')!.api.close();
            expect(isResizing()).toBe(false);
            start(content('c'));
            dockview.dispose();
            expect(press('ArrowRight')).toBe(true);
        });

        test('not in a locked layout, behind or in a maximized group, or collapsed', () => {
            three({ locked: true });
            expect(start(content('b'))).toBe(true);
            expect(isResizing()).toBe(false);
            dockview.updateOptions({ locked: false });

            group('b').api.maximize();
            start(content('b'));
            expect(isResizing()).toBe(false);
            group('b').api.exitMaximized();

            api.addEdgeGroup('left', { id: 'edge' });
            add('e', { position: { referenceGroup: 'edge' } });
            group('e').api.collapse();
            start(tab('e'));
            expect(isResizing()).toBe(false);
        });

        test('only from the tab or content area itself', () => {
            three();
            const input = document.createElement('input');
            content('b').appendChild(input);
            start(input);
            expect(isResizing()).toBe(false);
        });

        test('Option+Shift+R on a Mac, which types a symbol', () => {
            three();
            content('b').focus();
            press('‰', { code: 'KeyR', altKey: true, shiftKey: true });
            expect(isResizing()).toBe(true);
            press('Escape');
            // another letter on that key in another keyboard layout
            press('P', { code: 'KeyR', altKey: true, shiftKey: true });
            expect(isResizing()).toBe(false);
        });

        test('an edge group', () => {
            setup();
            add('a');
            add('b', { position: { direction: 'right' } });
            api.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
            add('e', { position: { referenceGroup: 'edge' } });
            dockview.layout(1000, 600, true);
            const before = ['a', 'b', 'e'].map(width);
            start(content('e'));
            press('ArrowRight');
            expect(width('e')).toBe(before[2] + 10);
            press('ArrowDown');
            expect(announced.slice(-1)).toEqual([
                "Can't be resized further that way.",
            ]);
            press('Escape');
            expect(['a', 'b', 'e'].map(width)).toEqual(before);
            group('e').api.collapse();
            group('e').api.expand();
            expect(width('e')).toBe(before[2]);
        });
    });

    describe('reordering tabs', () => {
        const order = (id: string) => group(id).panels.map((p) => p.id);
        const move = (id: string, key: string) => {
            tab(id).focus();
            return press(key, { altKey: true, shiftKey: true });
        };
        const four = (options?: Partial<DockviewComponentOptions>) => {
            setup(options);
            ['a', 'b', 'c', 'd'].forEach((id) => add(id));
        };

        test('one place at a time, keeping focus and the active tab', () => {
            four();
            const moved = jest.fn();
            const origins: string[] = [];
            api.onDidMovePanel(moved);
            api.onDidMutateLayout((e) => origins.push(e.origin));
            expect(move('a', 'ArrowRight')).toBe(false);
            expect(order('a')).toEqual(['b', 'a', 'c', 'd']);
            expect(document.activeElement).toBe(tab('a'));
            expect(tab('a').tabIndex).toBe(0);
            expect(group('a').activePanel!.id).toBe('d');
            expect(moved).toHaveBeenCalledTimes(1);
            expect(origins).toEqual(['user']);
            expect(announced.slice(-1)).toEqual([
                'T-a moved to position 2 of 4.',
            ]);

            press('ArrowRight', { altKey: true, shiftKey: true });
            expect(order('a')).toEqual(['b', 'c', 'a', 'd']);
            move('a', 'ArrowLeft');
            expect(order('a')).toEqual(['b', 'a', 'c', 'd']);
        });

        test('stops at the ends', () => {
            four();
            move('a', 'ArrowLeft');
            move('d', 'ArrowRight');
            expect(order('a')).toEqual(['a', 'b', 'c', 'd']);
        });

        test('up and down in a vertical strip', () => {
            four();
            group('a').api.setHeaderPosition('left');
            move('a', 'ArrowRight');
            expect(order('a')).toEqual(['a', 'b', 'c', 'd']);
            move('a', 'ArrowDown');
            expect(order('a')).toEqual(['b', 'a', 'c', 'd']);
        });

        test('past a tab group, and within one but not out of it', () => {
            four();
            const groupId = group('a').id;
            const { id } = api.createTabGroup({ groupId })!;
            for (const panelId of ['b', 'c']) {
                api.addPanelToTabGroup({ groupId, tabGroupId: id, panelId });
            }
            move('a', 'ArrowRight');
            expect(order('a')).toEqual(['b', 'c', 'a', 'd']);
            move('a', 'ArrowLeft');
            expect(order('a')).toEqual(['a', 'b', 'c', 'd']);

            move('b', 'ArrowRight');
            expect(order('a')).toEqual(['a', 'c', 'b', 'd']);
            move('b', 'ArrowRight');
            move('c', 'ArrowLeft');
            expect(order('a')).toEqual(['a', 'c', 'b', 'd']);
            expect(group('a').model.getTabGroupForPanel('b')!.panelIds).toEqual(
                ['c', 'b']
            );
        });

        test.each([
            ['disableDnd', { disableDnd: true }, false],
            ['a locked group', {}, true],
        ])('not with %s', (_, options, locked) => {
            four(options);
            group('a').locked = locked;
            move('a', 'ArrowRight');
            expect(order('a')).toEqual(['a', 'b', 'c', 'd']);
        });
    });

    describe('a floating window', () => {
        // a 1000x600 dock at the page's top left
        const float = (options: Partial<DockviewComponentOptions> = {}) => {
            setup(options);
            add('main');
            add('f', {
                floating: { width: 300, height: 200, x: 100, y: 100 },
            });
            const frame = document.querySelector<HTMLElement>(
                '.dv-resize-container'
            )!;
            const px = (value: string) => Number.parseFloat(value);
            const rect = (l: number, t: number, w: number, h: number) =>
                DOMRect.fromRect
                    ? DOMRect.fromRect({ x: l, y: t, width: w, height: h })
                    : ({
                          left: l,
                          top: t,
                          width: w,
                          height: h,
                          right: l + w,
                          bottom: t + h,
                      } as DOMRect);
            jest.spyOn(
                frame.parentElement!,
                'getBoundingClientRect'
            ).mockImplementation(() => rect(0, 0, 1000, 600));
            jest.spyOn(frame, 'getBoundingClientRect').mockImplementation(
                () => {
                    const { style } = frame;
                    const w = px(style.width);
                    const h = px(style.height);
                    const l = Number.isNaN(px(style.left))
                        ? 1000 - px(style.right) - w
                        : px(style.left);
                    const t = Number.isNaN(px(style.top))
                        ? 600 - px(style.bottom) - h
                        : px(style.top);
                    return rect(l, t, w, h);
                }
            );
            const box = () => {
                const { left, top, width, height } =
                    frame.getBoundingClientRect();
                return [left, top, width, height];
            };
            // jsdom reports no element sizes to lay it out from
            dockview.floatingGroups[0].gridview.layout(300, 200);
            frame.focus();
            return { frame, box };
        };

        test('the frame is a tab stop; arrows move it', () => {
            const { frame, box } = float();
            expect(document.activeElement).toBe(frame);
            expect(press('ArrowRight')).toBe(false);
            press('ArrowDown');
            press('ArrowDown');
            expect(box()).toEqual([110, 120, 300, 200]);
            press('ArrowLeft');
            press('ArrowUp');
            expect(box()).toEqual([100, 110, 300, 200]);
            expect(announced.slice(-1)).toEqual([
                '100 pixels from the left, 110 from the top.',
            ]);
        });

        test('Shift and the arrows resize it from the top left', () => {
            const { frame, box } = float();
            press('ArrowRight', { shiftKey: true });
            press('ArrowUp', { shiftKey: true });
            expect(box()).toEqual([100, 100, 310, 190]);
            expect(announced.slice(-1)).toEqual(['310 by 190 pixels.']);

            // positioned by its bottom right corner
            for (let i = 0; i < 50; i++) {
                press('ArrowRight');
                press('ArrowDown');
            }
            expect(frame.style.left).toBe('auto');
            const [left, top] = box();
            press('ArrowLeft', { shiftKey: true });
            expect(box()).toEqual([left, top, 300, 190]);
        });

        test('stays inside the dock', () => {
            const { box } = float({
                floatingGroupBounds: 'boundedWithinViewport',
            });
            for (let i = 0; i < 30; i++) {
                press('ArrowLeft');
                press('ArrowUp');
            }
            expect(box().slice(0, 2)).toEqual([0, 0]);
            for (let i = 0; i < 100; i++) {
                press('ArrowRight', { shiftKey: true });
                press('ArrowDown', { shiftKey: true });
            }
            expect(box()).toEqual([0, 0, 1000, 600]);
        });

        test('a step is exact: transformFloatingGroupDrag does not run', () => {
            const transform = jest.fn(() => ({ left: 0, top: 0 }));
            const { box } = float({ transformFloatingGroupDrag: transform });
            press('ArrowLeft');
            expect(box().slice(0, 2)).toEqual([90, 100]);
            expect(transform).not.toHaveBeenCalled();
        });

        test('moves and resizes are layout changes', async () => {
            float();
            await tick();
            const saved = saves();
            press('ArrowRight');
            await tick();
            expect(saved).toEqual([dockview.toJSON()]);
            press('ArrowRight', { shiftKey: true });
            await tick();
            expect(saved.slice(1)).toEqual([dockview.toJSON()]);
        });

        test('Escape goes to the panel; keys inside do not move it', () => {
            const { box } = float();
            press('Escape');
            expect(document.activeElement).toBe(content('f'));
            press('ArrowRight');
            expect(box()).toEqual([100, 100, 300, 200]);
        });

        test('resize mode resizes the window, no larger than the dock', () => {
            const { box } = float();
            const before = width('f');
            start(content('f'));
            press('ArrowRight');
            press('ArrowDown');
            expect(box()).toEqual([100, 100, 310, 210]);
            expect(width('f')).toBe(before + 10);
            press('ArrowRight');
            press('Escape');
            expect(box()).toEqual([100, 100, 300, 200]);
            expect(width('f')).toBe(before);

            start(content('f'));
            for (let i = 0; i < 20; i++) {
                press('ArrowRight', { shiftKey: true });
            }
            expect(box()).toEqual([100, 100, 900, 200]);
            press('Enter');
        });

        test('resize mode in a window of two groups', () => {
            const { box } = float();
            add('g', {
                position: { referencePanel: 'f', direction: 'right' },
            });
            dockview.floatingGroups[0].gridview.layout(300, 200);
            const before = ['f', 'g'].map(width);
            start(content('f'));
            press('ArrowRight');
            expect(['f', 'g'].map(width)).toEqual([
                before[0] + 10,
                before[1] - 10,
            ]);
            expect(box()).toEqual([100, 100, 300, 200]);
            press('Escape');
            expect(['f', 'g'].map(width)).toEqual(before);
        });
    });
});
