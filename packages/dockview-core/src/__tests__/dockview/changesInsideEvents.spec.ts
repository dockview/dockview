import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IDockviewPanel } from '../../dockview/dockviewPanel';
import {
    setupDeferredMockWindow,
    setupMockWindow,
} from '../__mocks__/mockWindow';

/** Apps change the layout from inside the events that report a change. */
describe('changing the layout inside an event', () => {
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
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });

    /** The panels of each group, the one it shows marked with a star. */
    const groups = () =>
        dockview.groups.map((group) =>
            group.panels
                .map((panel) =>
                    group.activePanel === panel ? `${panel.id}*` : panel.id
                )
                .join(' ')
        );

    describe('closing a linked panel as one is removed', () => {
        const removed: string[] = [];

        beforeEach(() => {
            removed.length = 0;
            add('a');
            add('linked');
            dockview.api.onDidRemovePanel(({ id }) => {
                removed.push(id);
                if (id === 'a') {
                    dockview.api.getPanel('linked')?.api.close();
                }
            });
        });

        test.each([
            ['clear', () => dockview.api.clear()],
            ['closeAllGroups', () => dockview.api.closeAllGroups()],
            ['group.api.close', () => dockview.groups[0].api.close()],
            ['panel.api.close', () => dockview.api.getPanel('a')!.api.close()],
        ])('%s removes each panel and group once', (_, close) => {
            const removedGroups = jest.fn();
            dockview.api.onDidRemoveGroup(removedGroups);

            close();

            expect(removed).toEqual(['a', 'linked']);
            expect(removedGroups).toHaveBeenCalledTimes(1);
            expect(groups()).toEqual([]);
        });

        test('the removed group leaves no watermark behind', () => {
            const made: { dispose: jest.Mock }[] = [];
            dockview.updateOptions({
                createWatermarkComponent: () => {
                    const watermark = {
                        element: document.createElement('div'),
                        init: () => {},
                        dispose: jest.fn(),
                    };
                    made.push(watermark);
                    return watermark;
                },
            });

            dockview.api.getPanel('a')!.api.close();
            dockview.dispose();

            for (const { dispose } of made) {
                expect(dispose).toHaveBeenCalled();
            }
        });

        test('fromJSON loads the new layout', () => {
            const layout = JSON.parse(
                JSON.stringify(dockview.toJSON()).replaceAll('linked', 'new')
            );

            dockview.api.fromJSON(layout);

            expect(groups()).toEqual(['a new*']);
        });
    });

    describe('a panel being added', () => {
        const shown = () =>
            [
                ...container.querySelectorAll(
                    '.dv-content-container > .content'
                ),
            ].map(({ id }) => id);

        beforeEach(() => {
            dockview.updateOptions({
                createComponent: ({ id }) => {
                    const element = document.createElement('div');
                    element.className = 'content';
                    element.id = id;
                    return { element, init: () => {} };
                },
            });
            add('a');
            add('b');
        });

        test.each([
            ['its group', {}],
            ['a new group', { position: { direction: 'right' } }],
            ['a floating window', { floating: true }],
            ['a tab of its group', { inactive: true }],
        ])('closing it in %s shows what was there before', (_, options) => {
            dockview.api.onDidAddPanel((panel) => panel.api.close());

            add('new', options);

            expect(groups()).toEqual(['a b*']);
            expect(shown()).toEqual(['b']);
            expect(dockview.activePanel?.id).toBe('b');
        });

        test('closing it in an empty group leaves the group empty', () => {
            const group = dockview.api.addGroup();
            dockview.updateOptions({ closeEmptyGroups: false });
            dockview.api.onDidAddPanel((panel) => panel.api.close());

            add('new', { position: { referenceGroup: group } });

            expect(groups()).toEqual(['a b*', '']);
            expect(shown()).toEqual(['b']);
        });

        test('moving it shows and activates it only where it went', () => {
            add('z', { position: { direction: 'right' } });
            dockview.api.onDidAddPanel((panel) =>
                panel.api.moveTo({ group: dockview.api.getPanel('a')!.group })
            );

            add('new');

            expect(groups()).toEqual(['a b new*', 'z*']);
            expect(shown()).toEqual(['new', 'z']);
            expect(dockview.activePanel?.id).toBe('new');
        });
    });

    describe('closing panels as they are restored', () => {
        const restore = {
            fromJSON: () => {
                const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
                dockview.api.clear();
                return () => dockview.api.fromJSON(layout);
            },
            addGroupFromJSON: () => {
                const group = dockview.serializeGroup(dockview.groups[0]);
                dockview.groups[0].api.close();
                return () =>
                    dockview.addGroupFromJSON(group, { direction: 'left' });
            },
        };
        const routes = Object.entries(restore);

        beforeEach(() => {
            add('a');
            add('b');
            add('other', { position: { direction: 'right' } });
        });

        test.each(routes)('%s keeps the rest of the group', (_, prepare) => {
            const load = prepare();
            dockview.api.onDidAddPanel((panel) => {
                if (panel.id === 'a') {
                    panel.api.close();
                }
            });

            load();

            expect(groups().sort()).toEqual(['b*', 'other*']);
        });

        test.each(routes)('%s leaves no emptied group', (_, prepare) => {
            const load = prepare();
            dockview.api.onDidAddPanel((panel) => {
                if (panel.id !== 'other') {
                    panel.api.close();
                }
            });

            load();

            expect(groups()).toEqual(['other*']);
            expect(container.querySelectorAll('.dv-groupview')).toHaveLength(1);
            expect(dockview.groups).toContain(dockview.activeGroup);
        });
    });

    describe('adding a panel as others are removed', () => {
        const addWelcomeOnce = (options: object, id = 'welcome') => {
            const listener = dockview.api.onDidRemovePanel(() => {
                listener.dispose();
                add(id, options);
            });
        };
        /** Every panel listed is in a group on screen and in the saved layout. */
        const expectNoneLost = () => {
            const ids = dockview.panels.map(({ id }) => id);
            expect(Object.keys(dockview.toJSON().panels)).toEqual(ids);
            for (const group of dockview.groups) {
                expect(container.contains(group.element)).toBe(true);
            }
        };
        const PLACES: [string, object][] = [
            ['beside the rest', { position: { direction: 'right' } }],
            ['in a floating window', { floating: true }],
        ];

        beforeEach(() => {
            add('a');
            add('b', { position: { direction: 'right' } });
        });

        test.each(PLACES)('clear keeps one added %s', (_, options) => {
            addWelcomeOnce(options);

            dockview.api.clear();

            expect(groups()).toEqual(['welcome*']);
            expect(dockview.activePanel?.id).toBe('welcome');
            expectNoneLost();
        });

        test('clear ends when the app always adds one back', () => {
            dockview.api.onDidRemoveGroup(() => {
                if (!dockview.api.getPanel('welcome')) {
                    add('welcome', { position: { direction: 'right' } });
                }
            });

            dockview.api.clear();

            expect(groups()).toEqual(['welcome*']);
            expectNoneLost();
        });

        test.each([
            ['another panel', 'welcome'],
            ['a panel of the layout', 'a'],
        ])('fromJSON shows the layout it is given, after %s', (_, id) => {
            const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
            dockview.api.clear();
            add('old');
            addWelcomeOnce({ position: { direction: 'right' } }, id);

            dockview.api.fromJSON(layout);

            expect(groups()).toEqual(['a*', 'b*']);
            expectNoneLost();
        });
    });

    test('reusing panels in fromJSON reports where each one ended up', () => {
        add('a');
        add('b', { position: { direction: 'right' } });
        const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
        const [first, second] = dockview.groups;
        dockview.api.getPanel('b')!.api.moveTo({ group: first });
        const moved: object[] = [];
        dockview.api.onDidMovePanel(({ panel, from, to }) => {
            expect(dockview.groups).toContain(to);
            expect(to.panels).toContain(panel);
            moved.push({ id: panel.id, from: from.id, to: to.id });
        });

        dockview.api.fromJSON(layout, { reuseExistingPanels: true });

        expect(moved).toEqual([
            { id: 'a', from: first.id, to: first.id },
            { id: 'b', from: first.id, to: second.id },
        ]);
    });

    describe('a panel taken out of a group being restored', () => {
        /** [a b] [other], loaded with `act` run once `a` is added. */
        const load = (act: (a: IDockviewPanel) => void) => {
            add('a');
            add('b');
            add('other', { position: { direction: 'right' } });
            const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
            dockview.api.clear();
            const subscription = dockview.api.onDidAddPanel((panel) => {
                if (panel.id === 'a') {
                    subscription.dispose();
                    act(panel);
                }
            });
            dockview.api.fromJSON(layout);
        };
        const nested = () =>
            dockview.api.addGroupFromJSON({
                group: { id: 'nested', views: ['new'], activeView: 'new' },
                panels: { new: { id: 'new', contentComponent: 'default' } },
            });

        test.each<[string, (a: IDockviewPanel) => void]>([
            ['closing it', (a) => a.api.close()],
            ['floating it', (a) => dockview.api.addFloatingGroup(a)],
            [
                'moving it',
                (a) => {
                    const target = dockview.api.addGroup();
                    dockview.moveGroupOrPanel({
                        from: { groupId: a.group.id, panelId: 'a' },
                        to: { group: target as any, position: 'center' },
                    });
                },
            ],
            [
                'restoring another group, then closing it',
                (a) => {
                    nested();
                    a.api.close();
                },
            ],
            [
                'closing it, then restoring another group',
                (a) => {
                    a.api.close();
                    nested();
                },
            ],
        ])('%s leaves the rest', (_, act) => {
            load(act);

            const b = dockview.api.getPanel('b');
            expect(b?.group.panels.map(({ id }) => id)).toEqual(['b']);
            expect(dockview.groups).toContain(b!.group);
            expect(container.contains(b!.group.element)).toBe(true);
            expect(dockview.api.getPanel('other')).toBeDefined();
        });
    });

    describe('as a popout window goes away', () => {
        const popped = () => dockview.api.getPanel('popped')!;

        const ORIGINS: Record<string, () => Promise<unknown>> = {
            'a grid group': () => {
                add('popped', { position: { direction: 'right' } });
                return dockview.api.addPopoutGroup(popped().group);
            },
            'a grid group that has since closed': async () => {
                add('popped', { position: { direction: 'right' } });
                await dockview.api.addPopoutGroup(popped().group);
                dockview.api.removeGroup(
                    dockview.api.groups.find((group) => group.size === 0)!
                );
            },
            'a floating group': () => {
                add('popped', { floating: { width: 300, height: 200 } });
                return dockview.api.addPopoutGroup(popped().group);
            },
            'a floating panel, beside another': () => {
                add('sibling', { floating: { width: 300, height: 200 } });
                add('popped', { position: { referencePanel: 'sibling' } });
                return dockview.api.addPopoutGroup(popped());
            },
        };

        const WAYS: Record<string, () => void> = {
            'its window closes': () =>
                dockview.api.getPopouts()[0].window.close(),
            'it is docked': () =>
                popped().group.api.moveTo({ position: 'left' }),
            'it is floated': () =>
                dockview.api.addFloatingGroup(popped().group),
            'its panel is moved out': () =>
                popped().api.moveTo({
                    group: dockview.api.getPanel('main')!.group,
                    position: 'bottom',
                }),
        };

        const CHANGES: Record<string, () => void> = {
            'closing its panel': () => popped().api.close(),
            'closing its group': () => popped().group.api.close(),
            'moving its panel': () =>
                popped().api.moveTo({
                    group: dockview.api.getPanel('main')!.group,
                }),
            'moving its group': () =>
                popped().group.api.moveTo({
                    group: dockview.api.getPanel('main')!.group,
                    position: 'right',
                }),
            'floating its panel': () => dockview.api.addFloatingGroup(popped()),
            'clearing the layout': () => dockview.api.clear(),
        };

        const CASES = Object.keys(ORIGINS).flatMap((origin) =>
            Object.keys(WAYS).flatMap((way) =>
                ['alone', 'with another group'].map(
                    (content) => [origin, content, way] as const
                )
            )
        );

        describe.each(CASES)('from %s, %s, when %s', (origin, content, way) => {
            beforeEach(async () => {
                window.open = () =>
                    fromPartial<Window>({
                        ...setupMockWindow(),
                        focus: () => {},
                    });
                add('main');
                await ORIGINS[origin]();
                if (content !== 'alone') {
                    add('member', {
                        position: {
                            referencePanel: 'popped',
                            direction: 'right',
                        },
                    });
                }
            });

            const leave = () => {
                WAYS[way]();
                // the rest of the window's groups
                dockview.api.getPopouts()[0]?.window.close();
            };

            test('the layout is settled, and reported once', () => {
                const seen: unknown[] = [];
                dockview.api.onDidRemovePopoutGroup(() => {
                    expect(dockview.api.getPopouts()).toHaveLength(0);
                    seen.push(JSON.stringify(dockview.api.toJSON()));
                });

                leave();

                expect(seen).toEqual([JSON.stringify(dockview.api.toJSON())]);
            });

            test.each(Object.keys(CHANGES))('%s', (change) => {
                dockview.api.onDidRemovePopoutGroup(() => CHANGES[change]());

                leave();

                // a group that left a window others stay in leaves its hidden
                // placeholder behind
                const shown = dockview.groups.filter((g) => g.api.isVisible);
                expect(shown.map((group) => group.size)).not.toContain(0);
                for (const group of dockview.groups) {
                    expect(group.api.location.type).not.toBe('popout');
                    expect(container.contains(group.element)).toBe(true);
                }
                if (change.startsWith('closing')) {
                    expect(popped()).toBeUndefined();
                }
            });
        });

        describe('while something else goes on', () => {
            const open = () =>
                fromPartial<Window>({ ...setupMockWindow(), focus: () => {} });
            const events: string[] = [];

            beforeEach(async () => {
                events.length = 0;
                window.open = open;
                add('main');
                await ORIGINS['a grid group']();
                dockview.api.onDidAddPopoutGroup((e) =>
                    events.push(`add ${e.id}`)
                );
                dockview.api.onDidRemovePopoutGroup((e) =>
                    events.push(`remove ${e.id}`)
                );
            });

            test.each(
                Object.keys(WAYS)
            )('when %s, it is reported though another window is still opening', (way) => {
                const { id } = popped().group;
                add('other', { position: { direction: 'below' } });
                window.open = () => setupDeferredMockWindow().window;
                void dockview.api.addPopoutGroup(
                    dockview.api.getPanel('other')!
                );

                WAYS[way]();

                expect(events).toEqual([`remove ${id}`]);
            });

            test('a restored layout reports the old window before the new one', async () => {
                const { id } = popped().group;

                dockview.api.fromJSON(dockview.api.toJSON());
                await dockview.popoutRestorationPromise;

                expect(events).toEqual([`remove ${id}`, `add ${id}`]);
            });

            test.each([
                { reuseExistingPanels: false, saved: 'docked' },
                { reuseExistingPanels: false, saved: 'popped out' },
                { reuseExistingPanels: true, saved: 'docked' },
                { reuseExistingPanels: true, saved: 'popped out' },
            ])('a listener that closes the old panels leaves a restored layout alone, %j', async ({
                reuseExistingPanels,
                saved,
            }) => {
                const poppedOut = dockview.api.toJSON();
                popped().group.api.moveTo({ position: 'right' });
                const docked = dockview.api.toJSON();
                await dockview.api.addPopoutGroup(popped().group);
                dockview.api.onDidRemovePopoutGroup(() =>
                    popped()?.api.close()
                );

                dockview.api.fromJSON(saved === 'docked' ? docked : poppedOut, {
                    reuseExistingPanels,
                });
                await dockview.popoutRestorationPromise;

                expect(popped()).toBeDefined();
            });

            test.each([
                'onDidAddPopoutGroup',
                'onDidRemovePopoutGroup',
                'onDidActivePanelChange',
                'onDidActiveGroupChange',
            ] as const)('a layout loaded inside %s, while popped out again, is left alone too', async (event) => {
                const saved = JSON.parse(JSON.stringify(dockview.toJSON()));
                dockview.api.getPanel('main')!.api.setActive();
                const { group } = popped();
                const seen: string[] = [];
                dockview.api.onDidAddPopoutGroup(() => seen.push('add'));
                dockview.api.onDidRemovePopoutGroup((removed) => {
                    seen.push(
                        removed.group === group ? 'remove old' : 'remove'
                    );
                    popped()?.api.close();
                });
                let isDone = false;
                const load = () => {
                    if (!isDone && !dockview.groups.includes(group)) {
                        isDone = true;
                        dockview.api.fromJSON(saved);
                        seen.push('loaded');
                    }
                };
                (dockview.api[event] as (listener: () => void) => void)(load);

                await dockview.api.addPopoutGroup(group);
                await dockview.popoutRestorationPromise;

                expect(seen.slice(0, 4)).toEqual([
                    'remove old',
                    'add',
                    'remove',
                    'loaded',
                ]);
                expect(popped()).toBeDefined();
            });

            test('a layout loaded as the group popped out again gives way to another is left alone too', async () => {
                const saved = JSON.parse(JSON.stringify(dockview.toJSON()));
                popped().api.setActive();
                const seen: string[] = [];
                dockview.api.onDidRemovePopoutGroup(() => {
                    seen.push('remove');
                    popped()?.api.close();
                });
                let isDone = false;
                dockview.api.onDidActivePanelChange(({ panel }) => {
                    if (!isDone && panel?.id === 'main') {
                        isDone = true;
                        dockview.api.fromJSON(saved);
                        seen.push('loaded');
                    }
                });

                await dockview.api.addPopoutGroup(popped().group);
                await dockview.popoutRestorationPromise;

                expect(seen).toEqual(['remove', 'loaded']);
                expect(popped()).toBeDefined();
            });

            test.each([
                'it is docked',
                'it is floated',
                'its panel is moved out',
            ])('when %s and that closes another window, both are settled', async (way) => {
                add('other', { floating: { width: 300, height: 200 } });
                await dockview.api.addPopoutGroup(
                    dockview.api.getPanel('other')!.group
                );
                const other = dockview.api.getPanel('other')!.group;
                const { window: otherWindow } = dockview.api
                    .getPopouts()
                    .find(({ group }) => group === other)!;
                const listener = dockview.api.onWillClosePopoutWindow(() => {
                    listener.dispose();
                    otherWindow.close();
                });
                const seen: unknown[] = [];
                dockview.api.onDidRemovePopoutGroup(({ group }) => {
                    const id = group === other ? 'other' : 'popped';
                    seen.push([
                        id,
                        dockview.api.getPanel(id)?.api.location.type,
                    ]);
                });

                WAYS[way]();

                expect(seen).toEqual([
                    ['other', 'floating'],
                    ['popped', way === 'it is floated' ? 'floating' : 'grid'],
                ]);
            });

            test('popped out again, its panel is in the new window', async () => {
                const { group } = popped();
                const seen: unknown[] = [];
                dockview.api.onDidRemovePopoutGroup((event) =>
                    seen.push([
                        event.id,
                        popped().group.id,
                        popped().api.location.type,
                    ])
                );

                await dockview.api.addPopoutGroup(group);

                expect(popped().group.id).not.toBe(group.id);
                expect(seen).toEqual([[group.id, popped().group.id, 'popout']]);
                expect(events).toEqual([
                    `remove ${group.id}`,
                    `add ${popped().group.id}`,
                ]);
            });

            test('popped out again and closed by a listener, the new window is added, then removed', async () => {
                const { group } = popped();
                const listener = dockview.api.onDidRemovePopoutGroup(() => {
                    listener.dispose();
                    popped().api.close();
                });

                await dockview.api.addPopoutGroup(group);

                expect(popped()).toBeUndefined();
                expect(dockview.api.getPopouts()).toHaveLength(0);
                expect(events.map((event) => event.split(' ')[0])).toEqual([
                    'remove',
                    'add',
                    'remove',
                ]);
            });

            describe.each([
                ['active', 'popped'],
                ['not active', 'main'],
            ])('popped out again while %s, and an active panel listener', (_, active) => {
                const again = async (act: () => void) => {
                    jest.spyOn(console, 'error').mockImplementation(() => {});
                    add('other', { floating: { width: 300, height: 200 } });
                    await dockview.api.addPopoutGroup(
                        dockview.api.getPanel('other')!.group
                    );
                    dockview.api.getPanel(active)!.api.setActive();
                    const { group } = popped();
                    const seen: unknown[] = [];
                    dockview.api.onDidRemovePopoutGroup((event) => {
                        if (event.group === group) {
                            seen.push(
                                dockview.api
                                    .getPopouts()
                                    .some((e) => e.group === popped().group)
                            );
                        }
                    });
                    let isDone = false;
                    dockview.api.onDidActivePanelChange(() => {
                        if (!isDone && !dockview.groups.includes(group)) {
                            isDone = true;
                            act();
                        }
                    });
                    const isOpen = await dockview.api.addPopoutGroup(group);
                    return { isOpen, isDone, seen };
                };

                afterEach(() => jest.restoreAllMocks());

                test('changes the layout', async () => {
                    expect(
                        await again(() => add('extra', { inactive: true }))
                    ).toEqual({ isOpen: true, isDone: true, seen: [true] });
                });

                test('closes another window', async () => {
                    const { isOpen, isDone, seen } = await again(() => {
                        const other = dockview.api.getPanel('other')!.group;
                        dockview.api
                            .getPopouts()
                            .find(({ group }) => group === other)!
                            .window.close();
                    });
                    expect([isOpen, isDone, seen]).toEqual([
                        true,
                        true,
                        [true],
                    ]);
                    expect(
                        dockview.api.getPanel('other')!.api.location.type
                    ).toBe('floating');
                });

                test('throws', async () => {
                    const { isDone, seen } = await again(() => {
                        throw new Error('boom');
                    });
                    expect(isDone).toBe(true);
                    expect(seen).toHaveLength(1);
                });
            });

            describe('popped out again, a remove listener', () => {
                const again = async (act: () => void) => {
                    jest.spyOn(console, 'error').mockImplementation(() => {});
                    const { group } = popped();
                    const active: unknown[] = [];
                    dockview.api.onDidRemovePopoutGroup(() => {
                        active.push(dockview.api.activePanel?.id);
                        act();
                    });
                    await dockview.api.addPopoutGroup(group);
                    return [...active, dockview.api.activePanel?.id];
                };

                afterEach(() => jest.restoreAllMocks());

                test.each([
                    ['does nothing', 'popped', () => {}],
                    [
                        'activates another panel',
                        'main',
                        () => dockview.api.getPanel('main')!.api.setActive(),
                    ],
                    ['adds a panel', 'extra', () => add('extra')],
                    [
                        'throws',
                        'popped',
                        () => {
                            throw new Error('boom');
                        },
                    ],
                ])('%s and leaves %s active', async (_, active, act) => {
                    expect(await again(act)).toEqual(['popped', active]);
                });
            });

            test.each([
                'closes it',
                'loads a layout',
            ])('a new window is reported added first when a listener %s', async (act) => {
                const saved = JSON.parse(JSON.stringify(dockview.toJSON()));
                add('float', { floating: { width: 300, height: 200 } });
                dockview.api.getPanel('main')!.api.setActive();
                const seen: string[] = [];
                dockview.api.onDidAddPopoutGroup(({ group }) =>
                    seen.push(`add ${group.id}`)
                );
                dockview.api.onDidRemovePopoutGroup(({ group }) =>
                    seen.push(`remove ${group.id}`)
                );
                let id: string | undefined;
                dockview.api.onDidActiveGroupChange((group) => {
                    if (!id && group?.api.location.type === 'popout') {
                        id = group.id;
                        if (act === 'closes it') {
                            dockview.api.getPopouts().at(-1)!.window.close();
                        } else {
                            dockview.api.fromJSON(saved);
                        }
                    }
                });

                await dockview.api.addPopoutGroup(
                    dockview.api.getPanel('float')!.group
                );

                expect(id).toBeDefined();
                expect(
                    seen.filter((event) => event.endsWith(` ${id}`))
                ).toEqual([`add ${id}`, `remove ${id}`]);
            });

            test('a listener that throws does not stop the next window being reported', async () => {
                add('other', { position: { direction: 'below' } });
                await dockview.api.addPopoutGroup(
                    dockview.api.getPanel('other')!
                );
                events.length = 0;
                const listener = dockview.api.onDidRemovePopoutGroup(() => {
                    listener.dispose();
                    throw new Error('boom');
                });

                expect(() => dockview.api.clear()).toThrow('boom');

                expect(events).toHaveLength(2);
                expect(dockview.panels).toHaveLength(0);
            });
        });
    });

    describe('part way through an operation', () => {
        beforeEach(() => {
            jest.spyOn(window, 'open').mockImplementation(() =>
                setupMockWindow()
            );
        });

        afterEach(() => jest.restoreAllMocks());

        const ids = () => dockview.panels.map(({ id }) => id).sort();
        const watermark = () =>
            dockview.element.querySelector('.dv-watermark-container');

        /** Do this the first time that `event` fires from here on. */
        const once = (
            event: 'onDidAddGroup' | 'onDidRemoveGroup' | 'onDidRemovePanel',
            act: () => void
        ) => {
            let isDone = false;
            (dockview.api[event] as (listener: () => void) => void)(() => {
                if (!isDone) {
                    isDone = true;
                    act();
                }
            });
        };

        test.each([
            'docked',
            'popped out',
        ])('a layout with a %s group loads as saved for an app that always keeps a panel open', async (place) => {
            add('a');
            add('b');
            add('c', { position: { direction: 'right' } });
            if (place === 'popped out') {
                await dockview.api.addPopoutGroup(
                    dockview.api.getPanel('c')!.group
                );
            }
            const saved = JSON.parse(JSON.stringify(dockview.toJSON()));
            addHomeWhenEmpty();

            dockview.api.fromJSON(saved);
            await dockview.popoutRestorationPromise;

            expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual(
                saved
            );
        });

        const addHomeWhenEmpty = () =>
            dockview.api.onDidRemovePanel(() => {
                if (!dockview.panels.length) {
                    add('home');
                }
            });

        test('a layout saved elsewhere loads as saved for such an app too', () => {
            const other = new DockviewComponent(document.createElement('div'), {
                createComponent: () => ({
                    element: document.createElement('div'),
                    init: () => {},
                }),
            });
            other.layout(1000, 600);
            for (const id of ['a', 'b', 'c']) {
                other.api.addPanel({
                    id,
                    component: 'default',
                    position: { direction: 'right' },
                });
            }
            const saved = JSON.parse(JSON.stringify(other.toJSON()));
            other.dispose();
            add('old');
            addHomeWhenEmpty();

            dockview.api.fromJSON(saved);

            expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual(
                saved
            );
        });

        test('a panel added for each one that a load removes is on screen if it stays', () => {
            add('a');
            add('b', { position: { direction: 'right' } });
            const saved = JSON.parse(JSON.stringify(dockview.toJSON()));
            let count = 0;
            dockview.api.onDidRemovePanel(() => {
                if (count < 20) {
                    add(`extra ${count++}`);
                }
            });

            dockview.api.fromJSON(saved);

            expect(ids()).toEqual(expect.arrayContaining(['a', 'b']));
            for (const { element } of dockview.groups) {
                expect(container.contains(element)).toBe(true);
            }
        });

        test('a popped out panel moved back to its place is never reported hidden', async () => {
            add('a');
            add('b', { position: { direction: 'right' } });
            const panel = dockview.api.getPanel('a')!;
            const place = panel.group;
            await dockview.api.addPopoutGroup(place);
            const seen: boolean[] = [];
            panel.api.onDidVisibilityChange(({ isVisible }) =>
                seen.push(isVisible)
            );

            panel.api.moveTo({ group: place });

            expect(panel.group).toBe(place);
            expect(seen).toEqual([]);
        });

        test('a group emptied by a move is gone before its target is active', () => {
            add('a');
            add('b', { position: { direction: 'right' } });
            const seen: string[] = [];
            dockview.api.onDidRemoveGroup(() => seen.push('removed'));
            dockview.api.onDidActiveGroupChange(() => seen.push('active'));

            dockview.api.getPanel('b')!.api.moveTo({
                group: dockview.api.getPanel('a')!.group,
            });

            expect(seen).toEqual(['removed', 'active']);
        });

        test('a layout cleared as a popped out panel is docked stays empty', async () => {
            add('c');
            add('p', { position: { direction: 'right' } });
            const panel = dockview.api.getPanel('p')!;
            await dockview.api.addPopoutGroup(panel);
            once('onDidAddGroup', () => dockview.api.clear());

            panel.api.moveTo({
                group: dockview.api.getPanel('c')!.group,
                position: 'right',
            });

            expect(ids()).toEqual([]);
            expect(dockview.gridview).toHaveLength(0);
        });

        test('a layout cleared as an edge group is docked stays empty', () => {
            add('c');
            dockview.api.addEdgeGroup('left', { id: 'edge' });
            add('e', { position: { referenceGroup: 'edge' } });
            once('onDidAddGroup', () => dockview.api.clear());

            dockview.api.getPanel('e')!.group.api.moveTo({
                group: dockview.api.getPanel('c')!.group,
                position: 'right',
            });

            expect(ids()).toEqual([]);
            expect(dockview.gridview).toHaveLength(0);
        });

        test.each([
            [
                'floated',
                (panel: IDockviewPanel) => dockview.api.addFloatingGroup(panel),
            ],
            [
                'popped out',
                (panel: IDockviewPanel) => dockview.api.addPopoutGroup(panel),
            ],
        ])('the only panel, closed as it is %s, leaves the watermark', async (_, act) => {
            add('a');
            const panel = dockview.api.getPanel('a')!;
            once('onDidAddGroup', () => panel.api.close());

            await act(panel);

            expect(dockview.groups).toEqual([]);
            expect(dockview.api.getPopouts()).toEqual([]);
            expect(watermark()).not.toBeNull();
        });

        test.each([
            [
                'floated',
                (panel: IDockviewPanel) => dockview.api.addFloatingGroup(panel),
            ],
            [
                'popped out',
                (panel: IDockviewPanel) => dockview.api.addPopoutGroup(panel),
            ],
        ])('a panel moved by a listener as it is %s stays where that put it', async (_, act) => {
            add('a');
            add('b');
            add('c', { position: { direction: 'right' } });
            const panel = dockview.api.getPanel('a')!;
            const { group } = dockview.api.getPanel('c')!;
            once('onDidAddGroup', () => panel.api.moveTo({ group }));

            await act(panel);

            expect(panel.group).toBe(group);
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.floatingGroups).toEqual([]);
            expect(dockview.api.getPopouts()).toEqual([]);
        });
    });
});
