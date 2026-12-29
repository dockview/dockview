import {
    DockviewComponent,
    SerializedDockview,
} from '../../dockview/dockviewComponent';
import { AllModules } from '../../dockview/allModules';
import { EdgeGroupModule } from '../../dockview/edgeGroupService';
import {
    GroupPanelPartInitParameters,
    IContentRenderer,
    ITabRenderer,
} from '../../dockview/types';
import { PanelUpdateEvent } from '../../panel/types';
import { Orientation } from '../../splitview/splitview';
import { Gridview, getGridLocation } from '../../gridview/gridview';
import { CompositeDisposable } from '../../lifecycle';
import { Emitter } from '../../events';
import { DockviewPanel, IDockviewPanel } from '../../dockview/dockviewPanel';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { OverlayRenderContainer } from '../../overlay/overlayRenderContainer';
import { fireEvent, queryByTestId } from '@testing-library/dom';
import { getPanelData } from '../../dnd/dataTransfer';
import {
    GroupDragEvent,
    TabDragEvent,
} from '../../dockview/components/titlebar/tabsContainer';
import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewApi } from '../../api/component.api';
import type { DockviewTheme } from '../../dockview/theme';
import {
    DockviewDndOverlayEvent,
    IHeaderActionsRenderer,
    AddPanelOptions,
} from '../../dockview/options';
import { SizeEvent } from '../../api/gridviewPanelApi';
import {
    setupDeferredMockWindow,
    setupMockWindow,
} from '../__mocks__/mockWindow';
import { EdgeGroupOptions } from '../../dockview/dockviewShell';
import {
    exhaustMicrotaskQueue,
    exhaustAnimationFrame,
} from '../__test_utils__/utils';

class PanelContentPartTest implements IContentRenderer {
    element: HTMLElement = document.createElement('div');

    readonly _onDidDispose = new Emitter<void>();
    readonly onDidDispose = this._onDidDispose.event;

    isDisposed: boolean = false;

    constructor(
        public readonly id: string,
        public readonly component: string
    ) {
        this.element.classList.add(`testpanel-${id}`);
    }

    init(parameters: GroupPanelPartInitParameters): void {
        //noop
    }

    layout(width: number, height: number): void {
        //noop
    }

    update(event: PanelUpdateEvent): void {
        //noop
    }

    toJSON(): object {
        return { id: this.component };
    }

    focus(): void {
        //noop
    }

    dispose(): void {
        this.isDisposed = true;
        this._onDidDispose.fire();
        this._onDidDispose.dispose();
    }
}

class PanelTabPartTest implements ITabRenderer {
    element: HTMLElement = document.createElement('div');

    readonly _onDidDispose = new Emitter<void>();
    readonly onDidDispose = this._onDidDispose.event;

    isDisposed: boolean = false;

    constructor(
        public readonly id: string,
        component: string
    ) {
        this.element.className = `panel-tab-part-${id}`;
    }

    init(parameters: GroupPanelPartInitParameters): void {
        //noop
    }

    layout(width: number, height: number): void {
        //noop
    }

    update(event: PanelUpdateEvent): void {
        //noop
    }

    focus(): void {
        //noop
    }

    dispose(): void {
        this.isDisposed = true;
        this._onDidDispose.fire();
        this._onDidDispose.dispose();
    }
}

describe('dockviewComponent', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    beforeEach(() => {
        container = document.createElement('div');

        dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
    });

    test('update className', () => {
        dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            className: 'test-a test-b',
        });
        expect(dockview.element.className).toBe(
            'dv-component-root test-a test-b dv-tab-group-indicator-none'
        );

        dockview.updateOptions({ className: 'test-b test-c' });

        expect(dockview.element.className).toBe(
            'dv-component-root dv-tab-group-indicator-none test-b test-c'
        );
    });

    describe('disableDnd option integration', () => {
        test('that updateOptions with disableDnd updates all tabs and void containers', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                disableDnd: false,
            });

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            const tabElements = Array.from(
                dockview.element.querySelectorAll('.dv-tab')
            ) as HTMLElement[];
            const voidContainers = Array.from(
                dockview.element.querySelectorAll('.dv-void-container')
            ) as HTMLElement[];

            tabElements.forEach((tab) => {
                expect(tab.draggable).toBe(true);
            });
            voidContainers.forEach((container) => {
                expect(container.draggable).toBe(true);
            });

            dockview.updateOptions({ disableDnd: true });

            tabElements.forEach((tab) => {
                expect(tab.draggable).toBe(false);
            });
            voidContainers.forEach((container) => {
                expect(container.draggable).toBe(false);
            });

            dockview.updateOptions({ disableDnd: false });

            tabElements.forEach((tab) => {
                expect(tab.draggable).toBe(true);
            });
            voidContainers.forEach((container) => {
                expect(container.draggable).toBe(true);
            });
        });

        test('dndStrategy switches `draggable` on existing tabs / void containers', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                // Implicit default: dndStrategy = 'auto'
            });

            dockview.addPanel({ id: 'panel1', component: 'default' });
            dockview.addPanel({ id: 'panel2', component: 'default' });

            const tabs = () =>
                Array.from(
                    dockview.element.querySelectorAll('.dv-tab')
                ) as HTMLElement[];
            const voids = () =>
                Array.from(
                    dockview.element.querySelectorAll('.dv-void-container')
                ) as HTMLElement[];

            // auto: HTML5 active → draggable=true everywhere
            tabs().forEach((t) => expect(t.draggable).toBe(true));
            voids().forEach((v) => expect(v.draggable).toBe(true));

            // 'pointer': HTML5 off → draggable=false
            dockview.updateOptions({ dndStrategy: 'pointer' });
            tabs().forEach((t) => expect(t.draggable).toBe(false));
            voids().forEach((v) => expect(v.draggable).toBe(false));

            // 'html5': HTML5 back on
            dockview.updateOptions({ dndStrategy: 'html5' });
            tabs().forEach((t) => expect(t.draggable).toBe(true));
            voids().forEach((v) => expect(v.draggable).toBe(true));

            // back to 'auto' for completeness
            dockview.updateOptions({ dndStrategy: 'auto' });
            tabs().forEach((t) => expect(t.draggable).toBe(true));
            voids().forEach((v) => expect(v.draggable).toBe(true));
        });

        test('dndStrategy applies to tabs added after the option change', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.updateOptions({ dndStrategy: 'pointer' });

            dockview.addPanel({ id: 'panel1', component: 'default' });

            const tab = dockview.element.querySelector(
                '.dv-tab'
            ) as HTMLElement;
            const voidContainer = dockview.element.querySelector(
                '.dv-void-container'
            ) as HTMLElement;

            // 'pointer' strategy disables HTML5 path: draggable should be false
            // even though disableDnd is not set.
            expect(tab.draggable).toBe(false);
            expect(voidContainer.draggable).toBe(false);
        });

        test('group.model.getPanelForTab maps a tab element to its panel', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            dockview.layout(500, 500);
            const p1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            dockview.addPanel({ id: 'panel2', component: 'default' });
            const group = p1.group;

            const tabEls = Array.from(
                group.element.querySelectorAll('.dv-tab')
            ) as HTMLElement[];
            expect(tabEls).toHaveLength(2);

            // each tab element resolves to a distinct panel
            const r1 = group.model.getPanelForTab(tabEls[0]);
            const r2 = group.model.getPanelForTab(tabEls[1]);
            expect(new Set([r1?.id, r2?.id])).toEqual(
                new Set(['panel1', 'panel2'])
            );

            // a descendant of a tab resolves to the same panel as the tab
            const inner = (tabEls[0].querySelector('*') ??
                tabEls[0]) as HTMLElement;
            expect(group.model.getPanelForTab(inner)?.id).toBe(r1?.id);

            // a non-tab element (the void container) resolves to undefined
            const voidEl = group.element.querySelector(
                '.dv-void-container'
            ) as HTMLElement;
            expect(group.model.getPanelForTab(voidEl)).toBeUndefined();
        });

        test('disableDnd overrides dndStrategy', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                dndStrategy: 'html5',
                disableDnd: true,
            });

            dockview.addPanel({ id: 'panel1', component: 'default' });

            const tab = dockview.element.querySelector(
                '.dv-tab'
            ) as HTMLElement;
            expect(tab.draggable).toBe(false);
        });

        test('that new tabs respect current disableDnd option when added after option change', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                disableDnd: false,
            });

            dockview.updateOptions({ disableDnd: true });

            const panel = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const tabElement = dockview.element.querySelector(
                '.dv-tab'
            ) as HTMLElement;
            const voidContainer = dockview.element.querySelector(
                '.dv-void-container'
            ) as HTMLElement;

            expect(tabElement.draggable).toBe(false);
            expect(voidContainer.draggable).toBe(false);
        });
    });

    describe('memory leakage', () => {
        beforeEach(() => {
            window.open = () => setupMockWindow();
        });

        test('event leakage', async () => {
            Emitter.setLeakageMonitorEnabled(true);

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                className: 'test-a test-b',
            });

            dockview.layout(500, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.removePanel(panel2);

            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: {
                    direction: 'right',
                    referencePanel: 'panel1',
                },
            });

            const panel4 = dockview.addPanel({
                id: 'panel4',
                component: 'default',
                position: {
                    direction: 'above',
                },
            });

            panel4.api.group.api.moveTo({
                group: panel3.api.group,
                position: 'center',
            });

            dockview.addPanel({
                id: 'panel5',
                component: 'default',
                floating: true,
            });

            const panel6 = dockview.addPanel({
                id: 'panel6',
                component: 'default',
                position: {
                    referencePanel: 'panel5',
                    direction: 'within',
                },
            });

            dockview.addFloatingGroup(panel4.api.group);

            await dockview.addPopoutGroup(panel2);

            panel1.api.group.api.moveTo({
                group: panel6.api.group,
                position: 'center',
            });

            panel4.api.group.api.moveTo({
                group: panel6.api.group,
                position: 'center',
            });

            const targetGroup = panel6.api.group;
            const tg1 = dockview.api.createTabGroup({
                groupId: targetGroup.id,
                label: 'Leak Test',
                color: 'red',
            });
            const tg2 = dockview.api.createTabGroup({
                groupId: targetGroup.id,
                label: 'Leak Test 2',
                color: 'blue',
            });

            dockview.api.addPanelToTabGroup({
                groupId: targetGroup.id,
                tabGroupId: tg1.id,
                panelId: panel1.id,
            });
            dockview.api.addPanelToTabGroup({
                groupId: targetGroup.id,
                tabGroupId: tg1.id,
                panelId: panel4.id,
            });
            dockview.api.addPanelToTabGroup({
                groupId: targetGroup.id,
                tabGroupId: tg2.id,
                panelId: panel3.id,
            });

            tg1.collapse();

            dockview.api.removePanelFromTabGroup({
                groupId: targetGroup.id,
                panelId: panel4.id,
            });

            dockview.api.dissolveTabGroup({
                groupId: targetGroup.id,
                tabGroupId: tg2.id,
            });

            dockview.addEdgeGroup('left', {
                id: 'edge-left',
                initialSize: 200,
            });
            dockview.addEdgeGroup('bottom', {
                id: 'edge-bottom',
                initialSize: 150,
                collapsed: true,
            });

            const edgePanel1 = dockview.addPanel({
                id: 'edgePanel1',
                component: 'default',
                position: {
                    referenceGroup: 'edge-left',
                    direction: 'within',
                },
            });

            dockview.addPanel({
                id: 'edgePanel2',
                component: 'default',
                position: {
                    referenceGroup: 'edge-left',
                    direction: 'within',
                },
            });

            dockview.setEdgeGroupVisible('left', false);
            dockview.setEdgeGroupVisible('left', true);

            dockview.removePanel(edgePanel1);

            dockview.removeEdgeGroup('bottom');

            dockview.dispose();

            if (Emitter.MEMORY_LEAK_WATCHER.size > 0) {
                console.warn(
                    `${Emitter.MEMORY_LEAK_WATCHER.size} undisposed resources`
                );

                for (const entry of Array.from(
                    Emitter.MEMORY_LEAK_WATCHER.events
                )) {
                    console.log('disposal', entry[1]);
                }
                throw new Error(
                    `${Emitter.MEMORY_LEAK_WATCHER.size} undisposed resources`
                );
            }

            Emitter.setLeakageMonitorEnabled(false);
        });
    });

    test('duplicate panel', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        expect(() => {
            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
        }).toThrow('panel with id panel1 already exists');

        dockview.dispose();
    });

    describe('move group', () => {
        describe('onto its own edge', () => {
            beforeEach(() => dockview.layout(1000, 1000));

            /** The layout as serialized, with the groups still in it. */
            function snapshot(): string {
                return JSON.stringify(dockview.toJSON());
            }

            test('moveGroup is a no-op and fires no move event', () => {
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const g = p1.group;
                const moved: unknown[] = [];
                dockview.onDidMovePanel((e) => moved.push(e));
                const before = snapshot();

                expect(() =>
                    dockview.moveGroup({
                        from: { group: g },
                        to: { group: g, position: 'right' },
                    })
                ).not.toThrow();

                expect(dockview.groups).toEqual([g]);
                expect(p1.group).toBe(g);
                expect(getGridLocation(g.element)).toEqual([0]);
                expect(snapshot()).toBe(before);
                expect(moved).toHaveLength(0);
            });

            test('moveGroupOrPanel with only a groupId is a no-op', () => {
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const g = p1.group;
                const before = snapshot();

                expect(() =>
                    dockview.moveGroupOrPanel({
                        from: { groupId: g.id },
                        to: { group: g, position: 'right' },
                    })
                ).not.toThrow();

                expect(dockview.groups).toEqual([g]);
                expect(snapshot()).toBe(before);
            });

            test('across the other axis with a sibling group is a no-op', () => {
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const p2 = dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { referencePanel: 'p1', direction: 'right' },
                });
                const g = p1.group;
                const before = snapshot();

                expect(() =>
                    dockview.moveGroup({
                        from: { group: g },
                        to: { group: g, position: 'bottom' },
                    })
                ).not.toThrow();

                expect(dockview.groups).toEqual([g, p2.group]);
                expect(getGridLocation(g.element)).toEqual([0]);
                expect(snapshot()).toBe(before);
            });
        });

        test('that moving a popup group into the grid manages view disposals correctly', async () => {
            window.open = () => setupMockWindow();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { direction: 'right' },
            });

            await dockview.addPopoutGroup(panel1.api.group);

            expect(panel1.api.location.type).toBe('popout');
            expect(dockview.groups).toHaveLength(4);
            expect(dockview.panels).toHaveLength(3);

            panel1.api.group.api.moveTo({
                group: panel2.api.group,
                position: 'left',
            });

            expect(panel1.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);

            const query = dockview.element.querySelectorAll('.dv-view');
            expect(query).toHaveLength(3);
        });

        test('that moving a popout group to specific position works correctly', async () => {
            window.open = () => setupMockWindow();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            await dockview.addPopoutGroup(panel1.api.group);
            expect(panel1.api.location.type).toBe('popout');
            expect(dockview.groups).toHaveLength(3); // panel2 + hidden reference + popout

            panel1.api.group.api.moveTo({
                group: panel2.api.group,
                position: 'left',
            });

            expect(panel1.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            expect(panel1.api.isVisible).toBe(true);
            expect(panel2.api.isVisible).toBe(true);
        });

        test('that moving a popout group to different positions works', async () => {
            window.open = () => setupMockWindow();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            await dockview.addPopoutGroup(panel1.api.group);
            expect(panel1.api.location.type).toBe('popout');

            ['top', 'bottom', 'left', 'right'].forEach((position) => {
                panel1.api.group.api.moveTo({
                    group: panel2.api.group,
                    position: position as any,
                });

                expect(panel1.api.location.type).toBe('grid');
                expect(panel1.api.isVisible).toBe(true);
                expect(panel2.api.isVisible).toBe(true);
                expect(dockview.groups.length).toBeGreaterThanOrEqual(2);
                expect(dockview.panels).toHaveLength(2);
            });
        });

        test('that reference group cleanup works when moving popout to new position', async () => {
            window.open = () => setupMockWindow();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            const originalGroupId = panel1.group.id;

            await dockview.addPopoutGroup(panel1.api.group);
            expect(panel1.api.location.type).toBe('popout');
            expect(dockview.groups).toHaveLength(3); // panel2 + hidden reference + popout

            panel1.api.group.api.moveTo({
                group: panel2.api.group,
                position: 'right',
            });

            expect(panel1.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2); // Just panel2 + panel1 in new position

            const referenceGroupStillExists = dockview.groups.some(
                (g) => g.id === originalGroupId
            );
            expect(referenceGroupStillExists).toBe(false);
        });

        // `PopoutWindow.dispose()` used to kill its close emitters before
        // `close()` ran, so the per-window teardown on `onDidClose` never ran.
        test('moving the last group out of a popout window tears the window down', async () => {
            window.open = () => setupMockWindow();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            // a lone panel takes its whole group along
            await dockview.addPopoutGroup(panel1);
            const popoutGroup = panel1.api.group;
            expect(popoutGroup.api.location.type).toBe('popout');

            const entry = (dockview as any)._popoutWindowService.entries[0];
            const popoutWindow = entry.window;
            const popoutGridviewElement: HTMLElement = entry.gridview.element;
            expect(popoutGridviewElement.contains(popoutGroup.element)).toBe(
                true
            );
            expect(popoutGroup.model.renderContainer).toBe(
                entry.overlayRenderContainer
            );

            const gridviewDispose = jest.spyOn(entry.gridview, 'dispose');
            const popupServiceDispose = jest.spyOn(
                entry.popupService,
                'dispose'
            );
            const overlayDispose = jest.spyOn(
                entry.overlayRenderContainer,
                'dispose'
            );
            const windowFocus = jest.fn();
            (popoutWindow.window as Window).focus = windowFocus;

            const willClose: Window[] = [];
            dockview.onWillClosePopoutWindow((e) => willClose.push(e.window));
            const removed: string[] = [];
            dockview.onDidRemovePopoutGroup((e) => removed.push(e.id));

            dockview.moveGroup({
                from: { group: popoutGroup },
                to: { group: panel2.api.group, position: 'left' },
            });

            // the group itself was placed in the grid, intact
            expect(panel1.api.group).toBe(popoutGroup);
            expect(panel1.api.location.type).toBe('grid');
            expect(
                dockview.gridview.element.contains(popoutGroup.element)
            ).toBe(true);
            expect(dockview.panels.map((p) => p.id).sort()).toEqual([
                'panel1',
                'panel2',
            ]);

            // the window and everything local to it were released
            expect(dockview.getPopouts()).toEqual([]);
            expect(removed).toEqual([popoutGroup.id]);
            expect(willClose).toHaveLength(1);
            expect(popoutWindow.isDisposed).toBe(true);
            expect(popoutWindow.window).toBeNull();
            expect(gridviewDispose).toHaveBeenCalledTimes(1);
            expect(popupServiceDispose).toHaveBeenCalledTimes(1);
            expect(overlayDispose).toHaveBeenCalledTimes(1);
            expect(popoutGridviewElement.parentElement).toBeNull();
            expect(popoutGridviewElement.contains(popoutGroup.element)).toBe(
                false
            );

            // the group renders through the main window again
            expect(popoutGroup.model.renderContainer).toBe(
                dockview.overlayRenderContainer
            );

            // focus routing to the closed window was unsubscribed
            panel2.api.setActive();
            panel1.api.setActive();
            expect(windowFocus).not.toHaveBeenCalled();
        });

        // With a visible reference group, the teardown used to rehome the
        // moved group's panels into it and throw `failed to find popout group`.
        test('moving a popout group with a visible reference group out of its window keeps the group and its panel', async () => {
            window.open = () => setupMockWindow();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { direction: 'right' },
            });

            const referenceGroup = panel1.api.group;
            expect(referenceGroup).toBe(panel2.api.group);

            await dockview.addPopoutGroup(panel1);
            const popoutGroup = panel1.api.group;
            expect(popoutGroup).not.toBe(referenceGroup);
            expect(popoutGroup.api.location.type).toBe('popout');
            expect(referenceGroup.api.isVisible).toBe(true);
            expect(referenceGroup.panels.map((p) => p.id)).toEqual(['panel2']);

            const entry = (dockview as any)._popoutWindowService.entries[0];
            const popoutWindow = entry.window;
            const gridviewDispose = jest.spyOn(entry.gridview, 'dispose');

            expect(() =>
                dockview.moveGroup({
                    from: { group: popoutGroup },
                    to: { group: panel3.api.group, position: 'left' },
                })
            ).not.toThrow();

            // the moved group is in the grid with its panel
            expect(panel1.api.group).toBe(popoutGroup);
            expect(popoutGroup.panels.map((p) => p.id)).toEqual(['panel1']);
            expect(popoutGroup.api.location.type).toBe('grid');
            expect(panel1.api.location.type).toBe('grid');
            expect(
                dockview.gridview.element.contains(popoutGroup.element)
            ).toBe(true);

            // nothing is left behind in a popout location
            expect(
                dockview.groups.filter((g) => g.api.location.type === 'popout')
            ).toEqual([]);
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.getPopouts()).toEqual([]);

            // the reference group keeps its own panel
            expect(referenceGroup.panels.map((p) => p.id)).toEqual(['panel2']);
            expect(referenceGroup.api.isVisible).toBe(true);
            expect(dockview.panels.map((p) => p.id).sort()).toEqual([
                'panel1',
                'panel2',
                'panel3',
            ]);

            // and the window was torn down
            expect(popoutWindow.isDisposed).toBe(true);
            expect(gridviewDispose).toHaveBeenCalledTimes(1);
        });

        test('a panel dropped on a group edge splits that group (#1612)', () => {
            // The drop overlay draws half of the group under the cursor, so
            // that is what the panel gets: the rest of the column is untouched.
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1200, 600);

            const topLeft = dockview.addPanel({
                id: 'topLeft',
                component: 'default',
            });
            const topRight = dockview.addPanel({
                id: 'topRight',
                component: 'default',
                position: { direction: 'right', referencePanel: 'topLeft' },
            });
            dockview.addPanel({
                id: 'bottomLeft',
                component: 'default',
                position: { direction: 'below', referencePanel: 'topLeft' },
            });
            const bottomRight = dockview.addPanel({
                id: 'bottomRight',
                component: 'default',
                position: { direction: 'below', referencePanel: 'topRight' },
            });

            expect(topRight.api.height).toBe(300);
            expect(bottomRight.api.height).toBe(300);

            dockview.moveGroupOrPanel({
                from: {
                    groupId: topLeft.api.group.id,
                    panelId: topLeft.id,
                },
                to: { group: bottomRight.api.group, position: 'top' },
            });

            // The dropped panel takes the top half of the group it landed on…
            expect(topLeft.api.height).toBe(150);
            expect(bottomRight.api.height).toBe(150);
            // …and the group above that one keeps every pixel it had.
            expect(topRight.api.height).toBe(300);
        });

        test('a cross-grain move splits the group it lands on (#1612)', () => {
            // Rearranging a 2x2 grid into one row: each move drops a group on
            // the side of another, across the grain of the branch that other
            // one sits in. The moved group has only the group it landed on to
            // take room from, so it splits that and leaves the rest alone.
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1200, 600);

            const topLeft = dockview.addPanel({
                id: 'topLeft',
                component: 'default',
            });
            const topRight = dockview.addPanel({
                id: 'topRight',
                component: 'default',
                position: { direction: 'right', referencePanel: 'topLeft' },
            });
            const bottomLeft = dockview.addPanel({
                id: 'bottomLeft',
                component: 'default',
                position: { direction: 'below', referencePanel: 'topLeft' },
            });
            const bottomRight = dockview.addPanel({
                id: 'bottomRight',
                component: 'default',
                position: { direction: 'below', referencePanel: 'topRight' },
            });

            for (const panel of [topLeft, topRight, bottomLeft, bottomRight]) {
                expect(panel.api.width).toBe(600);
                expect(panel.api.height).toBe(300);
            }

            dockview.moveGroup({
                from: { group: bottomLeft.api.group },
                to: { group: topRight.api.group, position: 'left' },
            });

            // The right-hand column is now shared evenly; the left is untouched.
            expect(topLeft.api.width).toBe(600);
            expect(bottomLeft.api.width).toBe(300);
            expect(topRight.api.width).toBe(300);

            dockview.moveGroup({
                from: { group: bottomRight.api.group },
                to: { group: topLeft.api.group, position: 'right' },
            });

            // Four columns, each an even share, all full height.
            for (const panel of [topLeft, topRight, bottomLeft, bottomRight]) {
                expect(panel.api.width).toBe(300);
                expect(panel.api.height).toBe(600);
            }
        });

        test('horizontal', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(600, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.api.width).toBe(200);
            expect(panel2.api.width).toBe(200);
            expect(panel3.api.width).toBe(200);

            panel3.api.setSize({ width: 300 });

            expect(panel1.api.width).toBe(200);
            expect(panel2.api.width).toBe(100);
            expect(panel3.api.width).toBe(300);

            dockview.moveGroup({
                from: { group: panel3.api.group },
                to: { group: panel1.api.group, position: 'right' },
            });

            expect(panel1.api.width).toBe(200);
            expect(panel2.api.width).toBe(100);
            expect(panel3.api.width).toBe(300);
        });

        test('vertical', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 600);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'below' },
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { direction: 'below' },
            });

            expect(panel1.api.height).toBe(200);
            expect(panel2.api.height).toBe(200);
            expect(panel3.api.height).toBe(200);

            panel3.api.setSize({ height: 300 });

            expect(panel1.api.height).toBe(200);
            expect(panel2.api.height).toBe(100);
            expect(panel3.api.height).toBe(300);

            dockview.moveGroup({
                from: { group: panel3.api.group },
                to: { group: panel1.api.group, position: 'bottom' },
            });

            expect(panel1.api.height).toBe(200);
            expect(panel2.api.height).toBe(100);
            expect(panel3.api.height).toBe(300);
        });
    });

    test('set active panel', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel4',
            component: 'default',
        });

        const panel1 = dockview.getGroupPanel('panel1');
        const panel2 = dockview.getGroupPanel('panel2');
        const panel3 = dockview.getGroupPanel('panel3');
        const panel4 = dockview.getGroupPanel('panel4');

        const group1 = panel1!.group;

        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel1' },
            to: { group: group1, position: 'right' },
        });
        const group2 = panel1!.group;

        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel3' },
            to: { group: group2, position: 'center' },
        });

        expect(dockview.activeGroup).toBe(group2);
        expect(dockview.activeGroup!.model.activePanel).toBe(panel3);
        expect(dockview.activeGroup!.model.indexOf(panel3!)).toBe(1);

        dockview.activatePrevious({ includePanel: true });
        expect(dockview.activeGroup).toBe(group2);
        expect(dockview.activeGroup!.model.activePanel).toBe(panel1);

        dockview.activateNext({ includePanel: true });
        expect(dockview.activeGroup).toBe(group2);
        expect(dockview.activeGroup!.model.activePanel).toBe(panel3);

        dockview.activatePrevious({ includePanel: false });
        expect(dockview.activeGroup).toBe(group1);
        expect(dockview.activeGroup!.model.activePanel).toBe(panel4);

        dockview.activatePrevious({ includePanel: true });
        expect(dockview.activeGroup).toBe(group1);
        expect(dockview.activeGroup!.model.activePanel).toBe(panel2);

        dockview.activateNext({ includePanel: false });
        expect(dockview.activeGroup).toBe(group2);
        expect(dockview.activeGroup!.model.activePanel).toBe(panel3);
    });

    describe('activateNext / activatePrevious outside the main grid', () => {
        function addGridPair() {
            const grid1 = dockview.addPanel({
                id: 'grid1',
                component: 'default',
            });
            const grid2 = dockview.addPanel({
                id: 'grid2',
                component: 'default',
                position: { referencePanel: 'grid1', direction: 'right' },
            });
            return { grid1, grid2 };
        }

        test('edge group active: moves to the first / last grid group instead of throwing', () => {
            dockview.layout(1000, 1000);
            const { grid1, grid2 } = addGridPair();

            dockview.addEdgeGroup('left', { id: 'edge' });
            const edgePanel = dockview.addPanel({
                id: 'e1',
                component: 'default',
                position: { referenceGroup: 'edge' },
            });
            const edgeGroup = edgePanel.api.group;
            expect(edgeGroup.api.location.type).toBe('edge');
            expect(dockview.activeGroup).toBe(edgeGroup);

            expect(() => dockview.activateNext()).not.toThrow();
            expect(dockview.activeGroup).toBe(grid1.api.group);
            expect(dockview.activePanel).toBe(grid1);

            dockview.setActivePanel(edgePanel);
            expect(dockview.activeGroup).toBe(edgeGroup);

            expect(() => dockview.activatePrevious()).not.toThrow();
            expect(dockview.activeGroup).toBe(grid2.api.group);
            expect(dockview.activePanel).toBe(grid2);
        });

        test('edge group active with an empty main grid: no-op instead of throwing', () => {
            dockview.layout(1000, 1000);

            dockview.addEdgeGroup('bottom', { id: 'edge' });
            const edgePanel = dockview.addPanel({
                id: 'e1',
                component: 'default',
                position: { referenceGroup: 'edge' },
            });
            const edgeGroup = edgePanel.api.group;
            expect(dockview.activeGroup).toBe(edgeGroup);

            expect(() => dockview.activateNext()).not.toThrow();
            expect(dockview.activeGroup).toBe(edgeGroup);
            expect(() => dockview.activatePrevious()).not.toThrow();
            expect(dockview.activeGroup).toBe(edgeGroup);
        });

        test('edge group with includePanel: walks its panels first, then leaves to the grid', () => {
            dockview.layout(1000, 1000);
            const { grid1, grid2 } = addGridPair();

            dockview.addEdgeGroup('left', { id: 'edge' });
            const e1 = dockview.addPanel({
                id: 'e1',
                component: 'default',
                position: { referenceGroup: 'edge' },
            });
            const e2 = dockview.addPanel({
                id: 'e2',
                component: 'default',
                position: { referenceGroup: 'edge' },
            });
            const edgeGroup = e1.api.group;
            expect(e2.api.group).toBe(edgeGroup);

            dockview.setActivePanel(e1);
            dockview.activateNext({ includePanel: true });
            expect(dockview.activeGroup).toBe(edgeGroup);
            expect(dockview.activePanel).toBe(e2);

            dockview.activateNext({ includePanel: true });
            expect(dockview.activeGroup).toBe(grid1.api.group);

            dockview.setActivePanel(e2);
            dockview.activatePrevious({ includePanel: true });
            expect(dockview.activeGroup).toBe(edgeGroup);
            expect(dockview.activePanel).toBe(e1);

            dockview.activatePrevious({ includePanel: true });
            expect(dockview.activeGroup).toBe(grid2.api.group);
        });

        test('floating group active: traverses its own window, then falls through to the grid', () => {
            dockview.layout(1000, 1000);
            const { grid1, grid2 } = addGridPair();

            const float1 = dockview.addPanel({
                id: 'float1',
                component: 'default',
                floating: true,
            });
            const floatGroup1 = float1.api.group;
            expect(floatGroup1.api.location.type).toBe('floating');
            expect(dockview.activeGroup).toBe(floatGroup1);

            // a lone group in a floating window has nowhere to go within it
            dockview.activateNext();
            expect(dockview.activeGroup).toBe(grid1.api.group);

            dockview.setActivePanel(float1);
            dockview.activatePrevious();
            expect(dockview.activeGroup).toBe(grid2.api.group);

            // a second group in the same window is traversed before the grid
            const float2 = dockview.addPanel({
                id: 'float2',
                component: 'default',
                position: { referencePanel: 'grid2', direction: 'right' },
            });
            dockview.moveGroupOrPanel({
                from: { groupId: float2.group.id },
                to: { group: floatGroup1, position: 'right' },
            });
            const floatGroup2 = float2.api.group;
            expect(floatGroup2).not.toBe(floatGroup1);
            expect(floatGroup2.api.location.type).toBe('floating');
            expect(dockview.floatingGroups).toHaveLength(1);

            dockview.setActivePanel(float2);
            expect(dockview.activeGroup).toBe(floatGroup2);

            dockview.activatePrevious();
            expect(dockview.activeGroup).toBe(floatGroup1);
            dockview.activateNext();
            expect(dockview.activeGroup).toBe(floatGroup2);
            // ...and rolls over within the window, as the main grid does
            dockview.activateNext();
            expect(dockview.activeGroup).toBe(floatGroup1);
        });

        test('popout group active: falls through to the grid instead of an unrelated grid group', async () => {
            window.open = () => {
                const popoutWindow = setupMockWindow();
                (popoutWindow as Window).focus = jest.fn();
                return popoutWindow;
            };
            dockview.layout(1000, 1000);
            const { grid1, grid2 } = addGridPair();

            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: 'grid2', direction: 'right' },
            });
            expect(await dockview.addPopoutGroup(panel3)).toBeTruthy();
            const popoutGroup = panel3.api.group;
            expect(popoutGroup.api.location.type).toBe('popout');

            dockview.setActivePanel(panel3);
            expect(dockview.activeGroup).toBe(popoutGroup);

            expect(() => dockview.activateNext()).not.toThrow();
            expect(dockview.activeGroup).toBe(grid1.api.group);

            dockview.setActivePanel(panel3);
            expect(() => dockview.activatePrevious()).not.toThrow();
            expect(dockview.activeGroup).toBe(grid2.api.group);

            // a second group in the popout window is traversed before the grid
            dockview.moveGroupOrPanel({
                from: { groupId: grid2.group.id },
                to: { group: popoutGroup, position: 'right' },
            });
            expect(grid2.api.location.type).toBe('popout');
            dockview.setActivePanel(panel3);
            dockview.activateNext();
            expect(dockview.activeGroup).toBe(grid2.api.group);
            dockview.activateNext();
            expect(dockview.activeGroup).toBe(popoutGroup);

            dockview.dispose();
        });
    });

    describe('panel.api.setActive() on the already-active panel', () => {
        test('does not remount the content, fire show/hide or steal focus', () => {
            document.body.appendChild(container);
            dockview.layout(1000, 1000);
            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            dockview.addPanel({ id: 'panel2', component: 'default' });
            panel1.api.setActive();
            expect(panel1.api.isActive).toBe(true);

            const contentElement = panel1.view.content.element;
            const parent = contentElement.parentElement;
            const input = document.createElement('input');
            contentElement.appendChild(input);
            input.focus();
            expect(document.activeElement).toBe(input);

            const onShow = jest.fn();
            const onHide = jest.fn();
            panel1.view.content.onShow = onShow;
            panel1.view.content.onHide = onHide;
            const onDidVisibilityChange = jest.fn();
            const onDidActiveChange = jest.fn();
            const disposable = new CompositeDisposable(
                panel1.api.onDidVisibilityChange(onDidVisibilityChange),
                panel1.api.onDidActiveChange(onDidActiveChange)
            );

            panel1.api.setActive();

            expect(onHide).not.toHaveBeenCalled();
            expect(onShow).not.toHaveBeenCalled();
            expect(onDidVisibilityChange).not.toHaveBeenCalled();
            expect(onDidActiveChange).not.toHaveBeenCalled();
            expect(contentElement.parentElement).toBe(parent);
            expect(document.activeElement).toBe(input);
            expect(dockview.activePanel).toBe(panel1);

            disposable.dispose();
            container.remove();
        });

        test('still activates the group of an inactive group', () => {
            dockview.layout(1000, 1000);
            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: 'panel1', direction: 'right' },
            });
            expect(dockview.activeGroup).toBe(panel2.api.group);
            expect(panel1.api.group.activePanel).toBe(panel1);
            expect(panel1.api.isActive).toBe(false);

            const onShow = jest.fn();
            const onHide = jest.fn();
            panel1.view.content.onShow = onShow;
            panel1.view.content.onHide = onHide;

            panel1.api.setActive();

            expect(dockview.activeGroup).toBe(panel1.api.group);
            expect(dockview.activePanel).toBe(panel1);
            expect(panel1.api.isActive).toBe(true);
            expect(onHide).not.toHaveBeenCalled();
            expect(onShow).not.toHaveBeenCalled();
        });
    });

    describe('adjacentGroup outside the main grid', () => {
        test('main grid: steps between grid groups and wraps round', () => {
            dockview.layout(1000, 1000);
            const grid1 = dockview.addPanel({
                id: 'grid1',
                component: 'default',
            });
            const grid2 = dockview.addPanel({
                id: 'grid2',
                component: 'default',
                position: { referencePanel: 'grid1', direction: 'right' },
            });

            expect(dockview.adjacentGroup(grid1.api.group, false)?.id).toBe(
                grid2.api.group.id
            );
            expect(dockview.adjacentGroup(grid1.api.group, true)?.id).toBe(
                grid2.api.group.id
            );
            expect(dockview.adjacentGroup(grid2.api.group, false)?.id).toBe(
                grid1.api.group.id
            );
        });

        test('floating window: finds the neighbour within the same window', () => {
            dockview.layout(1000, 1000);
            const grid1 = dockview.addPanel({
                id: 'grid1',
                component: 'default',
            });
            const float1 = dockview.addPanel({
                id: 'float1',
                component: 'default',
                floating: true,
            });
            const floatGroup1 = float1.api.group;
            expect(floatGroup1.api.location.type).toBe('floating');

            // a lone group has no neighbour within its window
            expect(
                dockview.adjacentGroup(floatGroup1, false)?.id
            ).toBeUndefined();
            expect(
                dockview.adjacentGroup(floatGroup1, true)?.id
            ).toBeUndefined();

            const float2 = dockview.addPanel({
                id: 'float2',
                component: 'default',
                position: { referencePanel: 'grid1', direction: 'right' },
            });
            dockview.moveGroupOrPanel({
                from: { groupId: float2.group.id },
                to: { group: floatGroup1, position: 'right' },
            });
            const floatGroup2 = float2.api.group;
            expect(floatGroup2.api.location.type).toBe('floating');
            expect(floatGroup2).not.toBe(floatGroup1);
            expect(dockview.floatingGroups).toHaveLength(1);

            expect(dockview.adjacentGroup(floatGroup1, false)?.id).toBe(
                floatGroup2.id
            );
            expect(dockview.adjacentGroup(floatGroup1, true)?.id).toBe(
                floatGroup2.id
            );
            expect(dockview.adjacentGroup(floatGroup2, false)?.id).toBe(
                floatGroup1.id
            );
            expect(dockview.adjacentGroup(floatGroup2, true)?.id).toBe(
                floatGroup1.id
            );

            // the grid is unaffected by the floating window
            expect(dockview.adjacentGroup(grid1.api.group, false)?.id).toBe(
                grid1.api.group.id
            );
        });

        test('popout window: finds the neighbour within the same window', async () => {
            window.open = () => {
                const popoutWindow = setupMockWindow();
                (popoutWindow as Window).focus = jest.fn();
                return popoutWindow;
            };
            dockview.layout(1000, 1000);
            dockview.addPanel({ id: 'grid1', component: 'default' });
            const grid2 = dockview.addPanel({
                id: 'grid2',
                component: 'default',
                position: { referencePanel: 'grid1', direction: 'right' },
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: 'grid2', direction: 'right' },
            });
            expect(await dockview.addPopoutGroup(panel3)).toBeTruthy();
            const popoutGroup = panel3.api.group;
            expect(popoutGroup.api.location.type).toBe('popout');

            expect(
                dockview.adjacentGroup(popoutGroup, false)?.id
            ).toBeUndefined();
            expect(
                dockview.adjacentGroup(popoutGroup, true)?.id
            ).toBeUndefined();

            dockview.moveGroupOrPanel({
                from: { groupId: grid2.group.id },
                to: { group: popoutGroup, position: 'right' },
            });
            const popoutGroup2 = grid2.api.group;
            expect(popoutGroup2.api.location.type).toBe('popout');

            expect(dockview.adjacentGroup(popoutGroup, false)?.id).toBe(
                popoutGroup2.id
            );
            expect(dockview.adjacentGroup(popoutGroup2, true)?.id).toBe(
                popoutGroup.id
            );

            dockview.dispose();
        });

        test('edge group: has no neighbour', () => {
            dockview.layout(1000, 1000);
            dockview.addPanel({ id: 'grid1', component: 'default' });
            dockview.addEdgeGroup('left', { id: 'edge' });
            const edgePanel = dockview.addPanel({
                id: 'e1',
                component: 'default',
                position: { referenceGroup: 'edge' },
            });
            const edgeGroup = edgePanel.api.group;
            expect(edgeGroup.api.location.type).toBe('edge');

            expect(
                dockview.adjacentGroup(edgeGroup, false)?.id
            ).toBeUndefined();
            expect(dockview.adjacentGroup(edgeGroup, true)?.id).toBeUndefined();
        });
    });

    test('moveGroupOrPanel with skipSetActive should not activate group/panel', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel4',
            component: 'default',
        });

        const panel1 = dockview.getGroupPanel('panel1');
        const panel2 = dockview.getGroupPanel('panel2');
        const panel3 = dockview.getGroupPanel('panel3');
        const panel4 = dockview.getGroupPanel('panel4');

        const group1 = panel1!.group;

        // Move panel1 to create a new group
        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel1' },
            to: { group: group1, position: 'right' },
        });
        const group2 = panel1!.group;

        expect(dockview.activeGroup).toBe(group2);
        expect(dockview.activePanel).toBe(panel1);

        dockview.doSetGroupActive(group1);
        group1.model.openPanel(panel2!);
        expect(dockview.activeGroup).toBe(group1);
        expect(dockview.activePanel?.id).toBe(panel2?.id);

        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel3' },
            to: { group: group2, position: 'center' },
            skipSetActive: true,
        });

        expect(dockview.activeGroup).toBe(group1);
        expect(dockview.activePanel?.id).toBe(panel2?.id);
        expect(panel3!.group).toBe(group2);

        dockview.dispose();
    });

    test.each([
        ['left', ['panel2', 'panel1', 'other']],
        ['right', ['panel1', 'panel2', 'other']],
        ['top', ['panel2', 'panel1', 'other']],
        ['bottom', ['panel1', 'panel2', 'other']],
    ] as const)('panel moveTo with only position %s splits its own group', (position, expectedOrder) => {
        const container = document.createElement('div');
        const dockview = new DockviewComponent(container, {
            createComponent: (options) =>
                new PanelContentPartTest(options.id, options.name),
        });
        dockview.layout(1000, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        const other = dockview.addPanel({
            id: 'other',
            component: 'default',
            position: { direction: 'right' },
        });

        panel2.api.moveTo({ position });

        expect(dockview.groups).toHaveLength(3);
        expect(panel2.group).not.toBe(panel1.group);
        expect(panel2.group.panels).toEqual([panel2]);
        expect(dockview.activePanel).toBe(panel2);

        // split next to its old group, not at the edge of the layout
        const inDomOrder = [panel1, panel2, other].sort((a, b) =>
            a.group.element.compareDocumentPosition(b.group.element) &
            Node.DOCUMENT_POSITION_FOLLOWING
                ? -1
                : 1
        );
        expect(inDomOrder.map((panel) => panel.id)).toEqual(expectedOrder);

        dockview.dispose();
    });

    test('panel moveTo with only a position throws in an edge group', () => {
        const container = document.createElement('div');
        const dockview = new DockviewComponent(container, {
            createComponent: (options) =>
                new PanelContentPartTest(options.id, options.name),
        });
        dockview.layout(1000, 1000);
        dockview.addEdgeGroup('left', { id: 'edge' });

        const panels = ['panel1', 'panel2'].map((id) =>
            dockview.addPanel({
                id,
                component: 'default',
                position: { referenceGroup: 'edge' },
            })
        );

        expect(() => panels[0].api.moveTo({ position: 'right' })).toThrow(
            'dockview: cannot move to the right of edge group edge; edge groups cannot be split'
        );

        expect(panels[0].group.id).toBe('edge');
        expect(panels[0].group.panels).toEqual(panels);

        dockview.dispose();
    });

    test('moveGroupOrPanel group move with skipSetActive should not activate group', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const panel3 = dockview.getGroupPanel('panel3')!;

        panel2.api.moveTo({ position: 'right' });
        panel3.api.moveTo({ group: panel2.group, position: 'center' });

        dockview.doSetGroupActive(panel1.group);
        panel1.group.model.openPanel(panel1);
        expect(dockview.activeGroup).toBe(panel1.group);
        expect(dockview.activePanel?.id).toBe(panel1.id);

        dockview.moveGroupOrPanel({
            from: { groupId: panel2.group.id },
            to: { group: panel1.group, position: 'center' },
            skipSetActive: true,
        });

        expect(dockview.activeGroup).toBe(panel1.group);
        expect(dockview.activePanel).toBeTruthy();
        expect(panel2.group).toBe(panel1.group);
        expect(panel3.group).toBe(panel1.group);

        dockview.dispose();
    });

    test('moveGroupOrPanel with tabGroupId moves only tab group panels to center', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });
        dockview.addPanel({ id: 'panel3', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const panel3 = dockview.getGroupPanel('panel3')!;
        const sourceGroup = panel1.group;

        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Feature',
            color: 'blue',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel2');

        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id, panelId: 'panel3' },
            to: { group: sourceGroup, position: 'right' },
        });
        const destGroup = panel3.group;
        expect(destGroup).not.toBe(sourceGroup);

        dockview.moveGroupOrPanel({
            from: {
                groupId: sourceGroup.id,
                tabGroupId: tabGroup.id,
            },
            to: { group: destGroup, position: 'center' },
        });

        // panel3 should remain, plus the two moved panels
        expect(destGroup.model.size).toBe(3);
        expect(panel1.group).toBe(destGroup);
        expect(panel2.group).toBe(destGroup);

        // Source group should be removed (was empty after move)
        expect(dockview.groups).toHaveLength(1);

        // Tab group should be recreated in destination
        const destTabGroups = destGroup.model.getTabGroups();
        expect(destTabGroups).toHaveLength(1);
        expect(destTabGroups[0].label).toBe('Feature');
        expect(destTabGroups[0].color).toBe('blue');
        expect(destTabGroups[0].panelIds).toContain('panel1');
        expect(destTabGroups[0].panelIds).toContain('panel2');
        expect(destTabGroups[0].panelIds).not.toContain('panel3');

        dockview.dispose();
    });

    test('moveGroupOrPanel with tabGroupId preserves collapsed state', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const sourceGroup = panel1.group;

        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Collapsed Group',
            color: 'red',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        tabGroup.collapse();

        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id, panelId: 'panel2' },
            to: { group: sourceGroup, position: 'right' },
        });
        const panel2 = dockview.getGroupPanel('panel2')!;
        const destGroup = panel2.group;
        expect(destGroup).not.toBe(sourceGroup);

        dockview.moveGroupOrPanel({
            from: {
                groupId: sourceGroup.id,
                tabGroupId: tabGroup.id,
            },
            to: { group: destGroup, position: 'center' },
        });

        const destTabGroups = destGroup.model.getTabGroups();
        expect(destTabGroups).toHaveLength(1);
        expect(destTabGroups[0].collapsed).toBe(true);
        expect(destTabGroups[0].color).toBe('red');

        dockview.dispose();
    });

    test('moveGroupOrPanel with collapsed tabGroupId does not transition through expanded state on destination', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const sourceGroup = panel1.group;

        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Born collapsed',
            color: 'red',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        tabGroup.collapse();

        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id, panelId: 'panel2' },
            to: { group: sourceGroup, position: 'right' },
        });
        const panel2 = dockview.getGroupPanel('panel2')!;
        const destGroup = panel2.group;

        // Track collapse-change events fired on destination during the move
        const destCollapseEvents: any[] = [];
        destGroup.model.onDidTabGroupCollapsedChange((e) =>
            destCollapseEvents.push(e)
        );

        dockview.moveGroupOrPanel({
            from: {
                groupId: sourceGroup.id,
                tabGroupId: tabGroup.id,
            },
            to: { group: destGroup, position: 'center' },
        });

        // Regression: previously the destination group was created uncollapsed
        // and then `.collapse()` was called, firing a transition event that
        // animated the chip/tabs from expanded → collapsed. The new tab group
        // should be born collapsed, so no transition event fires.
        expect(destCollapseEvents).toHaveLength(0);

        const destTabGroups = destGroup.model.getTabGroups();
        expect(destTabGroups).toHaveLength(1);
        expect(destTabGroups[0].collapsed).toBe(true);

        // Force synchronous chip rendering (updateTabGroups is normally
        // batched via queueMicrotask).
        (destGroup.model as any).tabsContainer.tabs.updateTabGroups();

        // Tabs of the moved group should land in the collapsed state instantly
        // (no animation). The animation path sets an inline width/height to
        // measure-then-collapse; the instant path leaves both unset.
        const movedTabs =
            destGroup.element.querySelectorAll('.dv-tab--grouped');
        expect(movedTabs.length).toBeGreaterThan(0);
        for (const tabEl of Array.from(movedTabs) as HTMLElement[]) {
            expect(tabEl.classList.contains('dv-tab--group-collapsed')).toBe(
                true
            );
            expect(tabEl.style.width).toBe('');
            expect(tabEl.style.height).toBe('');
        }

        dockview.dispose();
    });

    test('moveGroupOrPanel with tabGroupId to extremity creates new group', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });
        dockview.addPanel({ id: 'panel3', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const panel3 = dockview.getGroupPanel('panel3')!;
        const sourceGroup = panel1.group;

        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Split',
            color: 'green',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel2');

        dockview.moveGroupOrPanel({
            from: {
                groupId: sourceGroup.id,
                tabGroupId: tabGroup.id,
            },
            to: { group: sourceGroup, position: 'right' },
        });

        expect(dockview.groups).toHaveLength(2);

        // panel3 stays in source
        expect(panel3.group).toBe(sourceGroup);
        expect(sourceGroup.model.size).toBe(1);

        // panel1 and panel2 are in the new group with tab group preserved
        const newGroup = panel1.group;
        expect(newGroup).not.toBe(sourceGroup);
        expect(panel2.group).toBe(newGroup);
        expect(newGroup.model.size).toBe(2);

        const newTabGroups = newGroup.model.getTabGroups();
        expect(newTabGroups).toHaveLength(1);
        expect(newTabGroups[0].label).toBe('Split');
        expect(newTabGroups[0].color).toBe('green');

        dockview.dispose();
    });

    test('moveGroupOrPanel with tabGroupId leaves other panels in source', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });
        dockview.addPanel({ id: 'panel3', component: 'default' });
        dockview.addPanel({ id: 'panel4', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel3 = dockview.getGroupPanel('panel3')!;
        const panel4 = dockview.getGroupPanel('panel4')!;
        const sourceGroup = panel1.group;

        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Partial',
            color: 'purple',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel2');

        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id, panelId: 'panel4' },
            to: { group: sourceGroup, position: 'right' },
        });
        const destGroup = panel4.group;
        expect(destGroup).not.toBe(sourceGroup);

        dockview.moveGroupOrPanel({
            from: {
                groupId: sourceGroup.id,
                tabGroupId: tabGroup.id,
            },
            to: { group: destGroup, position: 'center' },
        });

        // Source group should still exist with panel3
        expect(sourceGroup.model.size).toBe(1);
        expect(panel3.group).toBe(sourceGroup);

        // Destination should have panel1, panel2, and panel4
        expect(destGroup.model.size).toBe(3);
        expect(panel1.group).toBe(destGroup);

        dockview.dispose();
    });

    // Regression test for #1244: dragging a group via its header onto
    // another group's center must preserve the source's tab groups
    // (label, color, collapsed, componentParams, panelIds).
    test('moveGroup to center preserves tab groups from the source', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const sourceGroup = panel1.group;

        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Feature',
            color: 'blue',
            collapsed: true,
            componentParams: { foo: 'bar' },
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel2');

        // Spin off a destination group so the merge has somewhere to go.
        dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: { direction: 'right' },
        });
        const panel3 = dockview.getGroupPanel('panel3')!;
        const destGroup = panel3.group;
        expect(destGroup).not.toBe(sourceGroup);

        // Drag the source group onto destGroup's center (this is what
        // the void-container header drag fires).
        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id },
            to: { group: destGroup, position: 'center' },
        });

        // All three panels should now live in destGroup.
        expect(destGroup.model.size).toBe(3);
        expect(panel1.group).toBe(destGroup);
        expect(panel2.group).toBe(destGroup);

        // Tab group should have come along with its panels and metadata.
        const movedTabGroups = destGroup.model.getTabGroups();
        expect(movedTabGroups).toHaveLength(1);
        const moved = movedTabGroups[0];
        expect(moved.label).toBe('Feature');
        expect(moved.color).toBe('blue');
        expect(moved.collapsed).toBe(true);
        expect(moved.componentParams).toEqual({ foo: 'bar' });
        expect([...moved.panelIds]).toEqual(['panel1', 'panel2']);

        dockview.dispose();
    });

    // Companion to the above: confirm the active panel stays correct
    // when the source contains a collapsed tab group + an ungrouped
    // panel that is the active one.
    test('moveGroup to center preserves active panel across collapsed tab group merge', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });
        dockview.addPanel({ id: 'panel3', component: 'default' });

        const panel3 = dockview.getGroupPanel('panel3')!;
        const sourceGroup = panel3.group;

        // Collapsed tab group on panel1 + panel2; panel3 is ungrouped
        // and is the active panel (since the only other panels are
        // inside a collapsed group).
        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'Hidden',
            color: 'red',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel2');
        tabGroup.collapse();

        // panel3 is the active panel; collapsing the group above
        // redirects active away from the collapsed-group panels.
        expect(sourceGroup.model.activePanel?.id).toBe('panel3');

        // Spin off destination group.
        dockview.addPanel({
            id: 'panel4',
            component: 'default',
            position: { direction: 'right' },
        });
        const panel4 = dockview.getGroupPanel('panel4')!;
        const destGroup = panel4.group;

        // Drag entire source onto destGroup's center.
        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id },
            to: { group: destGroup, position: 'center' },
        });

        // Active panel should still be panel3.
        expect(destGroup.model.activePanel?.id).toBe('panel3');

        // Tab group recreated and still collapsed.
        const tgs = destGroup.model.getTabGroups();
        expect(tgs).toHaveLength(1);
        expect(tgs[0].collapsed).toBe(true);
        expect([...tgs[0].panelIds]).toEqual(['panel1', 'panel2']);

        dockview.dispose();
    });

    // Regression test for #1242: dropping a tab group at the edge of its
    // own (and only) source group when the tab group contains all of the
    // source group's panels must split the layout and leave no orphan
    // empty group behind.
    test('moveGroupOrPanel with tabGroupId to extremity of own group when tabgroup contains all panels removes empty source', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const sourceGroup = panel1.group;

        // Tab group spans every panel in the source group.
        const tabGroup = sourceGroup.model.createTabGroup({
            label: 'All',
            color: 'red',
        });
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(tabGroup.id, 'panel2');

        dockview.moveGroupOrPanel({
            from: {
                groupId: sourceGroup.id,
                tabGroupId: tabGroup.id,
            },
            to: { group: sourceGroup, position: 'right' },
        });

        // Source group should be removed (it became empty); only the new
        // group at the right contains the panels.
        expect(dockview.groups).toHaveLength(1);
        const newGroup = panel1.group;
        expect(newGroup).not.toBe(sourceGroup);
        expect(panel2.group).toBe(newGroup);
        expect(newGroup.model.size).toBe(2);

        const newTabGroups = newGroup.model.getTabGroups();
        expect(newTabGroups).toHaveLength(1);
        expect(newTabGroups[0].label).toBe('All');
        expect(newTabGroups[0].color).toBe('red');

        dockview.dispose();
    });

    // Regression test for #1254. After a cross-group tab-group chip
    // drag, the chip element is detached from the DOM (the source tab
    // group becomes empty, so `render` removes it).
    // `dragend` therefore can't bubble to `_tabsList`, which historically
    // left the `panelTransfer` singleton populated with the chip drag's
    // payload (including `tabGroupId`).
    //
    // In the current architecture this is also our smoke test for the
    // manager-owned chip-drag wiring: the `TabGroupManager`'s
    // `html5Backend.createDragSource(chip.element, ...)` `getData`
    // callback is what sets `panelTransfer` on chip dragstart, and the
    // synchronous-clear `dragend` listener attached directly to the chip
    // element (`tabGroups.ts:syncClearOnDragEnd`) is what clears it for
    // the detach-then-dragend path exercised below.
    test('cross-group chip drag clears panelTransfer when the chip detaches (#1254)', async () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });
        dockview.layout(1000, 1000);

        for (let i = 1; i <= 4; i++) {
            dockview.addPanel({ id: `panel${i}`, component: 'default' });
        }

        const sourceGroup = dockview.getGroupPanel('panel1')!.group;
        // panel4 ungrouped so source survives the move; panels 1-3 are
        // the tab group that will move out cross-group.
        const monitoring = sourceGroup.model.createTabGroup({
            label: 'Monitoring',
            color: 'purple',
        });
        sourceGroup.model.addPanelToTabGroup(monitoring.id, 'panel1');
        sourceGroup.model.addPanelToTabGroup(monitoring.id, 'panel2');
        sourceGroup.model.addPanelToTabGroup(monitoring.id, 'panel3');

        dockview.addPanel({
            id: 'sibling',
            component: 'default',
            position: { direction: 'right' },
        });
        const siblingGroup = dockview.getGroupPanel('sibling')!.group;

        // Chip is rendered on a microtask.
        await Promise.resolve();

        const chip = sourceGroup.element.querySelector(
            '.dv-tab-group-chip'
        ) as HTMLElement;
        expect(chip).toBeTruthy();

        // Real chip drag: dragstart populates panelTransfer with the
        // chip payload (tabGroupId set).
        fireEvent.dragStart(chip);
        expect(getPanelData()?.tabGroupId).toBe(monitoring.id);

        // The drop resolves via moveGroupOrPanel, the same path the
        // real drag flow ends up calling. This detaches the chip from
        // the DOM (source tab group becomes empty).
        dockview.moveGroupOrPanel({
            from: { groupId: sourceGroup.id, tabGroupId: monitoring.id },
            to: { group: siblingGroup, position: 'right' },
        });
        expect(chip.isConnected).toBe(false);

        // dragend fires on the (now-detached) chip element.
        fireEvent.dragEnd(chip);

        // Without the fix, panelTransfer keeps the chip-drag payload
        // (with tabGroupId) and any subsequent dragover/canDisplayOverlay
        // call that reads it before the next dragstart's setData runs
        // would see stale data, including a stale tabGroupId pointing
        // at a tab group that has just been recreated under a new id.
        expect(getPanelData()).toBeUndefined();

        dockview.dispose();
    });

    // Regression tests for #1410. A within-group tab-group move disposes the
    // dragged chip's drag sources (`disposeChipDrag`) so the transfer
    // singleton is cleared synchronously — but, unlike a cross-group move,
    // the chip element itself survives the reorder. If the sources aren't
    // re-armed by the following `updateTabGroups()`, the chip keeps
    // `draggable=true` and fires a native `dragstart`, but no longer sets a
    // transfer payload — leaving the group undraggable after its first move.
    //
    // `setupTwoTabGroups` builds one group holding two tab groups (Feature +
    // Monitoring), so relocating one is a within-group reorder, and returns
    // the handles the tests drive the real commit path with.
    async function setupTwoTabGroups(tabAnimation?: 'smooth' | 'default') {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
            ...(tabAnimation
                ? {
                      theme: {
                          name: 'test',
                          className: 'test',
                          tabAnimation,
                      } as any,
                  }
                : {}),
        });
        dockview.layout(1000, 1000);

        for (let i = 1; i <= 4; i++) {
            dockview.addPanel({ id: `panel${i}`, component: 'default' });
        }

        const group = dockview.getGroupPanel('panel1')!.group;
        const feature = group.model.createTabGroup({
            label: 'Feature',
            color: 'blue',
        });
        group.model.addPanelToTabGroup(feature.id, 'panel1');
        group.model.addPanelToTabGroup(feature.id, 'panel2');
        const monitoring = group.model.createTabGroup({
            label: 'Monitoring',
            color: 'purple',
        });
        group.model.addPanelToTabGroup(monitoring.id, 'panel3');
        group.model.addPanelToTabGroup(monitoring.id, 'panel4');

        // Chips are rendered on a microtask.
        await Promise.resolve();

        const tabs = (group.model.header as any).tabs;
        const manager = tabs._tabGroupManager;
        const featureChip = group.element.querySelector(
            '.dv-tab-group-chip'
        ) as HTMLElement;
        expect(featureChip).toBeTruthy();

        return {
            dockview,
            group,
            feature,
            monitoring,
            tabs,
            manager,
            featureChip,
        };
    }

    test('within-group chip stays draggable across repeated moves (#1410)', async () => {
        const { dockview, group, feature, tabs, manager, featureChip } =
            await setupTwoTabGroups();

        // A committed group move disposes the chip's drag sources, so its
        // entry is left without live sources until `update()` re-arms them.
        const dragSourcesArmed = () => {
            const entry = manager._chipRenderers.get(feature.id);
            return !!entry?.html5DragSource && !!entry?.pointerDragSource;
        };

        // Two consecutive within-group moves, driving the real production
        // commit path (`Tabs._commitGroupMove` → `disposeChipDrag` +
        // `moveTabGroup` → `updateTabGroups()`), asserting the chip remains
        // draggable each time. Before the fix only the first move worked.
        for (let move = 0; move < 2; move++) {
            fireEvent.dragStart(featureChip);
            expect(getPanelData()?.tabGroupId).toBe(feature.id);
            fireEvent.dragEnd(featureChip);

            tabs._commitGroupMove(feature.id, group.model.panels.length);

            // The same chip element survives (repositioned, not recreated)
            // and both backends are re-armed.
            expect(group.element.contains(featureChip)).toBe(true);
            expect(dragSourcesArmed()).toBe(true);
        }

        // Final drag still works after the repeated moves.
        fireEvent.dragStart(featureChip);
        expect(getPanelData()?.tabGroupId).toBe(feature.id);
        fireEvent.dragEnd(featureChip);

        dockview.dispose();
    });

    test('within-group chip stays draggable after a move in smooth mode (#1410)', async () => {
        // Matches the reported example config (tabAnimation: 'smooth'), which
        // takes the FLIP branch of `_commitGroupMove`.
        const { dockview, group, feature, tabs, featureChip } =
            await setupTwoTabGroups('smooth');

        fireEvent.dragStart(featureChip);
        expect(getPanelData()?.tabGroupId).toBe(feature.id);
        fireEvent.dragEnd(featureChip);

        tabs._commitGroupMove(feature.id, group.model.panels.length);

        expect(group.element.contains(featureChip)).toBe(true);

        // Second drag must still populate the transfer payload.
        fireEvent.dragStart(featureChip);
        expect(getPanelData()?.tabGroupId).toBe(feature.id);
        fireEvent.dragEnd(featureChip);

        dockview.dispose();
    });

    test('remove group', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel4',
            component: 'default',
        });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const group1 = panel1.group;

        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel1' },
            to: { group: group1, position: 'right' },
        });
        const group2 = panel1.group;
        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel3' },
            to: { group: group2, position: 'center' },
        });

        expect(dockview.size).toBe(2);
        expect(dockview.totalPanels).toBe(4);
        expect(panel1.group.model.size).toBe(2);
        expect(panel2.group.model.size).toBe(2);

        dockview.removeGroup(panel1.group);

        expect(dockview.size).toBe(1);
        expect(dockview.totalPanels).toBe(2);

        dockview.removeGroup(panel2.group);

        expect(dockview.size).toBe(0);
        expect(dockview.totalPanels).toBe(0);
    });

    test('active panel', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel4',
            component: 'default',
        });

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        const panel3 = dockview.getGroupPanel('panel3')!;
        const panel4 = dockview.getGroupPanel('panel4')!;

        expect(panel1.api.isActive).toBeFalsy();
        expect(panel2.api.isActive).toBeFalsy();
        expect(panel3.api.isActive).toBeFalsy();
        expect(panel4.api.isActive).toBeTruthy();

        panel1.api.setActive();

        expect(panel1.api.isActive).toBeTruthy();
        expect(panel2.api.isActive).toBeFalsy();
        expect(panel3.api.isActive).toBeFalsy();
        expect(panel4.api.isActive).toBeFalsy();

        panel2.api.setActive();

        expect(panel1.api.isActive).toBeFalsy();
        expect(panel2.api.isActive).toBeTruthy();
        expect(panel3.api.isActive).toBeFalsy();
        expect(panel4.api.isActive).toBeFalsy();

        const group1 = panel1.group;

        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel1' },
            to: { group: group1, position: 'right' },
        });
        const group2 = panel1.group;
        dockview.moveGroupOrPanel({
            from: { groupId: group1.id, panelId: 'panel3' },
            to: { group: group2, position: 'center' },
        });

        expect(dockview.size).toBe(2);
        expect(panel1.group).toBe(panel3.group);
        expect(panel2.group).toBe(panel4.group);
        expect(panel1.group).not.toBe(panel2.group);

        expect(panel1.api.isActive).toBeFalsy();
        expect(panel2.api.isActive).toBeFalsy();
        expect(panel3.api.isActive).toBeTruthy();
        expect(panel4.api.isActive).toBeFalsy();

        panel1.api.setActive();
        expect(panel1.api.isActive).toBeTruthy();
        expect(panel2.api.isActive).toBeFalsy();
        expect(panel3.api.isActive).toBeFalsy();
        expect(panel4.api.isActive).toBeFalsy();

        panel2.api.setActive();
        expect(panel1.api.isActive).toBeFalsy();
        expect(panel2.api.isActive).toBeTruthy();
        expect(panel3.api.isActive).toBeFalsy();
        expect(panel4.api.isActive).toBeFalsy();

        panel3.api.setActive();
        expect(panel1.api.isActive).toBeFalsy();
        expect(panel2.api.isActive).toBeFalsy();
        expect(panel3.api.isActive).toBeTruthy();
        expect(panel4.api.isActive).toBeFalsy();

        panel4.api.setActive();
        expect(panel1.api.isActive).toBeFalsy();
        expect(panel2.api.isActive).toBeFalsy();
        expect(panel3.api.isActive).toBeFalsy();
        expect(panel4.api.isActive).toBeTruthy();
    });

    test('add a panel and move to a new group', async () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        expect(dockview.size).toBe(1);
        expect(dockview.totalPanels).toBe(2);

        const panel1 = dockview.getGroupPanel('panel1')!;
        const panel2 = dockview.getGroupPanel('panel2')!;
        expect(panel1.group).toBe(panel2.group);

        const group = panel1.group;

        expect(group.model.size).toBe(2);
        expect(group.model.containsPanel(panel1)).toBeTruthy();
        expect(group.model.containsPanel(panel2)).toBeTruthy();
        expect(group.model.activePanel).toBe(panel2);

        expect(group.model.indexOf(panel1)).toBe(0);
        expect(group.model.indexOf(panel2)).toBe(1);

        dockview.moveGroupOrPanel({
            from: { groupId: group.id, panelId: 'panel1' },
            to: { group, position: 'right' },
        });

        expect(dockview.size).toBe(2);
        expect(dockview.totalPanels).toBe(2);

        expect(panel1.group).not.toBe(panel2.group);
        expect(panel1.group.model.size).toBe(1);
        expect(panel2.group.model.size).toBe(1);
        expect(panel1.group.model.containsPanel(panel1)).toBeTruthy();
        expect(panel2.group.model.containsPanel(panel2)).toBeTruthy();
        expect(panel1.group.model.activePanel).toBe(panel1);
        expect(panel2.group.model.activePanel).toBe(panel2);

        await panel1.api.close();

        expect(dockview.size).toBe(1);
        expect(dockview.totalPanels).toBe(1);

        await panel2.api.close();

        expect(dockview.size).toBe(0);
        expect(dockview.totalPanels).toBe(0);
    });

    test('panel content added to content-container css check', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        let viewQuery = container.querySelectorAll(
            '.dv-branch-node > .dv-split-view-container > .dv-view-container > .dv-view'
        );

        expect(viewQuery).toHaveLength(1);

        viewQuery = container.querySelectorAll(
            '.dv-branch-node > .dv-split-view-container > .dv-view-container > .dv-view:nth-child(1) >.dv-groupview > .dv-content-container > .testpanel-panel2'
        );

        expect(viewQuery).toHaveLength(1);

        const group = dockview.getGroupPanel('panel1')!.group;
        dockview.moveGroupOrPanel({
            from: { groupId: group.id, panelId: 'panel1' },
            to: { group, position: 'right' },
        });

        viewQuery = container.querySelectorAll(
            '.dv-branch-node > .dv-split-view-container > .dv-view-container > .dv-view'
        );

        expect(viewQuery).toHaveLength(2);

        viewQuery = container.querySelectorAll(
            '.dv-branch-node > .dv-split-view-container > .dv-view-container > .dv-view:nth-child(1) >.dv-groupview > .dv-content-container > .testpanel-panel2'
        );

        expect(viewQuery).toHaveLength(1);

        viewQuery = container.querySelectorAll(
            '.dv-branch-node > .dv-split-view-container > .dv-view-container > .dv-view:nth-child(2) >.dv-groupview > .dv-content-container > .testpanel-panel1'
        );

        expect(viewQuery).toHaveLength(1);
    });

    describe('panels leaving a group', () => {
        /** Ids of the given panels each time one reports it is shown. */
        const recordShown = (
            dockview: DockviewComponent,
            ids: string[]
        ): string[] => {
            const shown: string[] = [];
            for (const id of ids) {
                dockview
                    .getGroupPanel(id)
                    ?.api.onDidVisibilityChange(
                        (e) => e.isVisible && shown.push(id)
                    );
            }
            return shown;
        };

        const createDock = (): DockviewComponent => {
            const dockview = new DockviewComponent(container, {
                createComponent: (options) => {
                    if (options.name === 'broken') {
                        throw new Error('broken');
                    }
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            dockview.layout(1000, 1000);
            return dockview;
        };

        /** Panels `ids` in one group, the first active. */
        const addTabs = (
            dockview: DockviewComponent,
            ids: string[],
            position?: AddPanelOptions['position']
        ): void => {
            for (const id of ids) {
                dockview.addPanel({
                    id,
                    component: 'default',
                    inactive: id !== ids[0],
                    position:
                        id === ids[0] ? position : { referencePanel: ids[0] },
                });
            }
        };

        test('closing all groups shows none of their hidden panels', () => {
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            const shown = recordShown(dockview, ['b', 'c']);

            dockview.closeAllGroups();

            expect(dockview.panels).toEqual([]);
            expect(shown).toEqual([]);
            dockview.dispose();
        });

        test('a popout restore cut short shows none of its hidden panels', () => {
            window.open = () => setupMockWindow();
            const dockview = createDock();
            const panelState = (id: string) => ({
                id,
                contentComponent: 'default',
            });
            const shown: string[] = [];
            dockview.onDidAddPanel((panel) =>
                panel.api.onDidVisibilityChange(
                    (e) =>
                        e.isVisible && panel.id !== 'a' && shown.push(panel.id)
                )
            );

            dockview.fromJSON({
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: { views: [], id: 'g1' },
                                visible: false,
                            },
                        ],
                    },
                    orientation: Orientation.VERTICAL,
                    width: 1000,
                    height: 1000,
                },
                panels: {
                    a: panelState('a'),
                    b: panelState('b'),
                    c: panelState('c'),
                },
                popoutGroups: [
                    {
                        data: {
                            views: ['a', 'b', 'c'],
                            activeView: 'a',
                            id: 'g2',
                        },
                        gridReferenceGroup: 'g1',
                        position: { top: 0, left: 0, width: 100, height: 100 },
                    },
                ],
            });
            dockview.clear();

            expect(dockview.panels).toEqual([]);
            expect(shown).toEqual([]);
            dockview.dispose();
        });

        test('removing an edge group shows none of its hidden panels', () => {
            const dockview = createDock();
            dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
            addTabs(dockview, ['x', 'y', 'z'], { referenceGroup: 'edge' });
            const shown = recordShown(dockview, ['y', 'z']);

            dockview.removeEdgeGroup('left');

            expect(dockview.panels).toEqual([]);
            expect(shown).toEqual([]);
            dockview.dispose();
        });

        test('a fromJSON that fails shows none of the hidden panels it built', () => {
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'default',
                position: { direction: 'right' },
            });
            const json = dockview.toJSON();
            json.panels.d.contentComponent = 'broken';
            dockview.clear();
            const shown: string[] = [];
            dockview.onDidAddPanel((panel) =>
                panel.api.onDidVisibilityChange(
                    (e) => e.isVisible && shown.push(panel.id)
                )
            );

            expect(() => dockview.fromJSON(json)).toThrow('broken');

            expect(shown.filter((id) => id !== 'a')).toEqual([]);
            dockview.dispose();
        });

        test('an addPanel that fails discards the panel it built', () => {
            const dockview = createDock();
            const discard = jest.spyOn(dockview, 'discardPanel');

            expect(() =>
                dockview.addPanel({
                    id: 'x',
                    component: 'broken',
                    renderer: 'always',
                })
            ).toThrow('broken');

            expect(discard.mock.calls.map(([panel]) => panel.id)).toEqual([
                'x',
            ]);
            expect(dockview.panels).toEqual([]);
            dockview.dispose();
        });

        test('a fromJSON that fails discards the edge panels it built', () => {
            const dockview = createDock();
            dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
            addTabs(dockview, ['x', 'y'], { referenceGroup: 'edge' });
            const json = dockview.toJSON();
            json.panels.y.renderer = 'always';
            json.panels.y.contentComponent = 'broken';
            dockview.clear();
            const discard = jest.spyOn(dockview, 'discardPanel');

            expect(() => dockview.fromJSON(json)).toThrow('broken');

            expect(discard.mock.calls.map(([panel]) => panel.id)).toEqual([
                'y',
                'x',
            ]);
            dockview.dispose();
        });

        test('moving a tab group shows none of its hidden members', () => {
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'default',
                position: { direction: 'right' },
            });
            const source = dockview.getGroupPanel('a')?.group;
            const target = dockview.getGroupPanel('d')?.group;
            if (!source || !target) {
                throw new Error('groups missing');
            }
            const tabGroup = dockview.api.createTabGroup({
                groupId: source.id,
            });
            for (const panelId of ['a', 'b', 'c']) {
                dockview.api.addPanelToTabGroup({
                    groupId: source.id,
                    tabGroupId: tabGroup.id,
                    panelId,
                });
            }
            const shown = recordShown(dockview, ['b', 'c']);

            dockview.moveGroupOrPanel({
                from: { groupId: source.id, tabGroupId: tabGroup.id },
                to: { group: target, position: 'center' },
            });

            expect(target.panels.map((p) => p.id)).toEqual([
                'd',
                'a',
                'b',
                'c',
            ]);
            expect(shown).toEqual([]);
            dockview.dispose();
        });

        test('a blocked popout shows none of the hidden panels it returns', async () => {
            window.open = () => null;
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'default',
                position: { direction: 'right' },
            });
            const a = dockview.getGroupPanel('a');
            if (!a) {
                throw new Error('no panel a');
            }
            const events: string[] = [];
            for (const id of ['a', 'b', 'c']) {
                dockview
                    .getGroupPanel(id)
                    ?.api.onDidVisibilityChange((e) =>
                        events.push(`${id}:${e.isVisible}`)
                    );
            }

            await dockview.addPopoutGroup(a.group);

            expect(a.api.location.type).toBe('grid');
            expect(events).toEqual([]);
            dockview.dispose();
        });

        test('floating a popped out group keeps its active panel shown', async () => {
            window.open = () => setupMockWindow();
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'default',
                position: { direction: 'right' },
            });
            const a = dockview.getGroupPanel('a');
            if (!a) {
                throw new Error('no panel a');
            }
            await dockview.addPopoutGroup(a.group);
            const events: string[] = [];
            for (const id of ['a', 'b', 'c']) {
                dockview
                    .getGroupPanel(id)
                    ?.api.onDidVisibilityChange((e) =>
                        events.push(`${id}:${e.isVisible}`)
                    );
            }

            dockview.addFloatingGroup(a.group);

            expect(a.api.location.type).toBe('floating');
            expect(a.api.isVisible).toBe(true);
            expect(events).toEqual([]);
            dockview.dispose();
        });

        test('floating a popped out group lays its grid siblings out once', async () => {
            window.open = () => setupMockWindow();
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'default',
                position: { direction: 'right' },
            });
            dockview.addPanel({
                id: 'e',
                component: 'default',
                position: { direction: 'right' },
            });
            const a = dockview.getGroupPanel('a');
            const d = dockview.getGroupPanel('d');
            if (!a || !d) {
                throw new Error('panels missing');
            }
            await dockview.addPopoutGroup(a.group);
            const e = dockview.getGroupPanel('e');
            if (!e) {
                throw new Error('no panel e');
            }
            const before = [d.group.width, e.group.width];
            const widths: number[][] = [[], []];
            [d, e].forEach((panel, i) =>
                panel.group.api.onDidDimensionsChange((event) =>
                    widths[i].push(event.width)
                )
            );

            dockview.addFloatingGroup(a.group);

            expect(a.api.location.type).toBe('floating');
            // each sibling is laid out at its old width or its new one only
            [d, e].forEach((panel, i) => {
                expect(
                    widths[i].filter(
                        (w) => w !== before[i] && w !== panel.group.width
                    )
                ).toEqual([]);
            });
            expect(d.group.width).toBe(500);
            dockview.dispose();
        });

        test('clearing shows none of the hidden panels', () => {
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
            addTabs(dockview, ['x', 'y', 'z'], { referenceGroup: 'edge' });
            const shown = recordShown(dockview, ['b', 'c', 'y', 'z']);

            dockview.clear();

            expect(shown).toEqual([]);
            dockview.dispose();
        });

        test('popping a group out and back shows no hidden panel and hides no shown one', async () => {
            window.open = () => setupMockWindow();
            const dockview = createDock();
            addTabs(dockview, ['a', 'b', 'c']);
            dockview.addPanel({
                id: 'other',
                component: 'default',
                position: { direction: 'right' },
            });
            const a = dockview.getGroupPanel('a');
            if (!a) {
                throw new Error('no panel a');
            }
            const events: string[] = [];
            for (const id of ['a', 'b', 'c']) {
                dockview
                    .getGroupPanel(id)
                    ?.api.onDidVisibilityChange((e) =>
                        events.push(`${id}:${e.isVisible}`)
                    );
            }

            await dockview.addPopoutGroup(a.group);
            expect(events).toEqual([]);

            dockview.getPopouts()[0].window.close();
            expect(a.api.location.type).toBe('grid');
            expect(events).toEqual([]);
            dockview.dispose();
        });
    });

    describe('serialization', () => {
        test.each([
            'onlyWhenVisible',
            'always',
        ] as const)('reuseExistingPanels never shows a hidden %s panel', (renderer) => {
            const dockview = new DockviewComponent(container, {
                createComponent: (options) =>
                    new PanelContentPartTest(options.id, options.name),
                defaultRenderer: renderer,
            });
            dockview.layout(1000, 1000);
            for (const id of ['a', 'b', 'c']) {
                dockview.addPanel({
                    id,
                    component: 'default',
                    inactive: id !== 'a',
                });
            }
            const shown: string[] = [];
            for (const id of ['b', 'c']) {
                dockview
                    .getGroupPanel(id)
                    ?.api.onDidVisibilityChange(
                        (e) => e.isVisible && shown.push(id)
                    );
            }

            dockview.fromJSON(dockview.toJSON(), { reuseExistingPanels: true });

            expect(shown).toEqual([]);
            expect(dockview.getGroupPanel('a')?.api.isVisible).toBe(true);
            dockview.dispose();
        });

        test('reuseExistingPanels shows no panel the layout drops', () => {
            const dockview = new DockviewComponent(container, {
                createComponent: (options) =>
                    new PanelContentPartTest(options.id, options.name),
            });
            dockview.layout(1000, 1000);
            dockview.addPanel({ id: 'a', component: 'default' });
            const json = dockview.toJSON();
            const b = dockview.addPanel({
                id: 'b',
                component: 'default',
                inactive: true,
            });
            const shown: boolean[] = [];
            b.api.onDidVisibilityChange((e) => shown.push(e.isVisible));
            const removed: string[] = [];
            dockview.onDidRemovePanel((panel) => removed.push(panel.id));

            dockview.fromJSON(json, { reuseExistingPanels: true });

            expect(shown).toEqual([]);
            expect(removed).toEqual(['b']);
            expect(dockview.panels.map((panel) => panel.id)).toEqual(['a']);
            dockview.dispose();
        });

        test('reuseExistingPanels replaces panel params rather than merging', () => {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
                params: { a: 1, b: 2 },
            });

            const state = dockview.toJSON();
            // the saved state drops `b`, keeping only `a`
            (state.panels['panel1'] as any).params = { a: 9 };

            dockview.fromJSON(state, { reuseExistingPanels: true });

            // reuse must restore exactly the saved params (no stale `b: 2`),
            // matching the non-reuse deserialization path
            expect(dockview.getGroupPanel('panel1')!.params).toEqual({ a: 9 });

            dockview.dispose();
        });

        /**
         * Identify the staging groups a `reuseExistingPanels` restore creates.
         * They are all created before the layout `clear()`, so that boundary
         * names them exactly — unlike "absent from `dockview.groups`", which
         * also matches ordinary groups observed mid-`clear()`.
         *
         * Pass `onClear` to make the clear phase fail instead of running.
         */
        const trackStagingGroups = (
            onClear?: () => void,
            onCreateStagingGroup?: (index: number) => void
        ) => {
            const stagingGroupIds = new Set<string>();
            let cleared = false;
            let stagingGroupIndex = 0;

            const originalClear = dockview.clear.bind(dockview);
            const clearSpy = jest
                .spyOn(dockview, 'clear')
                .mockImplementation(() => {
                    cleared = true;
                    return (onClear ?? originalClear)();
                });

            const originalCreateGroup = dockview.createGroup.bind(dockview);
            const createGroupSpy = jest
                .spyOn(dockview, 'createGroup')
                .mockImplementation((options) => {
                    if (!cleared) {
                        // Fires *before* the group exists, so throwing here
                        // models `createGroup()` itself failing rather than a
                        // half-built group being handed back.
                        onCreateStagingGroup?.(stagingGroupIndex++);
                    }
                    const group = originalCreateGroup(options);
                    if (!cleared) {
                        stagingGroupIds.add(group.api.id);
                    }
                    return group;
                });

            return {
                stagingGroupIds,
                restore: () => {
                    clearSpy.mockRestore();
                    createGroupSpy.mockRestore();
                },
            };
        };

        /** Record every `DockviewGroupPanel.dispose()` by group id. */
        const trackGroupDisposals = (
            onDispose?: (group: DockviewGroupPanel) => void
        ) => {
            const disposed = new Set<string>();
            // Call counts, not just membership: a staging group torn down twice
            // would re-enter consumer `dispose()` for a group whose resources
            // are already gone.
            const disposeCounts = new Map<string, number>();
            const originalDispose = DockviewGroupPanel.prototype.dispose;
            const disposeSpy = jest
                .spyOn(DockviewGroupPanel.prototype, 'dispose')
                .mockImplementation(function (this: DockviewGroupPanel) {
                    disposed.add(this.api.id);
                    disposeCounts.set(
                        this.api.id,
                        (disposeCounts.get(this.api.id) ?? 0) + 1
                    );
                    const result = originalDispose.call(this);
                    onDispose?.(this);
                    return result;
                });

            return {
                disposed,
                disposeCounts,
                restore: () => disposeSpy.mockRestore(),
            };
        };

        /** Two visible `always` panels => two individual staging groups. */
        const addTwoAlwaysRenderedPanels = () => {
            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });
        };

        test('reuseExistingPanels reports no staging group as the active group', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });

            const reported: (DockviewGroupPanel | undefined)[] = [];
            const disposable = dockview.onDidActiveGroupChange((group) =>
                reported.push(group)
            );
            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });
            disposable.dispose();

            for (const group of reported) {
                if (group) {
                    expect(dockview.groups).toContain(group);
                }
            }
        });

        test('reuseExistingPanels disposes the staging groups it creates', () => {
            // The staging groups are removed from `_groups` so the layout clear
            // skips them, which also means nothing else will ever tear them
            // down. Left undisposed each one leaks a ResizeObserver, an
            // `onDidOptionsChange` subscription held by this component's
            // emitter and a watermark — once per reused always-rendered panel.
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });

            const staging = trackStagingGroups();
            const disposals = trackGroupDisposals();

            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });

            staging.restore();
            disposals.restore();

            // Two visible `always` panels => two individual staging groups.
            expect(staging.stagingGroupIds.size).toBeGreaterThanOrEqual(2);

            for (const id of staging.stagingGroupIds) {
                expect(disposals.disposed.has(id)).toBe(true);
            }
        });

        test('reuseExistingPanels does not dispose panels the restore leaves staged', () => {
            // Staging is driven by the ids in `data.panels`, but reclaiming is
            // driven by the group `views` that reference them. A panel whose
            // state is present while nothing references it is therefore staged
            // and never reclaimed, and is still inside its staging group when
            // the teardown runs — the case the teardown has to empty rather
            // than dispose through.
            //
            // (Edge panels used to land here too, before
            // `deserializeEdgeGroups` learned to reclaim; they are now
            // re-homed like any other panel.)
            dockview.layout(1000, 1000);

            dockview.addPanel({ id: 'panel1', component: 'default' });
            // Two panels, not one: the teardown empties the staging group by
            // iterating it, and a live-array walk would skip every other entry
            // — which only shows up with more than one staged panel.
            const orphaned = ['orphanA', 'orphanB'].map((id) =>
                dockview.addPanel({ id, component: 'default' })
            );

            const state = dockview.toJSON();
            // Keep their state in `panels` (so they are staged) but drop every
            // reference to them from the grid (so nothing reclaims them).
            const dropOrphans = (node: any) => {
                if (node.type === 'leaf') {
                    node.data.views = node.data.views.filter(
                        (view: string) => !view.startsWith('orphan')
                    );
                    if (node.data.activeView?.startsWith('orphan')) {
                        node.data.activeView = node.data.views[0];
                    }
                } else {
                    node.data.forEach(dropOrphans);
                }
            };
            dropOrphans(state.grid.root);

            const contents = orphaned.map(
                (panel) => panel.view.content as PanelContentPartTest
            );
            expect(contents.map((c) => c.isDisposed)).toEqual([false, false]);

            dockview.fromJSON(state, { reuseExistingPanels: true });

            // Both were genuinely staged — neither survives in the layout...
            for (const panel of orphaned) {
                expect(dockview.getGroupPanel(panel.id)).toBeUndefined();
            }
            // ...and the teardown emptied the group rather than disposing
            // through it, so neither renderer was torn down. Leaving them
            // undisposed is the known leak this deliberately trades for never
            // destroying a panel that is live under the same id.
            expect(contents.map((c) => c.isDisposed)).toEqual([false, false]);
        });

        test('reuseExistingPanels disposes the staging groups when the rebuild throws', () => {
            // Staging runs before the deserialization `try`, so a throw from
            // the staging moves or from `clear()` used to escape with the
            // staging groups already created and unreclaimed.
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });

            const boom = new Error('clear failed');
            const staging = trackStagingGroups(() => {
                throw boom;
            });
            const disposals = trackGroupDisposals();

            const state = dockview.toJSON();
            expect(() =>
                dockview.fromJSON(state, { reuseExistingPanels: true })
            ).toThrow(boom);

            staging.restore();
            disposals.restore();

            expect(staging.stagingGroupIds.size).toBeGreaterThanOrEqual(2);

            for (const id of staging.stagingGroupIds) {
                expect(disposals.disposed.has(id)).toBe(true);
            }
        });

        test('a throwing staging-group dispose does not abort the rest of the teardown', () => {
            // `dispose()` reaches consumer `IContentRenderer.dispose()`. One
            // throwing renderer must not strand the remaining staging groups,
            // nor replace the caller's own error.
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });

            const staging = trackStagingGroups();

            let thrownOnce = false;
            const disposals = trackGroupDisposals((group) => {
                if (!thrownOnce && staging.stagingGroupIds.has(group.api.id)) {
                    thrownOnce = true;
                    throw new Error('renderer teardown failed');
                }
            });

            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => {
                    /* silence the expected teardown warning */
                });

            // The restore itself still succeeds.
            expect(() =>
                dockview.fromJSON(dockview.toJSON(), {
                    reuseExistingPanels: true,
                })
            ).not.toThrow();

            staging.restore();
            disposals.restore();
            consoleError.mockRestore();

            expect(thrownOnce).toBe(true);

            // Every staging group was still attempted, not just those before
            // the one that threw.
            expect(staging.stagingGroupIds.size).toBeGreaterThanOrEqual(2);
            for (const id of staging.stagingGroupIds) {
                expect(disposals.disposed.has(id)).toBe(true);
            }
        });

        test('reuseExistingPanels disposes the staging groups built before one fails to be created', () => {
            // `createGroup()` runs consumer code of its own — `initialize()`
            // mounts the watermark through `createWatermarkComponent()` — so
            // the n-th staging group can fail after n-1 are already built. The
            // creation loop therefore has to sit inside the same guard as the
            // staging moves and the clear; outside it, those n-1 escape
            // unreclaimed.
            dockview.layout(1000, 1000);
            addTwoAlwaysRenderedPanels();

            const boom = new Error('watermark failed');
            const staging = trackStagingGroups(undefined, (index) => {
                if (index === 1) {
                    throw boom;
                }
            });
            const disposals = trackGroupDisposals();

            expect(() =>
                dockview.fromJSON(dockview.toJSON(), {
                    reuseExistingPanels: true,
                })
            ).toThrow(boom);

            staging.restore();
            disposals.restore();

            // The second creation threw, so only the first group exists...
            expect(staging.stagingGroupIds.size).toBe(1);
            // ...and it must still have been reclaimed, exactly once.
            for (const id of staging.stagingGroupIds) {
                expect(disposals.disposeCounts.get(id)).toBe(1);
            }
        });

        test('reuseExistingPanels disposes the staging groups when deserialization throws', () => {
            // Staging and the clear succeed here, so the teardown runs through
            // the deserialization `try`'s `finally` rather than the staging
            // `catch` — the other of the two paths that reclaim these groups.
            dockview.layout(1000, 1000);
            addTwoAlwaysRenderedPanels();

            const state = dockview.toJSON();
            // A non-string group id makes `createGroupFromSerializedState`
            // throw, after staging has already moved both panels aside.
            (state.grid.root as any).data[0].data.id = 42;

            const staging = trackStagingGroups();
            const disposals = trackGroupDisposals();
            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => {
                    /* silence the expected deserialization warning */
                });

            expect(() =>
                dockview.fromJSON(state, { reuseExistingPanels: true })
            ).toThrow('dockview: group id must be of type string');

            staging.restore();
            disposals.restore();
            consoleError.mockRestore();

            expect(staging.stagingGroupIds.size).toBeGreaterThanOrEqual(2);
            for (const id of staging.stagingGroupIds) {
                expect(disposals.disposeCounts.get(id)).toBe(1);
            }
        });

        test('reuseExistingPanels removes and disposes the panels a failed restore leaves staged', () => {
            dockview.layout(1000, 1000);
            addTwoAlwaysRenderedPanels();
            const contents = dockview.panels.map(
                (panel) => panel.view.content as PanelContentPartTest
            );

            const state = dockview.toJSON();
            (state.grid.root as any).data[0].data.id = 42;
            const removed: string[] = [];
            dockview.onDidRemovePanel((panel) => removed.push(panel.id));
            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => {
                    /* silence the expected deserialization warning */
                });

            expect(() =>
                dockview.fromJSON(state, { reuseExistingPanels: true })
            ).toThrow('dockview: group id must be of type string');
            consoleError.mockRestore();

            expect(removed.sort()).toEqual(['panel1', 'panel2']);
            expect(contents.map((c) => c.isDisposed)).toEqual([true, true]);
        });

        test('reuseExistingPanels tears each staging group down exactly once', () => {
            // The teardown drains its disposable list, so no staging group is
            // reclaimed twice and none is left behind on the success path.
            dockview.layout(1000, 1000);
            addTwoAlwaysRenderedPanels();

            const staging = trackStagingGroups();
            const disposals = trackGroupDisposals();

            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });

            staging.restore();
            disposals.restore();

            expect(staging.stagingGroupIds.size).toBeGreaterThanOrEqual(2);
            for (const id of staging.stagingGroupIds) {
                expect(disposals.disposeCounts.get(id)).toBe(1);
            }
            // No staging group survives the restore.
            for (const group of dockview.groups) {
                expect(staging.stagingGroupIds.has(group.api.id)).toBe(false);
            }
        });

        test('reuseExistingPanels reuses edge-group panels instead of rebuilding them', () => {
            // `deserializeEdgeGroups` used to call the deserializer
            // unconditionally, so `reuseExistingPanels` was honoured
            // everywhere except edge groups: the live panel stayed in its
            // staging group while a second panel was built under the same id.
            dockview.layout(1000, 1000);

            dockview.addPanel({ id: 'panel1', component: 'default' });
            dockview.addEdgeGroup('left', {
                id: 'edge-left',
                initialSize: 200,
            });
            const edgePanel = dockview.addPanel({
                id: 'edgePanel',
                component: 'default',
                position: {
                    referenceGroup: 'edge-left',
                    direction: 'within',
                },
            });
            const renderer = edgePanel.view.content as PanelContentPartTest;

            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });

            // The very same panel instance, not a replacement under its id.
            expect(dockview.getGroupPanel('edgePanel')).toBe(edgePanel);
            expect(edgePanel.view.content).toBe(renderer);
            expect(renderer.isDisposed).toBe(false);
            // ...and it is live in the restored edge group.
            expect(edgePanel.api.group.api.id).toBe('edge-left');
        });

        test('reuseExistingPanels does not orphan the renderer of a reused edge panel', () => {
            // The consequence of rebuilding rather than reclaiming: the
            // original panel is left owned by nobody. It is removed from its
            // staging group (so the teardown cannot dispose it — that would
            // destroy a live id) and never disposed by anything else, so the
            // consumer's renderer survives even the component's own dispose.
            dockview.layout(1000, 1000);

            const renderers: PanelContentPartTest[] = [];
            const component = new DockviewComponent(container, {
                createComponent(options) {
                    const renderer = new PanelContentPartTest(
                        options.id,
                        options.name
                    );
                    renderers.push(renderer);
                    return renderer;
                },
            });
            component.layout(1000, 1000);

            component.addPanel({ id: 'panel1', component: 'default' });
            component.addEdgeGroup('left', {
                id: 'edge-left',
                initialSize: 200,
            });
            component.addPanel({
                id: 'edgePanel',
                component: 'default',
                renderer: 'always',
                position: {
                    referenceGroup: 'edge-left',
                    direction: 'within',
                },
            });

            const before = renderers.length;

            component.fromJSON(component.toJSON(), {
                reuseExistingPanels: true,
            });

            // No second renderer built for an id that already had one.
            expect(renderers).toHaveLength(before);

            // The overlay is keyed by panel id, so a rebuilt panel would leave
            // the original's element parked alongside the replacement's.
            const overlay = component
                .getGroupPanel('edgePanel')!
                .view.content.element.closest(
                    '.dv-render-overlay'
                ) as HTMLElement;
            expect(overlay.childElementCount).toBe(1);

            component.dispose();

            // Every renderer is accounted for on teardown; none orphaned.
            expect(renderers.map((r) => r.isDisposed)).not.toContain(false);
        });

        test('reuseExistingPanels keeps always-rendered panels active while rebuilding', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });
            const activePanelIdsDuringClear: string[][] = [];
            const originalClear = dockview.clear.bind(dockview);
            jest.spyOn(dockview, 'clear').mockImplementationOnce(() => {
                activePanelIdsDuringClear.push(
                    [panel1, panel2]
                        .filter((panel) => panel.group.activePanel === panel)
                        .map((panel) => panel.id)
                );
                originalClear();
            });

            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });

            expect(activePanelIdsDuringClear).toEqual([['panel1', 'panel2']]);
            expect(dockview.getGroupPanel(panel1.id)).toBe(panel1);
            expect(dockview.getGroupPanel(panel2.id)).toBe(panel2);
        });

        test('reuseExistingPanels keeps always-rendered overlays visible while rebuilding', async () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'always',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: {
                    referencePanel: panel1,
                    direction: 'right',
                },
            });
            await exhaustMicrotaskQueue();
            await exhaustAnimationFrame();

            const overlays = [panel1, panel2].map(
                (panel) =>
                    panel.view.content.element.closest(
                        '.dv-render-overlay'
                    ) as HTMLElement
            );
            const visibilityAtNextFrame: string[][] = [];
            requestAnimationFrame(() => {
                visibilityAtNextFrame.push(
                    overlays.map((overlay) => overlay.style.visibility)
                );
            });

            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });

            expect(overlays.map((overlay) => overlay.style.visibility)).toEqual(
                ['', '']
            );
            await exhaustAnimationFrame();
            expect(visibilityAtNextFrame).toEqual([['', '']]);
        });

        test('reuseExistingPanels true', () => {
            const parts: PanelContentPartTest[] = [];

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            const part = new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                            parts.push(part);
                            return part;
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.addPanel({ id: 'panel1', component: 'default' });
            dockview.addPanel({ id: 'panel2', component: 'default' });
            dockview.addPanel({ id: 'panel7', component: 'default' });

            expect(parts).toHaveLength(3);

            expect(parts.map((part) => part.isDisposed)).toEqual([
                false,
                false,
                false,
            ]);

            dockview.fromJSON(
                {
                    activeGroup: 'group-1',
                    grid: {
                        root: {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['panel1'],
                                        id: 'group-1',
                                        activeView: 'panel1',
                                    },
                                    size: 500,
                                },
                                {
                                    type: 'branch',
                                    data: [
                                        {
                                            type: 'leaf',
                                            data: {
                                                views: ['panel2', 'panel3'],
                                                id: 'group-2',
                                            },
                                            size: 500,
                                        },
                                        {
                                            type: 'leaf',
                                            data: {
                                                views: ['panel4'],
                                                id: 'group-3',
                                            },
                                            size: 500,
                                        },
                                    ],
                                    size: 500,
                                },
                            ],
                            size: 1000,
                        },
                        height: 1000,
                        width: 1000,
                        orientation: Orientation.VERTICAL,
                    },
                    panels: {
                        panel1: {
                            id: 'panel1',
                            contentComponent: 'default',
                            tabComponent: 'tab-default',
                            title: 'panel1',
                        },
                        panel2: {
                            id: 'panel2',
                            contentComponent: 'default',
                            title: 'panel2',
                        },
                        panel3: {
                            id: 'panel3',
                            contentComponent: 'default',
                            title: 'panel3',
                            renderer: 'onlyWhenVisible',
                        },
                        panel4: {
                            id: 'panel4',
                            contentComponent: 'default',
                            title: 'panel4',
                            renderer: 'always',
                        },
                    },
                },
                { reuseExistingPanels: true }
            );

            expect(parts.map((part) => part.isDisposed)).toEqual([
                false,
                false,
                true,
                false,
                false,
            ]);
        });

        test('reuseExistingPanels false', () => {
            const parts: PanelContentPartTest[] = [];

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            const part = new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                            parts.push(part);
                            return part;
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.addPanel({ id: 'panel1', component: 'default' });
            dockview.addPanel({ id: 'panel2', component: 'default' });
            dockview.addPanel({ id: 'panel7', component: 'default' });

            expect(parts).toHaveLength(3);

            expect(parts.map((part) => part.isDisposed)).toEqual([
                false,
                false,
                false,
            ]);

            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 500,
                            },
                            {
                                type: 'branch',
                                data: [
                                    {
                                        type: 'leaf',
                                        data: {
                                            views: ['panel2', 'panel3'],
                                            id: 'group-2',
                                        },
                                        size: 500,
                                    },
                                    {
                                        type: 'leaf',
                                        data: {
                                            views: ['panel4'],
                                            id: 'group-3',
                                        },
                                        size: 500,
                                    },
                                ],
                                size: 500,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.VERTICAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        tabComponent: 'tab-default',
                        title: 'panel1',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                    },
                    panel3: {
                        id: 'panel3',
                        contentComponent: 'default',
                        title: 'panel3',
                        renderer: 'onlyWhenVisible',
                    },
                    panel4: {
                        id: 'panel4',
                        contentComponent: 'default',
                        title: 'panel4',
                        renderer: 'always',
                    },
                },
            });

            expect(parts.map((part) => part.isDisposed)).toEqual([
                true,
                true,
                true,
                false,
                false,
                false,
                false,
            ]);
        });

        test('basic', () => {
            dockview.layout(1000, 1000);

            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 500,
                            },
                            {
                                type: 'branch',
                                data: [
                                    {
                                        type: 'leaf',
                                        data: {
                                            views: ['panel2', 'panel3'],
                                            id: 'group-2',
                                        },
                                        size: 500,
                                    },
                                    {
                                        type: 'leaf',
                                        data: {
                                            views: ['panel4'],
                                            id: 'group-3',
                                        },
                                        size: 500,
                                    },
                                ],
                                size: 250,
                            },
                            {
                                type: 'leaf',
                                data: { views: ['panel5'], id: 'group-4' },
                                size: 250,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.VERTICAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        tabComponent: 'tab-default',
                        title: 'panel1',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                    },
                    panel3: {
                        id: 'panel3',
                        contentComponent: 'default',
                        title: 'panel3',
                        renderer: 'onlyWhenVisible',
                    },
                    panel4: {
                        id: 'panel4',
                        contentComponent: 'default',
                        title: 'panel4',
                        renderer: 'always',
                    },
                    panel5: {
                        id: 'panel5',
                        contentComponent: 'default',
                        title: 'panel5',
                        minimumHeight: 100,
                        maximumHeight: 1000,
                        minimumWidth: 200,
                        maximumWidth: 2000,
                    },
                },
            });

            expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 500,
                            },
                            {
                                type: 'branch',
                                data: [
                                    {
                                        type: 'leaf',
                                        data: {
                                            views: ['panel2', 'panel3'],
                                            id: 'group-2',
                                            activeView: 'panel3',
                                        },
                                        size: 500,
                                    },
                                    {
                                        type: 'leaf',
                                        data: {
                                            views: ['panel4'],
                                            id: 'group-3',
                                            activeView: 'panel4',
                                        },
                                        size: 500,
                                    },
                                ],
                                size: 250,
                            },
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel5'],
                                    id: 'group-4',
                                    activeView: 'panel5',
                                },
                                size: 250,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.VERTICAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        tabComponent: 'tab-default',
                        title: 'panel1',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                    },
                    panel3: {
                        id: 'panel3',
                        contentComponent: 'default',
                        title: 'panel3',
                        renderer: 'onlyWhenVisible',
                    },
                    panel4: {
                        id: 'panel4',
                        contentComponent: 'default',
                        title: 'panel4',
                        renderer: 'always',
                    },
                    panel5: {
                        id: 'panel5',
                        contentComponent: 'default',
                        title: 'panel5',
                        minimumHeight: 100,
                        maximumHeight: 1000,
                        minimumWidth: 200,
                        maximumWidth: 2000,
                    },
                },
            });
        });

        test('serialized layout with maximized node', () => {
            const api = new DockviewApi(dockview);

            api.layout(500, 1000);

            api.addPanel({
                id: 'panel1',
                component: 'default',
            });

            api.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            api.addPanel({
                id: 'panel3',
                component: 'default',
                position: { direction: 'below' },
            });

            const panel4 = api.addPanel({
                id: 'panel4',
                component: 'default',
            });

            panel4.api.maximize();
            expect(panel4.api.isMaximized()).toBeTruthy();

            const state = api.toJSON();
            expect(api.hasMaximizedGroup()).toBeTruthy();
            expect(panel4.api.isMaximized()).toBeTruthy();

            api.clear();
            expect(api.groups).toHaveLength(0);
            expect(api.panels).toHaveLength(0);

            api.fromJSON(state);
            const newPanel4 = api.getPanel('panel4')!;
            expect(api.hasMaximizedGroup()).toBeTruthy();
            expect(newPanel4.api.isMaximized()).toBeTruthy();

            expect(state).toEqual(api.toJSON());
        });

        test('always visible renderer positioning after fromJSON', async () => {
            dockview.layout(1000, 1000);

            // Create a layout with both onlyWhenVisible and always visible panels
            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1', 'panel2'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 500,
                            },
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel3'],
                                    id: 'group-2',
                                    activeView: 'panel3',
                                },
                                size: 500,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        title: 'panel1',
                        renderer: 'onlyWhenVisible',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                        renderer: 'always',
                    },
                    panel3: {
                        id: 'panel3',
                        contentComponent: 'default',
                        title: 'panel3',
                        renderer: 'always',
                    },
                },
            });

            // Wait for next animation frame to ensure positioning is complete
            await new Promise((resolve) => requestAnimationFrame(resolve));

            const panel2 = dockview.getGroupPanel('panel2')!;
            const panel3 = dockview.getGroupPanel('panel3')!;

            const overlayContainer = dockview.overlayRenderContainer;

            expect(panel2.api.renderer).toBe('always');
            expect(panel3.api.renderer).toBe('always');

            const panel2Overlay = overlayContainer.element.querySelector(
                '[data-panel-id]'
            ) as HTMLElement;
            const panel3Overlay = overlayContainer.element.querySelector(
                '[data-panel-id]:not(:first-child)'
            ) as HTMLElement;

            if (panel2Overlay) {
                const style = getComputedStyle(panel2Overlay);
                expect(style.position).toBe('absolute');
                expect(style.left).not.toBe('0px');
                expect(style.top).not.toBe('0px');
                expect(style.width).not.toBe('0px');
                expect(style.height).not.toBe('0px');
            }

            const updateSpy = jest.spyOn(
                overlayContainer,
                'updateAllPositions'
            );

            dockview.fromJSON(dockview.toJSON());

            await new Promise((resolve) => requestAnimationFrame(resolve));

            expect(updateSpy).toHaveBeenCalled();

            updateSpy.mockRestore();
        });

        test('serialization round-trip preserves headerPosition', () => {
            dockview.layout(1000, 1000);

            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                    headerPosition: 'left',
                                },
                                size: 500,
                            },
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel2'],
                                    id: 'group-2',
                                    activeView: 'panel2',
                                },
                                size: 500,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.VERTICAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        title: 'panel1',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                    },
                },
            });

            const group1 = dockview.groups.find((g) => g.api.id === 'group-1')!;
            expect(group1.api.getHeaderPosition()).toBe('left');

            const group2 = dockview.groups.find((g) => g.api.id === 'group-2')!;
            expect(group2.api.getHeaderPosition()).toBe('top');

            const result = dockview.toJSON();
            const group1Data = (result.grid.root as any).data.find(
                (d: any) => d.data?.id === 'group-1'
            );
            expect(group1Data.data.headerPosition).toBe('left');

            const group2Data = (result.grid.root as any).data.find(
                (d: any) => d.data?.id === 'group-2'
            );
            expect(group2Data.data.headerPosition).toBeUndefined();
        });

        test('defaultHeaderPosition applies to new groups', () => {
            const dv = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error('unsupported');
                    }
                },
                defaultHeaderPosition: 'bottom',
            });
            dv.layout(1000, 1000);

            dv.addPanel({ id: 'panel1', component: 'default' });
            expect(dv.groups[0].api.getHeaderPosition()).toBe('bottom');

            dv.dispose();
        });

        test('explicit headerPosition overrides defaultHeaderPosition via api', () => {
            const dv = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error('unsupported');
                    }
                },
                defaultHeaderPosition: 'bottom',
            });
            dv.layout(1000, 1000);

            dv.addPanel({ id: 'panel1', component: 'default' });
            expect(dv.groups[0].api.getHeaderPosition()).toBe('bottom');

            dv.groups[0].api.setHeaderPosition('left');
            expect(dv.groups[0].api.getHeaderPosition()).toBe('left');

            dv.dispose();
        });
    });

    test('add panel', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        const panel1 = dockview.getGroupPanel('panel1');

        expect(panel1!.api.id).toBe('panel1');
        expect(panel1!.api.isVisible).toBeTruthy();
        expect(panel1!.api.isActive).toBeTruthy();
        // expect(panel1?.api.isFocused).toBeTruthy();
        expect(panel1!.api.height).toBe(1000);
        expect(panel1!.api.width).toBe(500);
        expect(panel1!.api.group).toBe(panel1?.group);
        expect(panel1!.api.group.isActive).toBeTruthy();
        expect(panel1!.api.isGroupActive).toBeTruthy();

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        expect(panel1?.api.isActive).toBeFalsy();
        // expect(panel1?.api.isFocused).toBeFalsy();
        expect(panel1?.api.isVisible).toBeFalsy();
        expect(panel1!.api.isGroupActive).toBeTruthy();
        expect(panel1!.api.group.isActive).toBeTruthy();

        const panel2 = dockview.getGroupPanel('panel2');

        expect(panel2!.api.id).toBe('panel2');
        expect(panel2!.api.isVisible).toBeTruthy();
        expect(panel2!.api.isActive).toBeTruthy();
        // expect(panel2?.api.isFocused).toBeTruthy();
        expect(panel2!.api.height).toBe(1000);
        expect(panel2!.api.width).toBe(500);
        expect(panel2!.api.group).toBe(panel2?.group);
        expect(panel2!.api.isGroupActive).toBeTruthy();
        expect(panel2!.api.group.isActive).toBeTruthy();

        dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: { referencePanel: 'panel1', direction: 'right' },
        });

        expect(panel1!.api.isActive).toBeFalsy();
        expect(panel1!.api.isVisible).toBeFalsy();
        expect(panel1!.api.isGroupActive).toBeFalsy();
        expect(panel1!.api.group.isActive).toBeFalsy();
        expect(panel2!.api.isActive).toBeFalsy();
        expect(panel2!.api.isVisible).toBeTruthy();
        expect(panel2!.api.isGroupActive).toBeFalsy();
        expect(panel2!.api.group.isActive).toBeFalsy();

        const panel3 = dockview.getGroupPanel('panel3');

        expect(panel3!.api.isActive).toBeTruthy();
        expect(panel3!.api.isGroupActive).toBeTruthy();
        expect(panel3!.api.group.isActive).toBeTruthy();

        dockview.setActivePanel(panel1!);

        expect(panel1!.api.isActive).toBeTruthy();
        expect(panel1!.api.isVisible).toBeTruthy();
        expect(panel1!.api.isGroupActive).toBeTruthy();
        expect(panel1!.api.group.isActive).toBeTruthy();
        expect(panel2!.api.isActive).toBeFalsy();
        expect(panel2!.api.isVisible).toBeFalsy();
        expect(panel2!.api.isGroupActive).toBeTruthy();
        expect(panel2!.api.group.isActive).toBeTruthy();
        expect(panel3!.api.isActive).toBeFalsy();
        expect(panel3!.api.isVisible).toBeTruthy();
        expect(panel3!.api.isGroupActive).toBeFalsy();
        expect(panel3!.api.group.isActive).toBeFalsy();
    });

    test('toJSON shouldnt fire any layout events', () => {
        dockview.layout(1000, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel4',
            component: 'default',
        });

        const disposable = dockview.onDidLayoutChange(() => {
            fail('onDidLayoutChange shouldnt have been called');
        });

        const result = dockview.toJSON();
        expect(result).toBeTruthy();

        disposable.dispose();
    });

    test('totalPanels is updated before panel event fires', () => {
        dockview.layout(1000, 1000);

        let counter = 0;

        const disposable = new CompositeDisposable(
            dockview.onDidAddPanel(() => {
                counter++;
                expect(counter).toBe(dockview.totalPanels);
            }),
            dockview.onDidRemovePanel(() => {
                counter--;
                expect(counter).toBe(dockview.totalPanels);
            })
        );

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            position: { referencePanel: 'panel1', direction: 'within' },
        });

        const panel3 = dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: { referencePanel: 'panel1', direction: 'right' },
        });

        dockview.removePanel(panel1);
        dockview.removePanel(panel3);
        dockview.removePanel(panel2);

        disposable.dispose();
    });

    test('size is updated before group event fires', () => {
        dockview.layout(1000, 1000);

        let counter = 0;

        const disposable = new CompositeDisposable(
            dockview.onDidAddGroup(() => {
                counter++;
                expect(counter).toBe(dockview.size);
            }),
            dockview.onDidRemoveGroup(() => {
                counter--;
                expect(counter).toBe(dockview.size);
            })
        );

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            position: { referencePanel: 'panel1', direction: 'within' },
        });

        const panel3 = dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: { referencePanel: 'panel1', direction: 'right' },
        });

        dockview.removePanel(panel1);
        dockview.removePanel(panel3);
        dockview.removePanel(panel2);

        disposable.dispose();
    });

    test('events flow', async () => {
        window.open = () => setupMockWindow();

        dockview.layout(1000, 1000);

        let events: {
            panel?: IDockviewPanel;
            group?: DockviewGroupPanel | undefined;
            type: string;
        }[] = [];

        const disposable = new CompositeDisposable(
            dockview.onDidAddGroup((group) => {
                events.push({ type: 'ADD_GROUP', group });
            }),
            dockview.onDidActiveGroupChange((group) => {
                events.push({ type: 'ACTIVE_GROUP', group });
            }),
            dockview.onDidRemoveGroup((group) => {
                events.push({ type: 'REMOVE_GROUP', group });
            }),
            dockview.onDidAddPanel((panel) => {
                events.push({ type: 'ADD_PANEL', panel });
            }),
            dockview.onDidRemovePanel((panel) => {
                events.push({ type: 'REMOVE_PANEL', panel });
            }),
            dockview.onDidActivePanelChange(({ panel }) => {
                events.push({ type: 'ACTIVE_PANEL', panel });
            }),
            dockview.onDidMovePanel(({ panel }) => {
                events.push({ type: 'MOVE_PANEL', panel });
            })
        );

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        expect(panel1.group).toBeTruthy();

        expect(events).toEqual([
            { type: 'ADD_GROUP', group: panel1.group },
            { type: 'ADD_PANEL', panel: panel1 },
            { type: 'ACTIVE_GROUP', group: panel1.group },
            { type: 'ACTIVE_PANEL', panel: panel1 },
        ]);

        events = [];
        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        expect(events).toEqual([
            { type: 'ADD_PANEL', panel: panel2 },
            { type: 'ACTIVE_PANEL', panel: panel2 },
        ]);

        events = [];
        const panel3 = dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });
        expect(events).toEqual([
            { type: 'ADD_PANEL', panel: panel3 },
            { type: 'ACTIVE_PANEL', panel: panel3 },
        ]);

        events = [];
        dockview.removePanel(panel1);
        expect(events).toEqual([{ type: 'REMOVE_PANEL', panel: panel1 }]);

        events = [];
        dockview.removePanel(panel3);
        expect(events).toEqual([
            { type: 'REMOVE_PANEL', panel: panel3 },
            { type: 'ACTIVE_PANEL', panel: panel2 },
        ]);

        events = [];
        const panel4 = dockview.addPanel({
            id: 'panel4',
            component: 'default',
            position: { referencePanel: panel2.id, direction: 'right' },
        });

        expect(panel4.group).toBeTruthy();
        expect(panel4.group).not.toBe(panel1.group);

        expect(events).toEqual([
            { type: 'ADD_GROUP', group: panel4.group },
            { type: 'ADD_PANEL', panel: panel4 },
            { type: 'ACTIVE_GROUP', group: panel4.group },
            { type: 'ACTIVE_PANEL', panel: panel4 },
        ]);

        events = [];
        const panel5 = dockview.addPanel({
            id: 'panel5',
            component: 'default',
            position: { referencePanel: panel4.id, direction: 'within' },
        });
        expect(events).toEqual([
            { type: 'ADD_PANEL', panel: panel5 },
            { type: 'ACTIVE_PANEL', panel: panel5 },
        ]);

        events = [];
        dockview.moveGroupOrPanel({
            from: { groupId: panel5.group.id, panelId: panel5.id },
            to: { group: panel2.group, position: 'center' },
        });

        expect(events).toEqual([
            { type: 'ACTIVE_GROUP', group: panel2.group },
            { type: 'MOVE_PANEL', panel: panel5 },
        ]);

        events = [];

        const groupReferenceBeforeMove = panel4.group;

        dockview.moveGroupOrPanel({
            from: { groupId: panel4.group.id, panelId: panel4.id },
            to: { group: panel2.group, position: 'center' },
        });

        expect(events).toEqual([
            { type: 'REMOVE_GROUP', group: groupReferenceBeforeMove },
            { type: 'ACTIVE_PANEL', panel: panel4 },
            { type: 'MOVE_PANEL', panel: panel4 },
        ]);

        for (const panel of dockview.panels) {
            panel.api.close();
        }

        events = [];

        const panel6 = dockview.addPanel({
            id: 'panel6',
            component: 'default',
            floating: true,
        });
        const panel6Group = panel6.group;

        expect(events).toEqual([
            { type: 'ADD_GROUP', group: panel6.group },
            { type: 'ADD_PANEL', panel: panel6 },
            { type: 'ACTIVE_GROUP', group: panel6.group },
            { type: 'ACTIVE_PANEL', panel: panel6 },
        ]);

        events = [];

        const panel7 = dockview.addPanel({
            id: 'panel7',
            component: 'default',
            floating: true,
        });
        const panel7Group = panel7.group;

        expect(events).toEqual([
            { type: 'ADD_GROUP', group: panel7.group },
            { type: 'ADD_PANEL', panel: panel7 },
            { type: 'ACTIVE_GROUP', group: panel7.group },
            { type: 'ACTIVE_PANEL', panel: panel7 },
        ]);

        expect(dockview.activePanel === panel7).toBeTruthy();

        events = [];
        panel7.api.close();

        expect(events).toEqual([
            { type: 'REMOVE_PANEL', panel: panel7 },
            { type: 'REMOVE_GROUP', group: panel7Group },
            { type: 'ACTIVE_GROUP', group: panel6.group },
            { type: 'ACTIVE_PANEL', panel: panel6 },
        ]);

        events = [];
        panel6.api.close();

        expect(events).toEqual([
            { type: 'REMOVE_PANEL', panel: panel6 },
            { type: 'REMOVE_GROUP', group: panel6Group },
            { type: 'ACTIVE_GROUP', group: undefined },
            { type: 'ACTIVE_PANEL', group: undefined },
        ]);

        expect(dockview.size).toBe(0);
        expect(dockview.totalPanels).toBe(0);

        events = [];

        const panel8 = dockview.addPanel({
            id: 'panel8',
            component: 'default',
        });
        const panel9 = dockview.addPanel({
            id: 'panel9',
            component: 'default',
            floating: true,
        });
        const panel10 = dockview.addPanel({
            id: 'panel10',
            component: 'default',
        });

        expect(await dockview.addPopoutGroup(panel10)).toBeTruthy();

        expect(events).toEqual([
            { type: 'ADD_GROUP', group: panel8.group },
            { type: 'ADD_PANEL', panel: panel8 },
            { type: 'ACTIVE_GROUP', group: panel8.group },
            { type: 'ACTIVE_PANEL', panel: panel8 },
            { type: 'ADD_GROUP', group: panel9.group },
            { type: 'ADD_PANEL', panel: panel9 },
            { type: 'ACTIVE_GROUP', group: panel9.group },
            { type: 'ACTIVE_PANEL', panel: panel9 },
            { type: 'ADD_PANEL', panel: panel10 },
            { type: 'ACTIVE_PANEL', panel: panel10 },
            { type: 'ADD_GROUP', group: panel10.group },
            // panel10 was extracted out of panel9's group into the new popout
            { type: 'MOVE_PANEL', panel: panel10 },
        ]);

        events = [];
        disposable.dispose();

        expect(events).toHaveLength(0);
    });

    /**
     * `movePanelEvents.spec.ts` asserts the move payloads in isolation; these
     * two record the whole interleaved event sequence, which is what makes the
     * difference between the paths visible: floating keeps the group, popping
     * out rebuilds it.
     */
    function recordEvents(component: DockviewComponent) {
        const events: {
            type: string;
            id?: string;
            from?: string;
            to?: string;
        }[] = [];

        const disposable = new CompositeDisposable(
            component.onDidAddGroup((group) =>
                events.push({ type: 'ADD_GROUP', id: group.id })
            ),
            component.onDidRemoveGroup((group) =>
                events.push({ type: 'REMOVE_GROUP', id: group.id })
            ),
            component.onDidActiveGroupChange((group) =>
                events.push({ type: 'ACTIVE_GROUP', id: group?.id })
            ),
            component.onDidAddPanel((panel) =>
                events.push({ type: 'ADD_PANEL', id: panel.id })
            ),
            component.onDidRemovePanel((panel) =>
                events.push({ type: 'REMOVE_PANEL', id: panel.id })
            ),
            component.onDidActivePanelChange(({ panel }) =>
                events.push({ type: 'ACTIVE_PANEL', id: panel?.id })
            ),
            component.onDidMovePanel(({ panel, from, to }) =>
                events.push({
                    type: 'MOVE_PANEL',
                    id: panel.id,
                    from: from.id,
                    to: to.id,
                })
            )
        );

        return { events, disposable };
    }

    test('events flow: floating a whole group', () => {
        dockview.layout(1000, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        dockview.addPanel({ id: 'panel2', component: 'default' });
        const group = panel1.group;

        const { events, disposable } = recordEvents(dockview);

        dockview.addFloatingGroup(group);

        // the group is relocated intact: no group is added or removed and both
        // panels keep it, so `to` equals `from`. The leading activation is the
        // window being focused as it mounts, not a change of active panel.
        expect(events).toEqual([
            { type: 'ACTIVE_PANEL', id: 'panel2' },
            { type: 'MOVE_PANEL', id: 'panel1', from: group.id, to: group.id },
            { type: 'MOVE_PANEL', id: 'panel2', from: group.id, to: group.id },
        ]);

        disposable.dispose();
    });

    test('events flow: popping out a whole group', async () => {
        window.open = () => setupMockWindow();
        dockview.layout(1000, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        const sourceGroup = panel1.group;

        const { events, disposable } = recordEvents(dockview);

        expect(await dockview.addPopoutGroup(sourceGroup)).toBeTruthy();

        // unlike floating, the group is rebuilt inside the new window, so a
        // group is added and both panels genuinely change group
        const popoutGroup = panel1.group;
        expect(popoutGroup.id).not.toBe(sourceGroup.id);
        expect(panel2.group.id).toBe(popoutGroup.id);

        expect(events).toEqual([
            { type: 'ACTIVE_PANEL', id: 'panel2' },
            { type: 'ADD_GROUP', id: popoutGroup.id },
            { type: 'ACTIVE_GROUP', id: popoutGroup.id },
            {
                type: 'MOVE_PANEL',
                id: 'panel1',
                from: sourceGroup.id,
                to: popoutGroup.id,
            },
            {
                type: 'MOVE_PANEL',
                id: 'panel2',
                from: sourceGroup.id,
                to: popoutGroup.id,
            },
        ]);

        disposable.dispose();
    });

    test('that removing a panel from a group reflects in the dockviewcomponent when searching for a panel', () => {
        dockview.layout(500, 500);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        expect(dockview.getGroupPanel('panel1')).toEqual(panel1);
        expect(dockview.getGroupPanel('panel2')).toEqual(panel2);

        panel1.group.model.removePanel(panel1);

        expect(dockview.getGroupPanel('panel1')).toBeUndefined();
        expect(dockview.getGroupPanel('panel2')).toEqual(panel2);

        dockview.removePanel(panel2);

        expect(dockview.getGroupPanel('panel1')).toBeUndefined();
        expect(dockview.getGroupPanel('panel2')).toBeUndefined();
    });

    test('#1', () => {
        dockview.layout(500, 500);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        const panel3 = dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: { referencePanel: 'panel2', direction: 'below' },
        });

        const removedGroups: DockviewGroupPanel[] = [];
        const removedPanels: IDockviewPanel[] = [];

        const disposable = new CompositeDisposable(
            dockview.onDidRemoveGroup((group) => {
                removedGroups.push(group);
            }),
            dockview.onDidRemovePanel((panel) => {
                removedPanels.push(panel);
            })
        );

        dockview.fromJSON({
            grid: {
                height: 500,
                width: 500,
                orientation: Orientation.HORIZONTAL,
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['view_1', 'view_2'],
                                id: 'group_1',
                            },
                        },
                        {
                            type: 'leaf',
                            data: { views: ['view_3'], id: 'group_2' },
                        },
                    ],
                },
            },
            panels: {
                view_1: {
                    id: 'view_1',
                    contentComponent: 'default',
                    title: 'view_1_title',
                },
                view_2: {
                    id: 'view_2',
                    contentComponent: 'default',
                    title: 'view_2_title',
                },
                view_3: {
                    id: 'view_3',
                    contentComponent: 'default',
                    title: 'view_3_title',
                },
            },
        });

        expect(removedGroups).toHaveLength(2);
        expect(removedPanels).toHaveLength(3);

        disposable.dispose();
    });

    test('dispose of dockviewComponent', () => {
        dockview.layout(500, 1000);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });
        dockview.addPanel({
            id: 'panel4',
            component: 'default',
        });

        expect(container.childNodes).toHaveLength(1);

        dockview.dispose();

        expect(container.childNodes).toHaveLength(0);
    });

    test('panel is disposed of when closed', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel1Spy = jest.spyOn(panel1, 'dispose');

        expect(panel1Spy).not.toHaveBeenCalled();

        panel1.api.close();

        expect(panel1Spy).toHaveBeenCalledTimes(1);
    });

    test('can add panel of same id if already removed', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        expect(dockview.totalPanels).toBe(1);

        panel1.api.close();

        expect(dockview.totalPanels).toBe(0);

        const panel1Again = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        expect(dockview.totalPanels).toBe(1);

        panel1Again.api.close();

        expect(dockview.totalPanels).toBe(0);
    });

    test('can re-add a closed panel with a tabComponent and renderer=always (#1300)', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        for (const renderer of ['always', 'onlyWhenVisible'] as const) {
            const panel = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                tabComponent: 'default',
                renderer,
            });

            expect(panel.api.renderer).toBe(renderer);

            panel.api.close();

            expect(dockview.totalPanels).toBe(0);

            const panelAgain = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                tabComponent: 'default',
                renderer,
            });

            expect(dockview.totalPanels).toBe(1);
            expect(panelAgain.api.renderer).toBe(renderer);

            // the tabComponent of the re-added panel must be rendered
            const tab = panelAgain.view.tab as PanelTabPartTest;
            expect(tab.isDisposed).toBeFalsy();
            expect(
                panelAgain.group.model.header.element.contains(tab.element)
            ).toBeTruthy();

            panelAgain.api.close();
        }
    });

    test('panel is disposed of when removed', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel1Spy = jest.spyOn(panel1, 'dispose');

        expect(panel1Spy).not.toHaveBeenCalled();

        dockview.removePanel(panel1);

        expect(panel1Spy).toHaveBeenCalledTimes(1);
    });

    test('panel is not disposed of when moved to a new group', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            tabComponent: 'default',
            position: {
                referencePanel: 'panel1',
                direction: 'right',
            },
        });

        const panel1Spy = jest.spyOn(panel1, 'dispose');
        const panel2Spy = jest.spyOn(panel2, 'dispose');

        dockview.moveGroupOrPanel({
            from: { groupId: panel2.group.id, panelId: 'panel2' },
            to: { group: panel1.group, position: 'left' },
        });

        expect(panel1Spy).not.toHaveBeenCalled();
        expect(panel2Spy).not.toHaveBeenCalled();
    });

    test('panel is not disposed of when moved within another group', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            tabComponent: 'default',
            position: {
                referencePanel: 'panel1',
                direction: 'right',
            },
        });

        const panel1Spy = jest.spyOn(panel1, 'dispose');
        const panel2Spy = jest.spyOn(panel2, 'dispose');

        dockview.moveGroupOrPanel({
            from: { groupId: panel2.group.id, panelId: 'panel2' },
            to: { group: panel1.group, position: 'center' },
        });

        expect(panel1Spy).not.toHaveBeenCalled();
        expect(panel2Spy).not.toHaveBeenCalled();
    });

    test('panel is not disposed of when reordered within its own group', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            tabComponent: 'default',
        });

        expect(panel1.group).toEqual(panel2.group);

        const panel1Spy = jest.spyOn(panel1, 'dispose');
        const panel2Spy = jest.spyOn(panel2, 'dispose');

        dockview.moveGroupOrPanel({
            from: { groupId: panel1.group.id, panelId: 'panel1' },
            to: { group: panel1.group, position: 'center', index: 0 },
        });

        expect(panel1Spy).not.toHaveBeenCalled();
        expect(panel2Spy).not.toHaveBeenCalled();
    });

    describe('moveTo a lone panel to an edge of its own group', () => {
        function setup() {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(500, 1000);

            return dockview;
        }

        test.each([
            'top',
            'bottom',
            'left',
            'right',
        ] as const)('single group: position %s is a no-op and keeps the group in the grid', (position) => {
            const dockview = setup();

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const group = panel1.group;

            const moved: string[] = [];
            dockview.onDidMovePanel((e) => moved.push(e.panel.id));

            expect(() => panel1.api.moveTo({ group, position })).not.toThrow();

            expect(moved).toEqual([]);
            expect(dockview.groups).toEqual([group]);
            expect(dockview.totalPanels).toBe(1);
            expect(panel1.group).toBe(group);
            expect(group.panels).toEqual([panel1]);
            expect(() => getGridLocation(group.element)).not.toThrow();
            expect(dockview.activeGroup).toBe(group);
            expect(dockview.activePanel).toBe(panel1);

            const json = dockview.toJSON();
            expect(json.grid.root.data).toHaveLength(1);
            expect(() => dockview.fromJSON(json)).not.toThrow();
        });

        test('two groups: cross-axis position on own group keeps both groups', () => {
            const dockview = setup();

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'right' },
            });

            const group1 = panel1.group;
            const group2 = panel2.group;
            expect(group1).not.toBe(group2);

            expect(() =>
                panel2.api.moveTo({ group: group2, position: 'bottom' })
            ).not.toThrow();

            expect(dockview.groups).toHaveLength(2);
            expect(dockview.groups).toContain(group1);
            expect(dockview.groups).toContain(group2);
            expect(panel2.group).toBe(group2);
            expect(getGridLocation(group1.element)).toEqual([0]);
            expect(getGridLocation(group2.element)).toEqual([1]);
        });

        test('multi-panel group still splits the panel off into a new group', () => {
            const dockview = setup();

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });
            const group = panel1.group;

            panel2.api.moveTo({ group, position: 'bottom' });

            expect(dockview.groups).toHaveLength(2);
            expect(panel1.group).toBe(group);
            expect(panel2.group).not.toBe(group);
            expect(getGridLocation(group.element)).toEqual([0, 0]);
            expect(getGridLocation(panel2.group.element)).toEqual([0, 1]);
        });
    });

    describe('moveTo with a negative index', () => {
        function setup() {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(500, 1000);

            return dockview;
        }

        test('within the same group places the panel first', () => {
            const dockview = setup();

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
            });
            const group = panel1.group;

            expect(() => panel3.api.moveTo({ index: -1 })).not.toThrow();

            expect(dockview.totalPanels).toBe(3);
            expect(group.panels).toEqual([panel3, panel1, panel2]);
            expect(panel3.group).toBe(group);
            expect(dockview.getGroupPanel('panel3')).toBe(panel3);
        });

        test('into another group places the panel first', () => {
            const dockview = setup();

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'right' },
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referenceGroup: panel2.group },
            });

            const group1 = panel1.group;
            const group2 = panel2.group;

            expect(() =>
                panel1.api.moveTo({ group: group2, index: -5 })
            ).not.toThrow();

            expect(dockview.totalPanels).toBe(3);
            expect(dockview.groups).toEqual([group2]);
            expect(dockview.groups).not.toContain(group1);
            expect(group2.panels).toEqual([panel1, panel2, panel3]);
            expect(panel1.group).toBe(group2);
            expect(dockview.getGroupPanel('panel1')).toBe(panel1);
        });
    });

    test('panel is disposed of when group is disposed', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            tabComponent: 'default',
        });

        expect(panel1.group).toEqual(panel2.group);

        const panel1Spy = jest.spyOn(panel1, 'dispose');
        const panel2Spy = jest.spyOn(panel2, 'dispose');

        dockview.removeGroup(panel1.group);

        expect(panel1Spy).toHaveBeenCalledTimes(1);
        expect(panel2Spy).toHaveBeenCalledTimes(1);
    });

    test('panel is disposed of when component is disposed', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        // const panel2 = dockview.addPanel({
        //     id: 'panel2',
        //     component: 'default',
        //     tabComponent: 'default',
        // });

        // expect(panel1.group).toEqual(panel2.group);

        const panel1Spy = jest.spyOn(panel1, 'dispose');
        // const panel2Spy = jest.spyOn(panel2, 'dispose');

        dockview.dispose();

        expect(panel1Spy).toHaveBeenCalledTimes(1);
        // expect(panel2Spy).toHaveBeenCalledTimes(1);
    });

    test('panel is disposed of when from JSON is called', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            tabComponent: 'default',
        });

        expect(panel1.group).toEqual(panel2.group);

        const groupSpy = jest.spyOn(panel1.group, 'dispose');
        const panel1Spy = jest.spyOn(panel1, 'dispose');
        const panel2Spy = jest.spyOn(panel2, 'dispose');

        dockview.fromJSON({
            grid: {
                height: 0,
                width: 0,
                root: { type: 'branch', data: [] },
                orientation: Orientation.HORIZONTAL,
            },
            panels: {},
        });

        expect(groupSpy).toHaveBeenCalledTimes(1);
        expect(panel1Spy).toHaveBeenCalledTimes(1);
        expect(panel2Spy).toHaveBeenCalledTimes(1);
    });

    test('move entire group into another group', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(500, 1000);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
            tabComponent: 'default',
        });
        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            tabComponent: 'default',
            position: {
                referencePanel: panel1,
            },
        });
        const panel3 = dockview.addPanel({
            id: 'panel3',
            component: 'default',
            tabComponent: 'default',
            position: {
                referencePanel: panel1,
                direction: 'right',
            },
        });

        const panel1Spy = jest.spyOn(panel1.group, 'dispose');

        expect(dockview.groups).toHaveLength(2);

        dockview.moveGroupOrPanel({
            from: { groupId: panel1.group.id },
            to: { group: panel3.group, position: 'center' },
        });

        expect(dockview.groups).toHaveLength(1);
        expect(panel1Spy).toHaveBeenCalledTimes(1);
    });

    test('fromJSON events should still fire', () => {
        jest.useFakeTimers();

        dockview.layout(1000, 1000);

        let addGroup: DockviewGroupPanel[] = [];
        let removeGroup: DockviewGroupPanel[] = [];
        let activeGroup: (DockviewGroupPanel | undefined)[] = [];
        let addPanel: IDockviewPanel[] = [];
        let removePanel: IDockviewPanel[] = [];
        let activePanel: (IDockviewPanel | undefined)[] = [];
        let movedPanels: IDockviewPanel[] = [];
        let layoutChange = 0;
        let layoutChangeFromJson = 0;

        const disposable = new CompositeDisposable(
            dockview.onDidAddGroup((panel) => {
                addGroup.push(panel);
            }),
            dockview.onDidRemoveGroup((panel) => {
                removeGroup.push(panel);
            }),
            dockview.onDidActiveGroupChange((event) => {
                activeGroup.push(event);
            }),
            dockview.onDidAddPanel((panel) => {
                addPanel.push(panel);
            }),
            dockview.onDidRemovePanel((panel) => {
                removePanel.push(panel);
            }),
            dockview.onDidActivePanelChange((event) => {
                activePanel.push(event.panel);
            }),
            dockview.onDidMovePanel((event) => {
                movedPanels.push(event.panel);
            }),
            dockview.onDidLayoutChange(() => {
                layoutChange++;
            }),
            dockview.onDidLayoutFromJSON(() => {
                layoutChangeFromJson++;
            })
        );

        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                        {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['panel2', 'panel3'],
                                        id: 'group-2',
                                    },
                                    size: 500,
                                },
                                {
                                    type: 'leaf',
                                    data: { views: ['panel4'], id: 'group-3' },
                                    size: 500,
                                },
                            ],
                            size: 250,
                        },
                        {
                            type: 'leaf',
                            data: { views: ['panel5'], id: 'group-4' },
                            size: 250,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
                panel3: {
                    id: 'panel3',
                    contentComponent: 'default',
                    title: 'panel3',
                },
                panel4: {
                    id: 'panel4',
                    contentComponent: 'default',
                    title: 'panel4',
                },
                panel5: {
                    id: 'panel5',
                    contentComponent: 'default',
                    title: 'panel5',
                },
            },
        });

        jest.runAllTimers();

        expect(addGroup).toHaveLength(4);
        expect(removeGroup).toHaveLength(0);
        expect(activeGroup).toHaveLength(1);
        expect(addPanel).toHaveLength(5);
        expect(removePanel).toHaveLength(0);
        expect(activePanel).toHaveLength(1);
        expect(movedPanels).toHaveLength(0);
        expect(layoutChange).toBe(1);
        expect(layoutChangeFromJson).toBe(1);

        addGroup = [];
        removeGroup = [];
        activeGroup = [];
        addPanel = [];
        removePanel = [];
        activePanel = [];
        layoutChange = 0;
        layoutChangeFromJson = 0;

        dockview.fromJSON({
            grid: {
                root: {
                    type: 'branch',
                    data: [],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {},
        });

        jest.runAllTimers();

        expect(addGroup).toHaveLength(0);
        expect(removeGroup).toHaveLength(4);
        expect(activeGroup).toHaveLength(1);
        expect(addPanel).toHaveLength(0);
        expect(removePanel).toHaveLength(5);
        expect(activePanel).toHaveLength(1);
        expect(movedPanels).toHaveLength(0);
        expect(layoutChange).toBe(1);
        expect(layoutChangeFromJson).toBe(1);

        return disposable.dispose();
    });

    test('load a layout with a non-existant tab id', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                        {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['panel2', 'panel3'],
                                        id: 'group-2',
                                    },
                                    size: 500,
                                },
                                {
                                    type: 'leaf',
                                    data: { views: ['panel4'], id: 'group-3' },
                                    size: 500,
                                },
                            ],
                            size: 250,
                        },
                        {
                            type: 'leaf',
                            data: { views: ['panel5'], id: 'group-4' },
                            size: 250,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    tabComponent: '__non__existant_tab__',
                    title: 'panel2',
                },
                panel3: {
                    id: 'panel3',
                    contentComponent: 'default',
                    title: 'panel3',
                },
                panel4: {
                    id: 'panel4',
                    contentComponent: 'default',
                    title: 'panel4',
                },
                panel5: {
                    id: 'panel5',
                    contentComponent: 'default',
                    title: 'panel5',
                },
            },
        });
    });

    test('load and persist layout with custom tab header', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel2'],
                                id: 'group-2',
                                activeView: 'panel2',
                            },

                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',

                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    tabComponent: 'default',
                    title: 'panel2',
                },
            },
        });

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel2'],
                                id: 'group-2',
                                activeView: 'panel2',
                            },
                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    tabComponent: 'default',
                    title: 'panel2',
                },
            },
        });
    });

    test('#2', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createTabComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelTabPartTest(options.id, options.name);
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel2', 'panel3'],
                                id: 'group-2',
                                activeView: 'panel2',
                            },

                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    tabComponent: 'default',
                    title: 'panel2',
                },
                panel3: {
                    id: 'panel3',
                    contentComponent: 'default',
                    title: 'panel3',
                },
            },
        });

        const group = dockview.getGroupPanel('panel2')!.api.group;

        const viewQuery = group.element.querySelectorAll(
            '.dv-groupview > .dv-tabs-and-actions-container > .dv-scrollable > .dv-tabs-container > .dv-tab'
        );
        expect(viewQuery).toHaveLength(2);

        const viewQuery2 = group.element.querySelectorAll(
            '.dv-groupview > .dv-tabs-and-actions-container > .dv-scrollable > .dv-tabs-container > .dv-tab > .dv-default-tab'
        );
        expect(viewQuery2).toHaveLength(1);

        const viewQuery3 = group.element.querySelectorAll(
            '.dv-groupview > .dv-tabs-and-actions-container > .dv-scrollable > .dv-tabs-container > .dv-tab > .panel-tab-part-panel2'
        );
        expect(viewQuery3).toHaveLength(1);
    });

    // load a layout with a default tab identifier when react default is present

    // load a layout with invialid panel identifier

    test('orthogonal realigment #1', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
            },
        });

        expect(dockview.orientation).toBe(Orientation.VERTICAL);

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
            position: {
                direction: 'left',
            },
        });

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            activeGroup: '1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel2'],
                                id: '1',
                                activeView: 'panel2',
                            },
                            size: 500,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.HORIZONTAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
            },
        });
    });

    test('orthogonal realigment #2', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel2'],
                                id: 'group-2',
                                activeView: 'panel2',
                            },
                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
            },
        });

        expect(dockview.orientation).toBe(Orientation.VERTICAL);

        dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: {
                direction: 'left',
            },
        });

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            activeGroup: '1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel3'],
                                id: '1',
                                activeView: 'panel3',
                            },
                            size: 500,
                        },
                        {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['panel1'],
                                        id: 'group-1',
                                        activeView: 'panel1',
                                    },
                                    size: 500,
                                },
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['panel2'],
                                        id: 'group-2',
                                        activeView: 'panel2',
                                    },
                                    size: 500,
                                },
                            ],
                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.HORIZONTAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },

                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
                panel3: {
                    id: 'panel3',
                    contentComponent: 'default',
                    title: 'panel3',
                },
            },
        });
    });

    test('orthogonal realigment #3', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 500,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
            },
        });

        expect(dockview.orientation).toBe(Orientation.VERTICAL);

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
            position: {
                direction: 'above',
            },
        });

        dockview.addPanel({
            id: 'panel3',
            component: 'default',
            position: {
                direction: 'below',
            },
        });

        expect(dockview.orientation).toBe(Orientation.VERTICAL);

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            activeGroup: '2',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel2'],
                                id: '1',
                                activeView: 'panel2',
                            },
                            size: 333,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: 'group-1',
                                activeView: 'panel1',
                            },
                            size: 333,
                        },
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel3'],
                                id: '2',
                                activeView: 'panel3',
                            },
                            size: 334,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
                panel3: {
                    id: 'panel3',
                    contentComponent: 'default',
                    title: 'panel3',
                },
            },
        });
    });

    test('orthogonal realigment #4', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
            position: {
                direction: 'above',
            },
        });

        expect(dockview.orientation).toBe(Orientation.VERTICAL);

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            activeGroup: '1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                id: '1',
                                activeView: 'panel1',
                            },
                            size: 1000,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 1000,
                orientation: Orientation.VERTICAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
            },
        });
    });

    test('that a empty component has no groups', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        expect(dockview.groups).toHaveLength(0);
    });

    describe('watermark when no grid group is left to show', () => {
        function create() {
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dockview.layout(1000, 1000);
            const panel = dockview.addPanel({
                id: 'one',
                component: 'default',
            });
            return { dockview, panel };
        }

        function watermarks(dockview: DockviewComponent) {
            return dockview.element.querySelectorAll('.dv-watermark-container');
        }

        test('floating the last panel shows the watermark', () => {
            const { dockview, panel } = create();
            expect(watermarks(dockview)).toHaveLength(0);

            dockview.addFloatingGroup(panel);

            expect(panel.group.api.location.type).toBe('floating');
            expect(watermarks(dockview)).toHaveLength(1);
        });

        test('floating the last group shows the watermark', () => {
            const { dockview, panel } = create();
            expect(watermarks(dockview)).toHaveLength(0);

            dockview.addFloatingGroup(panel.group);

            expect(panel.group.api.location.type).toBe('floating');
            expect(watermarks(dockview)).toHaveLength(1);
        });

        test('docking the floating group again removes the watermark', () => {
            const { dockview, panel } = create();
            dockview.addFloatingGroup(panel.group);

            panel.group.api.moveTo({ position: 'right' });

            expect(panel.group.api.location.type).toBe('grid');
            expect(watermarks(dockview)).toHaveLength(0);
        });

        test('maximising a hidden group shows the watermark until it ends', async () => {
            const { dockview, panel } = create();
            dockview.addPanel({
                id: 'two',
                component: 'default',
                position: { direction: 'right' },
            });
            panel.group.api.setVisible(false);
            await Promise.resolve();

            panel.group.api.maximize();
            expect(watermarks(dockview)).toHaveLength(1);

            panel.group.api.exitMaximized();
            expect(watermarks(dockview)).toHaveLength(0);
        });
    });

    test('updateOptions({ createWatermarkComponent }) swaps live watermarks', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        // No groups → dockview-level watermark mounted with the default renderer.
        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(1);
        expect(
            dockview.element.querySelectorAll(
                '.dv-watermark-container .dv-watermark-custom'
            )
        ).toHaveLength(0);

        const customRenderers: HTMLElement[] = [];

        dockview.updateOptions({
            createWatermarkComponent: () => {
                const el = document.createElement('div');
                el.className = 'dv-watermark-custom';
                customRenderers.push(el);
                return {
                    element: el,
                    init: () => {
                        /* noop */
                    },
                };
            },
        });

        // Same dockview-level container, but now wrapping the custom element.
        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(1);
        expect(
            dockview.element.querySelectorAll(
                '.dv-watermark-container .dv-watermark-custom'
            )
        ).toHaveLength(1);
        expect(customRenderers).toHaveLength(1);

        // Toggling back to the default factory disposes the custom one and
        // re-creates the default watermark in place.
        dockview.updateOptions({ createWatermarkComponent: undefined });

        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(1);
        expect(
            dockview.element.querySelectorAll(
                '.dv-watermark-container .dv-watermark-custom'
            )
        ).toHaveLength(0);
    });

    test('removing the last panel of the active group does not leak a watermark', () => {
        // https://github.com/dockview/dockview/issues/1661
        const container = document.createElement('div');

        let created = 0;
        const alive = new Set<number>();

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
            createWatermarkComponent: () => {
                const id = ++created;
                alive.add(id);
                return {
                    element: document.createElement('div'),
                    init: () => {
                        /* noop */
                    },
                    dispose: () => {
                        alive.delete(id);
                    },
                };
            },
        });
        dockview.layout(800, 600);

        for (let i = 1; i <= 3; i++) {
            const panel = dockview.addPanel({
                id: `panel${i}`,
                component: 'default',
            });
            dockview.removePanel(panel);

            // Only the dockview-level watermark should be alive.
            expect(dockview.groups).toHaveLength(0);
            expect(alive.size).toBe(1);
        }
    });

    test('that deserializing an empty layout has zero groups and a watermark', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        expect(dockview.groups).toHaveLength(0);

        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(1);

        dockview.fromJSON({
            grid: {
                orientation: Orientation.HORIZONTAL,
                root: {
                    type: 'branch',
                    data: [],
                },
                height: 100,
                width: 100,
            },
            panels: {},
        });

        expect(dockview.groups).toHaveLength(0);

        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(1);
    });

    test('that deserializing a populated layout removes the watermark', () => {
        // Regression: fromJSON rebuilds the grid via gridview.deserialize(),
        // which does not fire the BaseGrid add events the watermark module
        // reacts to. The watermark mounted while the dockview was empty must
        // still be removed once the restored layout has visible grid groups,
        // otherwise it overlays (and blocks interaction with) the whole layout.
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        // No groups yet → watermark mounted.
        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(1);

        dockview.fromJSON({
            grid: {
                orientation: Orientation.HORIZONTAL,
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1'],
                                activeView: 'panel1',
                                id: '1',
                            },
                            size: 100,
                        },
                    ],
                },
                height: 100,
                width: 100,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
            },
        });

        expect(dockview.groups).toHaveLength(1);

        // Restored layout has a visible grid group → watermark removed.
        expect(
            dockview.element.querySelectorAll('.dv-watermark-container')
        ).toHaveLength(0);
    });

    test('empty', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 800);

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            grid: {
                height: 800,
                width: 1000,
                orientation: Orientation.HORIZONTAL,
                root: {
                    data: [],
                    type: 'branch',
                    size: 800,
                },
            },
            panels: {},
        });
    });

    test('that title and params.title do not conflict', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(100, 100);

        dockview.addPanel({
            id: 'panel1',
            component: 'default',
            title: 'Panel 1',
            params: {
                title: 'Panel 1',
            },
        });

        dockview.addPanel({
            id: 'panel2',
            component: 'default',
            title: 'Panel 2',
        });

        dockview.addPanel({
            id: 'panel3',
            component: 'default',
            params: {
                title: 'Panel 3',
            },
        });

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1', 'panel2', 'panel3'],
                                activeView: 'panel3',
                                id: '1',
                            },
                            size: 100,
                        },
                    ],
                    size: 100,
                },
                width: 100,
                height: 100,
                orientation: 'HORIZONTAL',
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    params: {
                        title: 'Panel 1',
                    },
                    title: 'Panel 1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'Panel 2',
                },
                panel3: {
                    id: 'panel3',
                    contentComponent: 'default',
                    params: {
                        title: 'Panel 3',
                    },
                    title: 'panel3',
                },
            },
            activeGroup: '1',
        });
    });

    test('check dockview component is rendering to the DOM as expected', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(100, 100);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });

        expect(dockview.element.querySelectorAll('.dv-view')).toHaveLength(1);

        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
        });

        expect(dockview.element.querySelectorAll('.dv-view')).toHaveLength(1);

        const panel3 = dockview.addPanel({
            id: 'panel3',
            component: 'default',
        });

        expect(dockview.element.querySelectorAll('.dv-view')).toHaveLength(1);

        dockview.moveGroupOrPanel({
            from: { groupId: panel3.group.id, panelId: panel3.id },
            to: { group: panel3.group, position: 'right' },
        });

        expect(dockview.groups).toHaveLength(2);
        expect(dockview.element.querySelectorAll('.dv-view')).toHaveLength(2);

        dockview.moveGroupOrPanel({
            from: { groupId: panel2.group.id, panelId: panel2.id },
            to: { group: panel3.group, position: 'bottom' },
        });

        expect(dockview.groups).toHaveLength(3);
        expect(dockview.element.querySelectorAll('.dv-view')).toHaveLength(4);

        dockview.moveGroupOrPanel({
            from: { groupId: panel1.group.id, panelId: panel1.id },
            to: { group: panel2.group, position: 'center' },
        });

        expect(dockview.groups).toHaveLength(2);

        expect(dockview.element.querySelectorAll('.dv-view')).toHaveLength(2);
    });

    test('that fromJSON layouts are resized to the current dimensions', async () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        expect(dockview.orientation).toBe(Orientation.HORIZONTAL);

        dockview.layout(1000, 500);

        dockview.fromJSON({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1', 'panel2'],
                                id: 'group-1',
                                activeView: 'panel2',
                            },
                            size: 2000,
                        },
                    ],
                    size: 1000,
                },
                height: 1000,
                width: 2000,
                orientation: Orientation.HORIZONTAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
            },
        });

        expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual({
            activeGroup: 'group-1',
            grid: {
                root: {
                    type: 'branch',
                    data: [
                        {
                            type: 'leaf',
                            data: {
                                views: ['panel1', 'panel2'],
                                id: 'group-1',
                                activeView: 'panel2',
                            },
                            size: 1000,
                        },
                    ],
                    size: 500,
                },
                height: 500,
                width: 1000,
                orientation: Orientation.HORIZONTAL,
            },
            panels: {
                panel1: {
                    id: 'panel1',
                    contentComponent: 'default',
                    title: 'panel1',
                },
                panel2: {
                    id: 'panel2',
                    contentComponent: 'default',
                    title: 'panel2',
                },
            },
        });
    });

    test('that moving the last panel to be floating should leave an empty gridview', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 500);

        const panel1 = dockview.addPanel({
            id: 'panel_1',
            component: 'default',
        });

        expect(
            dockview.element.querySelectorAll('.dv-view-container > .dv-view')
        ).toHaveLength(1);

        dockview.addFloatingGroup(panel1);

        expect(
            dockview.element.querySelectorAll('.dv-view-container > .dv-view')
        ).toHaveLength(0);
    });

    test('that api.setSize applies to the overlay for floating panels', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 500);

        const panel1 = dockview.addPanel({
            id: 'panel_1',
            component: 'default',
            floating: true,
        });

        panel1.api.setSize({ height: 123, width: 256 });

        const items = container.querySelectorAll('.dv-resize-container');
        expect(items).toHaveLength(1);

        const el = items[0] as HTMLElement;

        expect(el.style.height).toBe('123px');
        expect(el.style.width).toBe('256px');
    });

    test('floating overlays share a stacking context with render overlays (issue: positions blocks other floating tabs)', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 500);

        dockview.addPanel({
            id: 'panel_1',
            component: 'default',
            floating: true,
        });

        const overlay = container.querySelector(
            '.dv-resize-container'
        ) as HTMLElement;
        expect(overlay).toBeTruthy();

        const host = overlay.parentElement!;
        expect(host.classList.contains('dv-floating-overlay-host')).toBe(true);

        // Host must share a parent with the OverlayRenderContainer (the shell)
        // so floating overlay z-indexes and `dv-render-overlay` z-indexes
        // resolve in the same stacking context.
        expect(host.parentElement).toBe(
            dockview.overlayRenderContainer.element
        );

        // Host must not live inside `.dv-dockview`, which has
        // `contain: layout` and forms a stacking context that would trap
        // floating z-indexes below shell-level render overlays.
        expect(dockview.element.contains(overlay)).toBe(false);
    });

    test('that external dnd events do not trigger the top-level center dnd target unless empty', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        let events: DockviewDndOverlayEvent[] = [];

        dockview.onUnhandledDragOver((e) => {
            events.push(e);
            e.accept();
        });

        dockview.layout(1000, 500);

        const panel1 = dockview.addPanel({
            id: 'panel_1',
            component: 'default',
        });
        const panel2 = dockview.addPanel({
            id: 'panel_2',
            component: 'default',
            position: { direction: 'right' },
        });

        Object.defineProperty(dockview.element, 'offsetWidth', {
            get: () => 100,
        });
        Object.defineProperty(dockview.element, 'offsetHeight', {
            get: () => 100,
        });

        jest.spyOn(dockview.element, 'getBoundingClientRect').mockReturnValue({
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        } as any);

        // left

        const eventLeft = new KeyboardEvent('dragover');
        Object.defineProperty(eventLeft, 'clientX', {
            get: () => 0,
        });
        Object.defineProperty(eventLeft, 'clientY', {
            get: () => 0,
        });
        fireEvent(dockview.element, eventLeft);

        expect(events[0].nativeEvent).toBe(eventLeft);
        expect(events[0].position).toBe('left');
        expect(events[0].target).toBe('edge');
        expect(events[0].getData).toBe(getPanelData);
        expect(events).toHaveLength(1);

        // right

        const eventRight = new KeyboardEvent('dragover');
        Object.defineProperty(eventRight, 'clientX', {
            get: () => 100,
        });
        Object.defineProperty(eventRight, 'clientY', {
            get: () => 100,
        });
        fireEvent(dockview.element, eventRight);

        expect(events[1].nativeEvent).toBe(eventRight);
        expect(events[1].position).toBe('right');
        expect(events[1].target).toBe('edge');
        expect(events[1].getData).toBe(getPanelData);
        expect(events).toHaveLength(2);

        // top

        const eventTop = new KeyboardEvent('dragover');
        Object.defineProperty(eventTop, 'clientX', {
            get: () => 50,
        });
        Object.defineProperty(eventTop, 'clientY', {
            get: () => 0,
        });
        fireEvent(dockview.element, eventTop);

        expect(events[2].nativeEvent).toBe(eventTop);
        expect(events[2].position).toBe('top');
        expect(events[2].target).toBe('edge');
        expect(events[2].getData).toBe(getPanelData);
        expect(events).toHaveLength(3);

        // top

        const eventBottom = new KeyboardEvent('dragover');
        Object.defineProperty(eventBottom, 'clientX', {
            get: () => 50,
        });
        Object.defineProperty(eventBottom, 'clientY', {
            get: () => 100,
        });
        fireEvent(dockview.element, eventBottom);

        expect(events[3].nativeEvent).toBe(eventBottom);
        expect(events[3].position).toBe('bottom');
        expect(events[3].target).toBe('edge');
        expect(events[3].getData).toBe(getPanelData);
        expect(events).toHaveLength(4);

        // center

        const eventCenter = new KeyboardEvent('dragover');
        Object.defineProperty(eventCenter, 'clientX', {
            get: () => 50,
        });
        Object.defineProperty(eventCenter, 'clientY', {
            get: () => 50,
        });
        fireEvent(dockview.element, eventCenter);

        // expect not to be called for center
        expect(events).toHaveLength(4);

        dockview.removePanel(panel1);
        dockview.removePanel(panel2);

        // center, but empty

        const eventCenter2 = new KeyboardEvent('dragover');
        Object.defineProperty(eventCenter2, 'clientX', {
            get: () => 50,
        });
        Object.defineProperty(eventCenter2, 'clientY', {
            get: () => 50,
        });
        fireEvent(dockview.element, eventCenter2);

        expect(events[4].nativeEvent).toBe(eventCenter2);
        expect(events[4].position).toBe('center');
        expect(events[4].target).toBe('edge');
        expect(events[4].getData).toBe(getPanelData);
        expect(events).toHaveLength(5);
    });

    test('corrupt layout: bad inline view', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'panelA':
                    case 'panelB':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported panel '${options.name}'`);
                }
            },
        });

        dockview.layout(1000, 500);

        let el = dockview.element.querySelector('.dv-view-container');
        expect(el).toBeTruthy();
        expect(el!.childNodes).toHaveLength(0);

        dockview.addPanel({
            id: 'panel_1',
            component: 'panelA',
        });

        expect(dockview.groups).toHaveLength(1);
        expect(dockview.panels).toHaveLength(1);

        el = dockview.element.querySelector('.dv-view-container');
        expect(el).toBeTruthy();
        expect(el!.childNodes.length).toBeGreaterThan(0);

        expect(() => {
            dockview.fromJSON({
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panelA'],
                                    activeView: 'panelA',
                                    id: '1',
                                },
                                size: 841,
                            },
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panelB'],
                                    activeView: 'panelB',
                                    id: '2',
                                },
                                size: 842,
                            },
                        ],
                        size: 530,
                    },
                    width: 1683,
                    height: 530,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {
                    panelA: {
                        id: 'panelA',
                        contentComponent: 'panelA',
                        title: 'Panel A',
                    },
                    panelB: {
                        id: 'panelB',
                        contentComponent: 'somethingBad',
                        title: 'Panel B',
                    },
                },
                activeGroup: '1',
            });
        }).toThrow("unsupported panel 'somethingBad'");

        expect(dockview.groups).toHaveLength(0);
        expect(dockview.panels).toHaveLength(0);

        el = dockview.element.querySelector('.dv-view-container');
        expect(el).toBeTruthy();
        expect(el!.childNodes).toHaveLength(0);
    });

    test('corrupt layout: bad floating view', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'panelA':
                    case 'panelB':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported panel '${options.name}'`);
                }
            },
        });

        dockview.layout(1000, 500);

        let el = dockview.element.querySelector('.dv-view-container');
        expect(el).toBeTruthy();
        expect(el!.childNodes).toHaveLength(0);

        dockview.addPanel({
            id: 'panel_1',
            component: 'panelA',
        });

        dockview.addPanel({
            id: 'panel_2',
            component: 'panelA',
            floating: true,
        });

        expect(dockview.groups).toHaveLength(2);
        expect(dockview.panels).toHaveLength(2);

        el = container.querySelector('.dv-resize-container');
        expect(el).toBeTruthy();

        el = dockview.element.querySelector('.dv-view-container');
        expect(el).toBeTruthy();
        expect(el!.childNodes.length).toBeGreaterThan(0);

        expect(() => {
            dockview.fromJSON({
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panelA'],
                                    activeView: 'panelA',
                                    id: '1',
                                },
                                size: 841,
                            },
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panelB'],
                                    activeView: 'panelB',
                                    id: '2',
                                },
                                size: 842,
                            },
                        ],
                        size: 530,
                    },
                    width: 1683,
                    height: 530,
                    orientation: Orientation.HORIZONTAL,
                },
                floatingGroups: [
                    {
                        data: {
                            views: ['panelC'],
                            activeView: 'panelC',
                            id: '3',
                        },
                        position: { left: 0, top: 0, height: 100, width: 100 },
                    },
                    {
                        data: {
                            views: ['panelD'],
                            activeView: 'panelD',
                            id: '4',
                        },
                        position: { left: 0, top: 0, height: 100, width: 100 },
                    },
                ],
                panels: {
                    panelA: {
                        id: 'panelA',
                        contentComponent: 'panelA',
                        title: 'Panel A',
                    },
                    panelB: {
                        id: 'panelB',
                        contentComponent: 'panelB',
                        title: 'Panel B',
                    },
                    panelC: {
                        id: 'panelC',
                        contentComponent: 'panelC',
                        title: 'Panel C',
                    },
                },
                activeGroup: '1',
            });
        }).toThrow("unsupported panel 'panelC'");

        expect(dockview.groups).toHaveLength(0);
        expect(dockview.panels).toHaveLength(0);

        el = container.querySelector('.dv-resize-container');
        expect(el).toBeFalsy();

        el = dockview.element.querySelector('.dv-view-container');
        expect(el).toBeTruthy();
        expect(el!.childNodes).toHaveLength(0);
    });

    describe('corrupt layout: recovery', () => {
        /**
         * A component whose `createComponent` throws for `'bad'`, so a layout
         * referencing it fails part-way through deserialization — after the
         * groups ahead of it in the grid have already been built.
         */
        function createRecoveryDockview(container: HTMLElement) {
            return new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(
                                `unsupported panel '${options.name}'`
                            );
                    }
                },
            });
        }

        function panelState(
            id: string,
            component: string,
            renderer?: 'always'
        ) {
            return {
                id,
                contentComponent: component,
                title: id,
                ...(renderer ? { renderer } : {}),
            };
        }

        test('removes every panel of a successfully created group, not every other one', () => {
            const container = document.createElement('div');
            const dockview = createRecoveryDockview(container);
            dockview.layout(1000, 500);

            const removed: string[] = [];
            dockview.onDidRemovePanel((panel) => removed.push(panel.id));

            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => {
                    /* silence the expected deserialization warning */
                });

            // Group '1' is fully built (four `always` panels, each attached
            // to the overlay render container) before group '2' throws.
            expect(() => {
                dockview.fromJSON({
                    grid: {
                        root: {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['a1', 'a2', 'a3', 'a4'],
                                        activeView: 'a1',
                                        id: '1',
                                    },
                                    size: 500,
                                },
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['b1'],
                                        activeView: 'b1',
                                        id: '2',
                                    },
                                    size: 500,
                                },
                            ],
                            size: 500,
                        },
                        width: 1000,
                        height: 500,
                        orientation: Orientation.HORIZONTAL,
                    },
                    panels: {
                        a1: panelState('a1', 'default', 'always'),
                        a2: panelState('a2', 'default', 'always'),
                        a3: panelState('a3', 'default', 'always'),
                        a4: panelState('a4', 'default', 'always'),
                        b1: panelState('b1', 'bad'),
                    },
                    activeGroup: '1',
                });
            }).toThrow("unsupported panel 'bad'");

            consoleError.mockRestore();

            expect(dockview.groups).toHaveLength(0);
            expect(dockview.panels).toHaveLength(0);

            // `group.panels` is the live array and `removePanel` splices it;
            // walking it directly skipped a2 and a4, leaving them attached.
            expect(removed.sort()).toEqual(['a1', 'a2', 'a3', 'a4']);

            const overlayRenderContainer = (dockview as any)
                .overlayRenderContainer as OverlayRenderContainer;
            expect(Object.keys((overlayRenderContainer as any).map)).toEqual(
                []
            );
            expect(
                container.querySelectorAll('.dv-render-overlay')
            ).toHaveLength(0);

            dockview.dispose();
        });

        test('leaves edge groups intact so the component stays usable', () => {
            const container = document.createElement('div');
            const dockview = createRecoveryDockview(container);
            dockview.layout(1000, 500);

            dockview.addPanel({ id: 'grid1', component: 'default' });
            dockview.addEdgeGroup('left', { id: 'left-group' });
            dockview.addPanel({
                id: 'edge1',
                component: 'default',
                position: { referenceGroup: 'left-group' },
            });

            const good = dockview.toJSON();
            expect(good.edgeGroups?.left?.group?.views).toEqual(['edge1']);

            const edgeGroup = dockview.getEdgeGroupPanel('left')!;
            expect(edgeGroup).toBeDefined();

            const removedGroups: string[] = [];
            dockview.onDidRemoveGroup((group) => removedGroups.push(group.id));

            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => {
                    /* silence the expected deserialization warning */
                });

            expect(() => {
                dockview.fromJSON({
                    grid: {
                        root: {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['b1'],
                                        activeView: 'b1',
                                        id: '1',
                                    },
                                    size: 1000,
                                },
                            ],
                            size: 500,
                        },
                        width: 1000,
                        height: 500,
                        orientation: Orientation.HORIZONTAL,
                    },
                    panels: {
                        b1: panelState('b1', 'bad'),
                    },
                    activeGroup: '1',
                });
            }).toThrow("unsupported panel 'bad'");

            consoleError.mockRestore();

            // Same post-clear state a successful `fromJSON` of a layout
            // without the edge group leaves: the edge group is still
            // registered, undisposed and empty — it was never a grid group
            // for the recovery to tear down.
            expect(removedGroups).not.toContain('left-group');
            expect(dockview.getEdgeGroupPanel('left')).toBe(edgeGroup);
            expect(edgeGroup.isDisposed).toBe(false);
            expect(edgeGroup.panels).toHaveLength(0);
            expect(dockview.panels).toHaveLength(0);
            expect(dockview.toJSON().edgeGroups?.left?.group?.views).toEqual(
                []
            );

            // The position is still occupied, exactly as after `clear()`...
            expect(() =>
                dockview.addEdgeGroup('left', { id: 'left-group-2' })
            ).toThrow("dockview: edge group already exists at position 'left'");

            // ...and the group still accepts panels.
            dockview.addPanel({
                id: 'edge2',
                component: 'default',
                position: { referenceGroup: 'left-group' },
            });
            expect(edgeGroup.panels.map((panel) => panel.id)).toEqual([
                'edge2',
            ]);

            // A subsequent good restore brings the edge group's panels back.
            dockview.fromJSON(good);
            expect(dockview.getEdgeGroupPanel('left')).toBe(edgeGroup);
            expect(edgeGroup.panels.map((panel) => panel.id)).toEqual([
                'edge1',
            ]);
            expect(dockview.panels.map((panel) => panel.id).sort()).toEqual([
                'edge1',
                'grid1',
            ]);

            // The edge group can still be removed and re-added normally.
            dockview.removeEdgeGroup('left');
            expect(dockview.getEdgeGroupPanel('left')).toBeUndefined();
            expect(() =>
                dockview.addEdgeGroup('left', { id: 'left-group' })
            ).not.toThrow();

            dockview.dispose();
        });
    });

    test('that disableResizing is always true because the shell manages resizing', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'panelA':
                    case 'panelB':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        // The shell is always active and drives layout via watchElementResize,
        // so disableResizing is always true on DockviewComponent.
        expect(dockview.disableResizing).toBeTruthy();
    });

    test('that disableAutoResizing can be enabled', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'panelA':
                    case 'panelB':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            disableAutoResizing: true,
        });

        expect(dockview.disableResizing).toBeTruthy();
    });

    describe('floating groups', () => {
        test('that a floating group can be removed', async () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            expect(dockview.groups).toHaveLength(0);
            const panel = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
                floating: true,
            });
            expect(dockview.groups).toHaveLength(1);

            dockview.removePanel(panel);
            expect(dockview.groups).toHaveLength(0);
        });

        test('floating the last panel of a group fires onDidRemoveGroup for the group it destroys', () => {
            const dockview = createDockview();
            dockview.layout(1000, 500);

            const panel = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const sourceGroup = panel.api.group;

            const events: string[] = [];
            dockview.onDidAddGroup((group) => events.push(`add:${group.id}`));
            dockview.onDidRemoveGroup((group) =>
                events.push(`remove:${group.id}`)
            );

            dockview.addFloatingGroup(panel as DockviewPanel);

            const floatingGroup = panel.api.group;

            // the source group is genuinely gone, not merely emptied
            expect(dockview.groups).toEqual([floatingGroup]);
            expect(dockview.getPanel(sourceGroup.id)).toBeUndefined();

            // ...so its removal is reported, matching the `onDidAddGroup` that
            // announced the floating group it was traded for
            expect(events).toEqual([
                `add:${floatingGroup.id}`,
                `remove:${sourceGroup.id}`,
            ]);

            dockview.dispose();
        });

        test('floating a panel out of a multi-panel group leaves the source group untouched', () => {
            const dockview = createDockview();
            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { referencePanel: 'panel_1', direction: 'within' },
            });
            const sourceGroup = panel1.api.group;

            const removed: string[] = [];
            dockview.onDidRemoveGroup((group) => removed.push(group.id));

            dockview.addFloatingGroup(panel2 as DockviewPanel);

            // the source group still holds panel_1, so nothing was destroyed
            expect(removed).toEqual([]);
            expect(dockview.getPanel(sourceGroup.id)).toBe(sourceGroup);
            expect(sourceGroup.panels.map((p) => p.id)).toEqual(['panel_1']);

            dockview.dispose();
        });

        const createDockview = () =>
            new DockviewComponent(document.createElement('div'), {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

        test('addFloatingGroup keeps the requested position when the container has no layout', () => {
            // jsdom never lays out, so every rect is 0x0 - as in a browser
            // when the dockview sits in a hidden tab.
            const dockview = createDockview();
            dockview.layout(1000, 500);

            const panel = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            dockview.addFloatingGroup(panel, {
                position: { left: 120, top: 80 },
                width: 300,
                height: 200,
            });

            const overlay = dockview.floatingGroups[0].overlay.element;
            expect(overlay.style.left).toBe('120px');
            expect(overlay.style.top).toBe('80px');

            expect(dockview.toJSON().floatingGroups![0].position).toEqual({
                left: 120,
                top: 80,
                width: 300,
                height: 200,
            });

            dockview.dispose();
        });

        test('fromJSON preserves floating group coordinates when the container has no layout', () => {
            const position = { left: 120, top: 80, width: 300, height: 200 };

            const dockview = createDockview();
            dockview.layout(1000, 500);

            dockview.fromJSON({
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel_1'],
                                    activeView: 'panel_1',
                                    id: '1',
                                },
                                size: 1000,
                            },
                        ],
                        size: 500,
                    },
                    width: 1000,
                    height: 500,
                    orientation: Orientation.HORIZONTAL,
                },
                floatingGroups: [
                    {
                        data: {
                            views: ['panel_2'],
                            activeView: 'panel_2',
                            id: '2',
                        },
                        position,
                    },
                ],
                panels: {
                    panel_1: {
                        id: 'panel_1',
                        contentComponent: 'default',
                        title: 'Panel 1',
                    },
                    panel_2: {
                        id: 'panel_2',
                        contentComponent: 'default',
                        title: 'Panel 2',
                    },
                },
                activeGroup: '1',
            });

            expect(dockview.floatingGroups).toHaveLength(1);
            const overlay = dockview.floatingGroups[0].overlay.element;
            expect(overlay.style.left).toBe('120px');
            expect(overlay.style.top).toBe('80px');

            // round-trip: what is persisted is what was restored
            const json = dockview.toJSON();
            expect(json.floatingGroups![0].position).toEqual(position);

            const restored = createDockview();
            restored.layout(1000, 500);
            restored.fromJSON(json);
            expect(restored.toJSON().floatingGroups![0].position).toEqual(
                position
            );

            dockview.dispose();
            restored.dispose();
        });

        test('renders a dedicated title bar by default', () => {
            const dockview = createDockview();
            dockview.layout(1000, 500);

            dockview.addPanel({
                id: 'panel_1',
                component: 'default',
                floating: true,
            });

            const overlay = dockview.floatingGroups[0].overlay.element;
            expect(overlay.querySelector('.dv-floating-titlebar')).toBeTruthy();

            // the overlay stacks the handle above the group via flex column
            expect(
                overlay.classList.contains('dv-resize-container-with-titlebar')
            ).toBeTruthy();

            dockview.dispose();
        });

        test('floatingGroupDragHandle: "tabbar" omits the title bar', () => {
            const dockview = new DockviewComponent(
                document.createElement('div'),
                {
                    createComponent(options) {
                        switch (options.name) {
                            case 'default':
                                return new PanelContentPartTest(
                                    options.id,
                                    options.name
                                );
                            default:
                                throw new Error(`unsupported`);
                        }
                    },
                    floatingGroupDragHandle: 'tabbar',
                }
            );
            dockview.layout(1000, 500);

            dockview.addPanel({
                id: 'panel_1',
                component: 'default',
                floating: true,
            });

            const overlay = dockview.floatingGroups[0].overlay.element;
            expect(overlay.querySelector('.dv-floating-titlebar')).toBeNull();
            expect(
                overlay.classList.contains('dv-resize-container-with-titlebar')
            ).toBeFalsy();

            dockview.dispose();
        });

        test('per-group dragHandle override beats the component option', () => {
            const dockview = createDockview();
            dockview.layout(1000, 500);

            const panel = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            // component default is 'titlebar'; override to 'tabbar' for this group
            dockview.addFloatingGroup(panel.api.group, {
                dragHandle: 'tabbar',
            });

            const overlay = dockview.floatingGroups[0].overlay.element;
            expect(overlay.querySelector('.dv-floating-titlebar')).toBeNull();

            dockview.dispose();
        });

        test('move a floating group of one tab to a new fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id },
                to: { group: panel1.group, position: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a floating group of one tab to an existing fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id },
                to: { group: panel1.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a floating group of one tab to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel3.group.id },
                to: { group: panel2.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        describe('nested floating layout (multi-root)', () => {
            const make = () =>
                new DockviewComponent(document.createElement('div'), {
                    createComponent(options) {
                        switch (options.name) {
                            case 'default':
                                return new PanelContentPartTest(
                                    options.id,
                                    options.name
                                );
                            default:
                                throw new Error(`unsupported`);
                        }
                    },
                });

            test('whole-group move splits a floating window rather than spawning a new one', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });

                expect(dockview.floatingGroups).toHaveLength(1);

                // drag the whole grid group to the right of the floating group
                dockview.moveGroupOrPanel({
                    from: { groupId: panel1.group.id },
                    to: { group: panel2.group, position: 'right' },
                });

                // still a single floating window, now hosting both groups
                expect(dockview.floatingGroups).toHaveLength(1);
                expect(panel1.group.api.location.type).toBe('floating');
                expect(panel2.group.api.location.type).toBe('floating');
                expect(dockview.getGridviewForGroup(panel1.group)).toBe(
                    dockview.getGridviewForGroup(panel2.group)
                );
                expect(dockview.getGridviewForGroup(panel1.group)).not.toBe(
                    (dockview as any).gridview
                );
            });

            test('panel split into a floating window creates a new group inside it', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1a = dockview.addPanel({
                    id: 'panel_1a',
                    component: 'default',
                });
                dockview.addPanel({
                    id: 'panel_1b',
                    component: 'default',
                    position: { referencePanel: 'panel_1a' },
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });

                // split one panel out of the 2-panel grid group into the float
                dockview.moveGroupOrPanel({
                    from: {
                        groupId: panel1a.group.id,
                        panelId: 'panel_1b',
                    },
                    to: { group: panel2.group, position: 'bottom' },
                });

                const movedPanel = dockview.panels.find(
                    (p) => p.id === 'panel_1b'
                )!;
                expect(movedPanel.group.api.location.type).toBe('floating');
                expect(dockview.getGridviewForGroup(movedPanel.group)).toBe(
                    dockview.getGridviewForGroup(panel2.group)
                );
                expect(dockview.floatingGroups).toHaveLength(1);
            });

            test('moving a group out of a multi-group window keeps the window alive', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                // build a 2-group floating window: split panel3's group in
                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: panel2.group, position: 'right' },
                });
                expect(dockview.floatingGroups).toHaveLength(1);
                expect(dockview.getGridviewForGroup(panel3.group)).toBe(
                    dockview.getGridviewForGroup(panel2.group)
                );

                // now move panel3's group back to the main grid (beside panel1)
                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: panel1.group, position: 'right' },
                });

                expect(panel3.group.api.location.type).toBe('grid');
                expect(panel2.group.api.location.type).toBe('floating');
                // the window survived because panel2's group still lives in it
                expect(dockview.floatingGroups).toHaveLength(1);
            });

            test('floating-to-floating move merges windows (source window closes)', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                dockview.addPanel({ id: 'panel_1', component: 'default' });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    floating: true,
                });

                expect(dockview.floatingGroups).toHaveLength(2);

                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: panel2.group, position: 'bottom' },
                });

                // panel3's single-group window closed; both groups now share
                // panel2's window
                expect(dockview.floatingGroups).toHaveLength(1);
                expect(panel2.group.api.location.type).toBe('floating');
                expect(panel3.group.api.location.type).toBe('floating');
                expect(dockview.getGridviewForGroup(panel3.group)).toBe(
                    dockview.getGridviewForGroup(panel2.group)
                );
            });

            test('single-group floating window serializes in the legacy shape', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                dockview.addPanel({ id: 'panel_1', component: 'default' });
                dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });

                const json = dockview.toJSON();
                expect(json.floatingGroups?.length).toBe(1);
                expect(json.floatingGroups![0].data).toBeDefined();
                expect(json.floatingGroups![0].grid).toBeUndefined();
            });

            test('a group can be split into a popout window', async () => {
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group);
                expect(panel1.api.location.type).toBe('popout');

                // drag panel2's group onto the right edge of the popout group
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });

                expect(panel2.api.location.type).toBe('popout');
                expect(dockview.getGridviewForGroup(panel1.group)).toBe(
                    dockview.getGridviewForGroup(panel2.group)
                );
                expect(dockview.getGridviewForGroup(panel1.group)).not.toBe(
                    (dockview as any).gridview
                );

                dockview.dispose();
            });

            test('a multi-group popout window serializes with a nested grid', async () => {
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group);
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });

                const json = dockview.toJSON();
                expect(json.popoutGroups![0].grid).toBeDefined();
                expect(json.popoutGroups![0].data).toBeUndefined();

                dockview.dispose();
            });

            test('closing a popout window after its anchor was moved out relocates the remaining members (no orphan)', async () => {
                const mockWindow = setupMockWindow();
                window.open = () => mockWindow;

                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                // pop out panel1's group, then drag panel2's group into the
                // popout window -> 2-group popout, anchor = panel1's group
                await dockview.addPopoutGroup(panel1.api.group);
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });
                expect(panel1.api.location.type).toBe('popout');
                expect(panel2.api.location.type).toBe('popout');

                // move the ORIGINAL anchor (panel1's group) back to the grid;
                // the window survives and promotes panel2's group as anchor
                dockview.moveGroupOrPanel({
                    from: { groupId: panel1.group.id },
                    to: { group: panel3.group, position: 'right' },
                });
                expect(panel1.api.location.type).toBe('grid');
                expect(panel2.api.location.type).toBe('popout');

                // close the OS window. Before the fix, the teardown keyed off the
                // (departed) original anchor and left panel2's group orphaned in
                // the disposed nested gridview.
                mockWindow.close();

                expect(panel2.api.location.type).toBe('grid');
                expect(dockview.panels).toHaveLength(3);

                // an orphaned group would trip clear() with 'Invalid grid element'
                expect(() => dockview.clear()).not.toThrow();
                expect(dockview.groups).toHaveLength(0);

                dockview.dispose();
            });

            test('DV-43: a non-anchor group in a multi-group popout resolves the popout window popup service, not the main one', async () => {
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group);
                // drag panel2's group into the popout → 2-group popout, anchor
                // is panel1's group
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });

                const mainPopupService = (dockview as any).popupService;
                const anchorService = dockview.getPopupServiceForGroup(
                    panel1.group
                );
                const memberService = dockview.getPopupServiceForGroup(
                    panel2.group
                );

                // the anchor resolves to the popout window's own popup service
                expect(anchorService).not.toBe(mainPopupService);
                // and the non-anchor member shares that same service rather than
                // falling back to the main window's (the DV-43 bug)
                expect(memberService).toBe(anchorService);
                expect(memberService).not.toBe(mainPopupService);

                dockview.dispose();
            });

            test('DV-47: promoting a new anchor re-keys per-window popup-service resolution to the survivor', async () => {
                const mockWindow = setupMockWindow();
                window.open = () => mockWindow;

                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group);
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });

                const mainPopupService = (dockview as any).popupService;
                const popoutService = dockview.getPopupServiceForGroup(
                    panel1.group
                );
                expect(popoutService).not.toBe(mainPopupService);

                // move the ORIGINAL anchor back to the grid → panel2 is promoted
                dockview.moveGroupOrPanel({
                    from: { groupId: panel1.group.id },
                    to: { group: panel3.group, position: 'right' },
                });
                expect(panel1.api.location.type).toBe('grid');
                expect(panel2.api.location.type).toBe('popout');

                // the departed group no longer resolves to the popout
                // service; it uses the main window again
                expect(dockview.getPopupServiceForGroup(panel1.group)).toBe(
                    mainPopupService
                );
                // the promoted anchor still resolves to the same popout service
                expect(dockview.getPopupServiceForGroup(panel2.group)).toBe(
                    popoutService
                );

                // the entry's anchor was reassigned to the survivor
                const entry = (
                    dockview as any
                )._popoutWindowService.findByGroup(panel2.group);
                expect(entry.popoutGroup).toBe(panel2.group);

                dockview.dispose();
            });

            test('closing a multi-group popout whose anchor came from a floating group docks all members to the grid (no split)', async () => {
                const mockWindow = setupMockWindow();
                window.open = () => mockWindow;

                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });
                // panel3 must be placed explicitly in the grid; a position-less
                // add would land in the active (floating) group.
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                // pop the floating group out (captures a floatingBox), then drag
                // panel3's grid group into the popout window -> 2-group popout
                await dockview.addPopoutGroup(panel2.api.group);
                const popoutGroup = dockview.groups.find(
                    (g) => g.api.location.type === 'popout'
                )!;
                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: popoutGroup, position: 'right' },
                });
                expect(panel2.api.location.type).toBe('popout');
                expect(panel3.api.location.type).toBe('popout');

                mockWindow.close();

                // Before the fix the anchor re-floated while the other member
                // docked to the grid, splitting the window across two roots.
                expect(panel2.api.location.type).toBe('grid');
                expect(panel3.api.location.type).toBe('grid');
                expect(dockview.floatingGroups).toHaveLength(0);
                expect(panel1.api.location.type).toBe('grid');

                dockview.dispose();
            });

            test('a globally-configured popoutUrl is recorded on the group and survives serialization', async () => {
                const mockWindow = setupMockWindow();
                window.open = () => mockWindow;

                const dockview = new DockviewComponent(
                    document.createElement('div'),
                    {
                        popoutUrl: '/custom-popout.html',
                        createComponent(options) {
                            switch (options.name) {
                                case 'default':
                                    return new PanelContentPartTest(
                                        options.id,
                                        options.name
                                    );
                                default:
                                    throw new Error(`unsupported`);
                            }
                        },
                    }
                );
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });

                // no per-call popoutUrl -> falls back to the global option
                await dockview.addPopoutGroup(panel1.api.group);

                expect(
                    (panel1.api.location as { popoutUrl?: string }).popoutUrl
                ).toBe('/custom-popout.html');

                const json = dockview.toJSON();
                expect(json.popoutGroups![0].url).toBe('/custom-popout.html');

                dockview.dispose();
            });

            test('backward compatibility: a legacy single-group floating + popout layout (data shape, no grid) restores', async () => {
                jest.useFakeTimers();
                window.open = () => setupMockWindow();

                const dockview = make();
                dockview.layout(1000, 500);

                // A frozen layout in the shape dockview emitted before nested
                // multi-group windows existed: floating/popout groups use the
                // legacy `data` field and no `grid`. Hand-authored (not produced
                // by the current serializer) so it guards old -> new read
                // compatibility against future format changes.
                const legacyLayout = {
                    activeGroup: 'grid-group',
                    grid: {
                        root: {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['p1'],
                                        id: 'grid-group',
                                        activeView: 'p1',
                                    },
                                    size: 1000,
                                },
                            ],
                            size: 500,
                        },
                        height: 500,
                        width: 1000,
                        orientation: Orientation.HORIZONTAL,
                    },
                    panels: {
                        p1: {
                            id: 'p1',
                            contentComponent: 'default',
                            title: 'p1',
                        },
                        p2: {
                            id: 'p2',
                            contentComponent: 'default',
                            title: 'p2',
                        },
                        p3: {
                            id: 'p3',
                            contentComponent: 'default',
                            title: 'p3',
                        },
                    },
                    floatingGroups: [
                        {
                            data: {
                                views: ['p2'],
                                id: 'float-group',
                                activeView: 'p2',
                            },
                            position: {
                                top: 10,
                                left: 10,
                                width: 300,
                                height: 200,
                            },
                        },
                    ],
                    popoutGroups: [
                        {
                            data: {
                                views: ['p3'],
                                id: 'popout-group',
                                activeView: 'p3',
                            },
                            position: {
                                left: 0,
                                top: 0,
                                width: 400,
                                height: 300,
                            },
                        },
                    ],
                } as Parameters<typeof dockview.fromJSON>[0];

                dockview.fromJSON(legacyLayout);

                // popout restoration is queued on a timer
                jest.advanceTimersByTime(200);
                await dockview.popoutRestorationPromise;

                expect(dockview.panels.map((p) => p.id).sort()).toEqual([
                    'p1',
                    'p2',
                    'p3',
                ]);

                const loc = (id: string) =>
                    dockview.panels.find((p) => p.id === id)!.api.location.type;
                expect(loc('p1')).toBe('grid');
                expect(loc('p2')).toBe('floating');
                expect(loc('p3')).toBe('popout');
                expect(dockview.floatingGroups).toHaveLength(1);

                jest.useRealTimers();
                dockview.dispose();
            });

            test('multi-group floating window round-trips through toJSON/fromJSON', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                dockview.addPanel({ id: 'panel_1', component: 'default' });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                // split panel3's group into the floating window
                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: panel2.group, position: 'right' },
                });
                expect(dockview.floatingGroups).toHaveLength(1);

                const json = dockview.toJSON();
                // a multi-group window serializes as a nested grid
                expect(json.floatingGroups![0].grid).toBeDefined();
                expect(json.floatingGroups![0].data).toBeUndefined();

                const restored = make();
                restored.layout(1000, 500);
                restored.fromJSON(json);

                expect(restored.panels).toHaveLength(3);
                expect(restored.floatingGroups).toHaveLength(1);
                const floatingGroups = restored.groups.filter(
                    (g) => g.api.location.type === 'floating'
                );
                expect(floatingGroups).toHaveLength(2);
                expect(restored.getGridviewForGroup(floatingGroups[0])).toBe(
                    restored.getGridviewForGroup(floatingGroups[1])
                );
                expect(
                    restored.getGridviewForGroup(floatingGroups[0])
                ).not.toBe((restored as any).gridview);
            });

            test('z-order and aria-label follow the promoted anchor when the original anchor leaves the window', () => {
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                // build a 2-group floating window; panel2's group is the anchor
                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: panel2.group, position: 'right' },
                });

                const fg = dockview.floatingGroups[0];
                expect(fg.group).toBe(panel2.group);

                // move the original anchor back to the grid; panel3's group is
                // promoted to anchor
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });
                expect(dockview.floatingGroups).toHaveLength(1);
                expect(fg.group).toBe(panel3.group);

                const bringToFront = jest.spyOn(fg.overlay, 'bringToFront');

                // activating the departed group must not raise the window
                panel1.api.setActive();
                panel2.api.setActive();
                expect(bringToFront).not.toHaveBeenCalled();

                // activating the promoted anchor does
                panel3.api.setActive();
                expect(bringToFront).toHaveBeenCalledTimes(1);

                // the dialog's accessible name follows the promoted anchor's
                // active panel, not the departed group's
                expect(fg.overlay.element.getAttribute('aria-label')).toBe(
                    'panel_3'
                );
                dockview.addPanel({
                    id: 'panel_4',
                    component: 'default',
                    title: 'departed',
                    position: { referenceGroup: panel2.group },
                });
                expect(fg.overlay.element.getAttribute('aria-label')).toBe(
                    'panel_3'
                );
                dockview.addPanel({
                    id: 'panel_5',
                    component: 'default',
                    title: 'promoted',
                    position: { referenceGroup: panel3.group },
                });
                expect(fg.overlay.element.getAttribute('aria-label')).toBe(
                    'promoted'
                );
            });

            test('the floating title bar retargets when its anchor group leaves the window', () => {
                const dockview = make(); // default dragHandle is 'titlebar'
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    floating: true,
                });
                const panel3 = dockview.addPanel({
                    id: 'panel_3',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                // build a 2-group floating window; panel2's group is the anchor
                dockview.moveGroupOrPanel({
                    from: { groupId: panel3.group.id },
                    to: { group: panel2.group, position: 'right' },
                });

                const fg = dockview.floatingGroups[0];
                expect(fg.group).toBe(panel2.group);

                const titlebar = fg.overlay.element.querySelector(
                    '.dv-floating-titlebar'
                ) as HTMLElement;
                expect(titlebar).toBeTruthy();

                // move the original anchor back to the grid; the window survives
                // and promotes panel3's group as the new anchor
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });
                expect(dockview.floatingGroups).toHaveLength(1);
                expect(fg.group).toBe(panel3.group);

                // dragging the title bar now targets the promoted anchor, not
                // the departed original group
                const groupDragEvents: GroupDragEvent[] = [];
                dockview.onWillDragGroup((event) =>
                    groupDragEvents.push(event)
                );

                // shift+drag is the title bar's redock gesture; jsdom's
                // DragEvent ctor drops shiftKey, so set it explicitly
                const event = new Event('dragstart') as DragEvent;
                Object.defineProperty(event, 'shiftKey', { value: true });
                fireEvent(titlebar, event);

                expect(groupDragEvents).toHaveLength(1);
                expect(groupDragEvents[0].group).toBe(panel3.group);

                dockview.dispose();
            });

            test('restoring a blocked multi-group popout docks every member into the grid', async () => {
                jest.useFakeTimers();
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                const panel2 = dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group);
                // split panel2's group into the popout -> 2-group popout window
                dockview.moveGroupOrPanel({
                    from: { groupId: panel2.group.id },
                    to: { group: panel1.group, position: 'right' },
                });

                const state = dockview.toJSON();
                expect(state.popoutGroups![0].grid).toBeDefined();

                // the browser blocks the popout when the layout is restored
                (window as any).open = () => null;

                dockview.clear();
                dockview.fromJSON(state);
                jest.advanceTimersByTime(500);
                await dockview.popoutRestorationPromise;

                // both groups fell back into the grid; nothing is lost or
                // orphaned
                expect(dockview.panels.map((p) => p.id).sort()).toEqual([
                    'panel_1',
                    'panel_2',
                ]);
                expect(
                    dockview.groups.filter(
                        (g) => g.api.location.type === 'popout'
                    )
                ).toHaveLength(0);
                // both members landed in the main grid (a hidden reference
                // ghost group may also linger, as with single-group restore)
                expect(
                    dockview.groups.filter(
                        (g) => g.api.location.type === 'grid'
                    ).length
                ).toBeGreaterThanOrEqual(2);

                expect(() => dockview.clear()).not.toThrow();
                expect(dockview.groups).toHaveLength(0);

                jest.useRealTimers();
            });

            test('popoutRestorationPromise waits for the window to finish opening', async () => {
                jest.useFakeTimers();
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group);
                const state = dockview.toJSON();

                // Hold the restored window's `load` back, so the popout is
                // still in flight when the restoration timer has run.
                const deferred = setupDeferredMockWindow();
                (window as any).open = () => deferred.window;

                dockview.clear();
                dockview.fromJSON(state);
                jest.advanceTimersByTime(500);

                let settled = false;
                const restored = dockview.popoutRestorationPromise.then(() => {
                    settled = true;
                });

                // the timer has fired, but the window has not loaded yet
                for (let i = 0; i < 10; i++) {
                    await Promise.resolve();
                }
                expect(settled).toBe(false);
                expect(
                    dockview.groups.filter(
                        (group) => group.api.location.type === 'popout'
                    )
                ).toHaveLength(0);

                deferred.load();
                await restored;

                expect(settled).toBe(true);
                expect(
                    dockview.groups.filter(
                        (group) => group.api.location.type === 'popout'
                    )
                ).toHaveLength(1);

                jest.useRealTimers();
            });

            test('a popout URL the guard refuses leaves the layout untouched', async () => {
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                const before = dockview.groups.length;

                // A packaged desktop shell can serve the app from a custom
                // protocol (`tauri://localhost` on macOS / Linux), which the
                // same-origin guard refuses.
                const result = await dockview.addPopoutGroup(panel1.api.group, {
                    popoutUrl: 'tauri://localhost/popout.html',
                });

                expect(result).toBe(false);
                expect(dockview.groups).toHaveLength(before);
                expect(panel1.api.location.type).toBe('grid');
                expect(panel1.api.isVisible).toBe(true);

                dockview.dispose();
            });

            test('restoring a popout whose URL the guard refuses docks it into the grid', async () => {
                jest.useFakeTimers();
                window.open = () => setupMockWindow();
                const dockview = make();
                dockview.layout(1000, 500);

                const panel1 = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
                dockview.addPanel({
                    id: 'panel_2',
                    component: 'default',
                    position: { referencePanel: 'panel_1', direction: 'right' },
                });

                await dockview.addPopoutGroup(panel1.api.group, {
                    popoutUrl: '/popout.html',
                });

                const state = dockview.toJSON();
                expect(state.popoutGroups![0].url).toBe('/popout.html');

                // The same layout reopened where the app is served from a
                // custom protocol: the guard refuses the URL before the window
                // is ever requested, so the blocked-popup fallback never runs.
                state.popoutGroups![0].url = 'tauri://localhost/popout.html';

                dockview.clear();
                dockview.fromJSON(state);
                jest.advanceTimersByTime(500);
                await dockview.popoutRestorationPromise;

                expect(dockview.panels.map((p) => p.id).sort()).toEqual([
                    'panel_1',
                    'panel_2',
                ]);
                expect(
                    dockview.groups.filter(
                        (group) => group.api.location.type === 'popout'
                    )
                ).toHaveLength(0);

                // the refused group must not linger registered-but-unparented,
                // which would render nothing while still serializing
                expect(
                    dockview.groups.filter(
                        (group) => !dockview.element.contains(group.element)
                    )
                ).toHaveLength(0);

                expect(() => dockview.clear()).not.toThrow();

                jest.useRealTimers();
            });

            describe('placing groups relative to a floating / popout reference', () => {
                // Every registered group must live in exactly the gridview
                // that owns it; a group with no element in any grid is the
                // dangling-group failure mode.
                const expectNoDanglingGroups = (
                    dockview: DockviewComponent
                ) => {
                    for (const group of dockview.groups) {
                        if (group.api.location.type === 'edge') {
                            continue;
                        }
                        expect(
                            dockview
                                .getGridviewForGroup(group)
                                .element.contains(group.element)
                        ).toBe(true);
                    }
                };

                test('a tab-group edge drop onto a floating group splits the floating window, not the main grid', () => {
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    dockview.addPanel({ id: 'panel_2', component: 'default' });
                    dockview.addPanel({ id: 'panel_3', component: 'default' });
                    const floatingPanel = dockview.addPanel({
                        id: 'floating_1',
                        component: 'default',
                        floating: true,
                    });

                    const panel1 = dockview.getGroupPanel('panel_1')!;
                    const panel2 = dockview.getGroupPanel('panel_2')!;
                    const sourceGroup = panel1.group;
                    const tabGroup = sourceGroup.model.createTabGroup({
                        label: 'Feature',
                    });
                    sourceGroup.model.addPanelToTabGroup(
                        tabGroup.id,
                        'panel_1'
                    );
                    sourceGroup.model.addPanelToTabGroup(
                        tabGroup.id,
                        'panel_2'
                    );

                    const mainGridview = (dockview as any).gridview as Gridview;
                    const floatingGridview = dockview.getGridviewForGroup(
                        floatingPanel.group
                    );
                    expect(floatingGridview).not.toBe(mainGridview);

                    dockview.moveGroupOrPanel({
                        from: {
                            groupId: sourceGroup.id,
                            tabGroupId: tabGroup.id,
                        },
                        to: { group: floatingPanel.group, position: 'right' },
                    });

                    expect(panel1.group).toBe(panel2.group);
                    expect(panel1.group).not.toBe(floatingPanel.group);
                    expect(panel1.group.api.location.type).toBe('floating');
                    expect(dockview.getGridviewForGroup(panel1.group)).toBe(
                        floatingGridview
                    );
                    expect(
                        floatingGridview.element.contains(panel1.group.element)
                    ).toBe(true);
                    expect(
                        mainGridview.element.contains(panel1.group.element)
                    ).toBe(false);
                    expect(dockview.floatingGroups).toHaveLength(1);
                    expect(panel1.group.model.getTabGroups()[0].label).toBe(
                        'Feature'
                    );
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });

                test('a tab-group edge drop onto a popout group splits the popout window, not the main grid', async () => {
                    window.open = () => setupMockWindow();
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    dockview.addPanel({ id: 'panel_2', component: 'default' });
                    dockview.addPanel({ id: 'panel_3', component: 'default' });
                    const popoutPanel = dockview.addPanel({
                        id: 'popout_1',
                        component: 'default',
                        position: {
                            referencePanel: 'panel_1',
                            direction: 'right',
                        },
                    });
                    await dockview.addPopoutGroup(popoutPanel.api.group);
                    expect(popoutPanel.api.location.type).toBe('popout');

                    const panel1 = dockview.getGroupPanel('panel_1')!;
                    const panel2 = dockview.getGroupPanel('panel_2')!;
                    const sourceGroup = panel1.group;
                    const tabGroup = sourceGroup.model.createTabGroup({
                        label: 'Feature',
                    });
                    sourceGroup.model.addPanelToTabGroup(
                        tabGroup.id,
                        'panel_1'
                    );
                    sourceGroup.model.addPanelToTabGroup(
                        tabGroup.id,
                        'panel_2'
                    );

                    const mainGridview = (dockview as any).gridview as Gridview;
                    const popoutGridview = dockview.getGridviewForGroup(
                        popoutPanel.group
                    );
                    expect(popoutGridview).not.toBe(mainGridview);

                    dockview.moveGroupOrPanel({
                        from: {
                            groupId: sourceGroup.id,
                            tabGroupId: tabGroup.id,
                        },
                        to: { group: popoutPanel.group, position: 'bottom' },
                    });

                    expect(panel1.group).toBe(panel2.group);
                    expect(panel1.group).not.toBe(popoutPanel.group);
                    expect(panel1.group.api.location.type).toBe('popout');
                    expect(dockview.getGridviewForGroup(panel1.group)).toBe(
                        popoutGridview
                    );
                    expect(
                        popoutGridview.element.contains(panel1.group.element)
                    ).toBe(true);
                    expect(
                        mainGridview.element.contains(panel1.group.element)
                    ).toBe(false);
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });

                test('addPanel relative to a popout group with a direction splits the popout window', async () => {
                    window.open = () => setupMockWindow();
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    const popoutPanel = dockview.addPanel({
                        id: 'popout_1',
                        component: 'default',
                        position: {
                            referencePanel: 'panel_1',
                            direction: 'right',
                        },
                    });
                    await dockview.addPopoutGroup(popoutPanel.api.group);
                    expect(popoutPanel.api.location.type).toBe('popout');

                    const mainGridview = (dockview as any).gridview as Gridview;
                    const popoutGridview = dockview.getGridviewForGroup(
                        popoutPanel.group
                    );
                    const mainGroupCount = dockview.groups.filter((group) =>
                        mainGridview.element.contains(group.element)
                    ).length;

                    const added = dockview.addPanel({
                        id: 'panel_2',
                        component: 'default',
                        position: {
                            referenceGroup: popoutPanel.group,
                            direction: 'right',
                        },
                    });

                    expect(added.group).not.toBe(popoutPanel.group);
                    expect(added.api.location.type).toBe('popout');
                    expect(dockview.getGridviewForGroup(added.group)).toBe(
                        popoutGridview
                    );
                    expect(
                        popoutGridview.element.contains(added.group.element)
                    ).toBe(true);
                    expect(
                        mainGridview.element.contains(added.group.element)
                    ).toBe(false);
                    expect(
                        dockview.groups.filter((group) =>
                            mainGridview.element.contains(group.element)
                        )
                    ).toHaveLength(mainGroupCount);
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });

                test('addPanel relative to the second member of a popout window does not throw or leave a dangling group', async () => {
                    window.open = () => setupMockWindow();
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    const popoutPanel = dockview.addPanel({
                        id: 'popout_1',
                        component: 'default',
                        position: {
                            referencePanel: 'panel_1',
                            direction: 'right',
                        },
                    });
                    const second = dockview.addPanel({
                        id: 'popout_2',
                        component: 'default',
                        position: {
                            referencePanel: 'panel_1',
                            direction: 'right',
                        },
                    });
                    await dockview.addPopoutGroup(popoutPanel.api.group);
                    dockview.moveGroupOrPanel({
                        from: { groupId: second.group.id },
                        to: { group: popoutPanel.group, position: 'right' },
                    });
                    expect(second.api.location.type).toBe('popout');

                    const popoutGridview = dockview.getGridviewForGroup(
                        popoutPanel.group
                    );
                    const groupCount = dockview.groups.length;

                    let added: IDockviewPanel | undefined;
                    expect(() => {
                        added = dockview.addPanel({
                            id: 'popout_3',
                            component: 'default',
                            position: {
                                referenceGroup: second.group,
                                direction: 'right',
                            },
                        });
                    }).not.toThrow();

                    expect(dockview.groups).toHaveLength(groupCount + 1);
                    expect(added!.api.location.type).toBe('popout');
                    expect(dockview.getGridviewForGroup(added!.group)).toBe(
                        popoutGridview
                    );
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });

                test('addPanel relative to a floating group with a direction splits the floating window', () => {
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    const floatingPanel = dockview.addPanel({
                        id: 'floating_1',
                        component: 'default',
                        floating: true,
                    });
                    const floatingGridview = dockview.getGridviewForGroup(
                        floatingPanel.group
                    );

                    const added = dockview.addPanel({
                        id: 'panel_2',
                        component: 'default',
                        position: {
                            referenceGroup: floatingPanel.group,
                            direction: 'below',
                        },
                    });

                    expect(added.group).not.toBe(floatingPanel.group);
                    expect(added.api.location.type).toBe('floating');
                    expect(dockview.getGridviewForGroup(added.group)).toBe(
                        floatingGridview
                    );
                    expect(dockview.floatingGroups).toHaveLength(1);
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });

                test('addGroup relative to a floating group with a direction places it inside the floating window', () => {
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    const floatingPanel = dockview.addPanel({
                        id: 'floating_1',
                        component: 'default',
                        floating: true,
                    });

                    const mainGridview = (dockview as any).gridview as Gridview;
                    const floatingGridview = dockview.getGridviewForGroup(
                        floatingPanel.group
                    );

                    const group = dockview.addGroup({
                        referenceGroup: floatingPanel.group,
                        direction: 'right',
                    });

                    expect(group.api.location.type).toBe('floating');
                    expect(dockview.getGridviewForGroup(group)).toBe(
                        floatingGridview
                    );
                    expect(
                        floatingGridview.element.contains(group.element)
                    ).toBe(true);
                    expect(mainGridview.element.contains(group.element)).toBe(
                        false
                    );
                    expect(dockview.floatingGroups).toHaveLength(1);
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });

                test('addGroup relative to a popout group with a direction places it inside the popout window', async () => {
                    window.open = () => setupMockWindow();
                    const dockview = make();
                    dockview.layout(1000, 500);

                    dockview.addPanel({ id: 'panel_1', component: 'default' });
                    const popoutPanel = dockview.addPanel({
                        id: 'popout_1',
                        component: 'default',
                        position: {
                            referencePanel: 'panel_1',
                            direction: 'right',
                        },
                    });
                    await dockview.addPopoutGroup(popoutPanel.api.group);

                    const mainGridview = (dockview as any).gridview as Gridview;
                    const popoutGridview = dockview.getGridviewForGroup(
                        popoutPanel.group
                    );

                    const group = dockview.addGroup({
                        referenceGroup: popoutPanel.group,
                        direction: 'below',
                    });

                    expect(group.api.location.type).toBe('popout');
                    expect(dockview.getGridviewForGroup(group)).toBe(
                        popoutGridview
                    );
                    expect(popoutGridview.element.contains(group.element)).toBe(
                        true
                    );
                    expect(mainGridview.element.contains(group.element)).toBe(
                        false
                    );
                    expectNoDanglingGroups(dockview);

                    dockview.dispose();
                });
            });
        });

        test('move a floating group of many tabs to a new fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id },
                to: { group: panel1.group, position: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a floating group of many tabs to an existing fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id },
                to: { group: panel1.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a floating group of many tabs to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            const panel4 = dockview.addPanel({
                id: 'panel_4',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(panel4.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(4);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id },
                to: { group: panel4.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(panel4.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(4);
        });

        test('move a floating tab of one tab to a new fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: panel2.id },
                to: { group: panel1.group, position: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a floating tab of one tab to an existing fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: panel2.id },
                to: { group: panel1.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a floating tab of one tab to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel3.group.id, panelId: panel3.id },
                to: { group: panel2.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a floating tab of many tabs to a new fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: panel2.id },
                to: { group: panel1.group, position: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a floating tab of many tabs to an existing fixed group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: panel2.id },
                to: { group: panel1.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a floating tab of many tabs to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            const panel4 = dockview.addPanel({
                id: 'panel_4',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(panel4.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(4);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: panel2.id },
                to: { group: panel4.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(panel4.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(4);
        });

        test('move a fixed tab of one tab to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel1.group.id, panelId: panel1.id },
                to: { group: panel3.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('floating');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a fixed tab of many tabs to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel1.group.id, panelId: panel1.id },
                to: { group: panel3.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('floating');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a fixed group of one tab to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel1.group.id },
                to: { group: panel3.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('floating');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a fixed group of many tabs to an existing floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                floating: true,
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel1.group.id },
                to: { group: panel3.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('floating');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(3);
        });

        test('move a fixed tab of one tab to a new floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            dockview.addFloatingGroup(panel2);

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a fixed tab of many tabs to a new floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(2);

            dockview.addFloatingGroup(panel2);

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a fixed group of one tab to a new floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            dockview.addFloatingGroup(panel2.group);

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);
        });

        test('move a fixed group of many tabs to a new floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(2);

            dockview.addFloatingGroup(panel2.group);

            expect(panel1.group.api.location.type).toBe('floating');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(2);
        });

        test('component should remain visible when moving from floating back to new grid group (GitHub issue #996)', () => {
            const container = document.createElement('div');
            container.style.width = '800px';
            container.style.height = '600px';
            document.body.appendChild(container);

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    const element = document.createElement('div');
                    element.innerHTML = `<div class="test-content-${options.id}">Test Content: ${options.id}</div>`;
                    element.style.background = 'lightblue';
                    element.style.padding = '10px';
                    return new PanelContentPartTest(options.id, options.name);
                },
            });

            dockview.layout(800, 600);

            try {
                const panel = dockview.addPanel({
                    id: 'test-panel',
                    component: 'default',
                });

                expect(panel.api.location.type).toBe('grid');

                dockview.addFloatingGroup(panel, {
                    position: {
                        bottom: 50,
                        right: 50,
                    },
                    width: 400,
                    height: 300,
                });

                expect(panel.api.location.type).toBe('floating');

                // Move back to grid using addGroup + moveTo pattern (reproducing user's exact issue)
                const addGroup = dockview.addGroup();
                panel.api.moveTo({ group: addGroup });

                expect(panel.api.location.type).toBe('grid');

                const panel2 = dockview.addPanel({
                    id: 'panel-2',
                    component: 'default',
                    floating: true,
                });

                const group2 = dockview.addGroup();
                panel2.api.moveTo({ group: group2 });

                expect(panel2.api.location.type).toBe('grid');
            } finally {
                dockview.dispose();
                if (container.parentElement) {
                    container.parentElement.removeChild(container);
                }
            }
        });
    });

    describe('popout group', () => {
        beforeEach(() => {
            jest.spyOn(window, 'open').mockReturnValue(
                fromPartial<Window>({
                    document: fromPartial<Document>({
                        body: document.createElement('body'),
                        createElement: (tag: string) =>
                            document.createElement(tag),
                        visibilityState: 'visible',
                        addEventListener: jest.fn(),
                        removeEventListener: jest.fn(),
                    }),
                    focus: jest.fn(),
                    requestAnimationFrame: (cb: FrameRequestCallback) =>
                        window.requestAnimationFrame(cb),
                    addEventListener: jest
                        .fn()
                        .mockImplementation((name, cb) => {
                            if (name === 'load') {
                                cb();
                            }
                        }),
                    removeEventListener: jest.fn(),
                    close: jest.fn(),
                })
            );
        });

        test('deserailize popout with no reference group', async () => {
            jest.useRealTimers();

            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 1000,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.VERTICAL,
                },
                popoutGroups: [
                    {
                        data: {
                            views: ['panel2'],
                            id: 'group-2',
                            activeView: 'panel2',
                        },
                        position: null,
                    },
                ],
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        title: 'panel1',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                    },
                },
            });

            await new Promise((resolve) => setTimeout(resolve, 0));

            const panel2 = dockview.api.getPanel('panel2');

            const windowObject =
                panel2?.api.location.type === 'popout'
                    ? panel2?.api.location.getWindow()
                    : undefined;

            expect(windowObject).toBeTruthy();

            windowObject!.close();
        });

        test('issue #851: fromJSON popout restoration is cancelled on dispose', async () => {
            jest.useFakeTimers();
            try {
                const container = document.createElement('div');

                const openSpy = jest.fn().mockImplementation(() => {
                    return setupMockWindow();
                });
                window.open = openSpy;

                const dockview = new DockviewComponent(container, {
                    createComponent(options) {
                        switch (options.name) {
                            case 'default':
                                return new PanelContentPartTest(
                                    options.id,
                                    options.name
                                );
                            default:
                                throw new Error(`unsupported`);
                        }
                    },
                });

                dockview.layout(1000, 1000);

                dockview.fromJSON({
                    activeGroup: 'group-1',
                    grid: {
                        root: {
                            type: 'branch',
                            data: [
                                {
                                    type: 'leaf',
                                    data: {
                                        views: ['panel1'],
                                        id: 'group-1',
                                        activeView: 'panel1',
                                    },
                                    size: 1000,
                                },
                            ],
                            size: 1000,
                        },
                        height: 1000,
                        width: 1000,
                        orientation: Orientation.VERTICAL,
                    },
                    popoutGroups: [
                        {
                            data: {
                                views: ['panel2'],
                                id: 'group-2',
                                activeView: 'panel2',
                            },
                            position: null,
                        },
                    ],
                    panels: {
                        panel1: {
                            id: 'panel1',
                            contentComponent: 'default',
                            title: 'panel1',
                        },
                        panel2: {
                            id: 'panel2',
                            contentComponent: 'default',
                            title: 'panel2',
                        },
                    },
                });

                // Dispose before the popout-restoration timer has had a chance
                // to fire. This simulates the React StrictMode mount -> dispose
                // -> remount sequence that triggers issue #851.
                expect(openSpy).not.toHaveBeenCalled();
                dockview.dispose();

                // Advance any timers and microtasks. With the fix in place the
                // queued popout restoration is cancelled in dispose() and the
                // guard inside the timeout body short-circuits any survivors,
                // so window.open must not be called.
                jest.runAllTimers();
                await Promise.resolve();
                jest.runAllTimers();

                expect(openSpy).not.toHaveBeenCalled();

                // The restoration promise should still resolve cleanly so
                // callers awaiting it don't hang.
                await dockview.popoutRestorationPromise;
            } finally {
                jest.useRealTimers();
            }
        });

        test('grid -> floating -> popout -> popout closed', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('grid');
            expect(panel3.api.location.type).toBe('grid');

            dockview.addFloatingGroup(panel2);

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('floating');
            expect(panel3.api.location.type).toBe('grid');

            await dockview.addPopoutGroup(panel2);

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('popout');
            expect(panel3.api.location.type).toBe('grid');

            const windowObject =
                panel2.api.location.type === 'popout'
                    ? panel2.api.location.getWindow()
                    : undefined;
            expect(windowObject).toBeTruthy();

            windowObject!.close();

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('floating');
            expect(panel3.api.location.type).toBe('grid');
        });

        test('grid -> floating -> popout -> floating', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('grid');
            expect(panel3.api.location.type).toBe('grid');

            dockview.addFloatingGroup(panel2.group);

            expect(panel1.api.location.type).toBe('floating');
            expect(panel2.api.location.type).toBe('floating');
            expect(panel3.api.location.type).toBe('grid');

            await dockview.addPopoutGroup(panel2.group);

            expect(panel1.api.location.type).toBe('popout');
            expect(panel2.api.location.type).toBe('popout');
            expect(panel3.api.location.type).toBe('grid');

            dockview.addFloatingGroup(panel2.group);

            expect(panel1.api.location.type).toBe('floating');
            expect(panel2.api.location.type).toBe('floating');
            expect(panel3.api.location.type).toBe('grid');

            await dockview.addPopoutGroup(panel2.group);

            expect(panel1.api.location.type).toBe('popout');
            expect(panel2.api.location.type).toBe('popout');
            expect(panel3.api.location.type).toBe('grid');

            panel2.group.api.moveTo({ group: panel3.group });

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('grid');
            expect(panel3.api.location.type).toBe('grid');
        });

        test('that panel is rendered when moving from popout to new group', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                renderer: 'always',
            });

            await dockview.addPopoutGroup(panel2);
            panel2.api.moveTo({ group: panel1.api.group, position: 'right' });

            expect(
                panel2.group.element.querySelectorAll(
                    '.dv-content-container > .testpanel-panel_2'
                )
            ).toHaveLength(1);

            await dockview.addPopoutGroup(panel3);
            panel3.api.moveTo({ group: panel1.api.group, position: 'right' });

            // Query from `container` because the overlay render container is
            // anchored to the shell element (parent of dockview.element).
            expect(
                container.querySelectorAll(
                    '.dv-render-overlay > .testpanel-panel_3'
                )
            ).toHaveLength(1);
            expect(
                panel2.group.element.querySelectorAll(
                    '.dv-content-container > .testpanel-panel_3'
                )
            ).toHaveLength(0);
        });

        test('move popout group of 1 panel inside grid', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { direction: 'right' },
            });

            await dockview.addPopoutGroup(panel2);

            panel2.api.moveTo({ position: 'top', group: panel3.group });

            expect(dockview.panels).toHaveLength(3);
            expect(dockview.groups).toHaveLength(3);
        });

        // Regression test for issue #1004: when a single-panel popout group is
        // dragged back into the dock as a panel (not as the whole group), the
        // empty reference group it left in the grid gets cascade-removed by
        // doRemoveGroup. The popout branch of moveGroupOrPanel used to compute
        // the target grid location before that cascade-removal, which left a
        // stale index that either misplaced the panel or threw "Invalid index"
        // at the far edge.
        const collectGridPanelOrder = (gridRoot: any): string[] => {
            const result: string[] = [];
            const walk = (node: any): void => {
                if (node.type === 'leaf') {
                    for (const view of node.data.views) {
                        result.push(view);
                    }
                } else if (node.type === 'branch') {
                    for (const child of node.data) {
                        walk(child);
                    }
                }
            };
            walk(gridRoot);
            return result;
        };

        test('moving the active panel out of a single-panel popout keeps it active without events', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });
            await dockview.addPopoutGroup(panel2);
            panel2.api.setActive();
            expect(panel2.api.isActive).toBe(true);

            const active: boolean[] = [];
            panel2.api.onDidActiveChange((event) =>
                active.push(event.isActive)
            );
            panel2.api.moveTo({ group: panel1.api.group, position: 'right' });

            expect(panel2.api.location.type).toBe('grid');
            expect(panel2.api.isActive).toBe(true);
            expect(dockview.activeGroup).toBe(panel2.api.group);
            expect(active).toEqual([]);
        });

        test('issue #1004: panel from single-panel popout lands at correct index past original slot', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });
            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { direction: 'right' },
            });
            dockview.addPanel({
                id: 'panel_4',
                component: 'default',
                position: { direction: 'right' },
            });

            // Pop out panel_2 (sole panel in its group, so the whole group is
            // popped out and the original slot becomes an empty invisible
            // reference group in the main grid).
            await dockview.addPopoutGroup(panel2);
            expect(panel2.api.location.type).toBe('popout');

            // Drop the panel back onto the right edge of panel_3's group,
            // a neighbor following the original slot. Pre-fix this placed the
            // new group after panel_4 instead of between panel_3 and panel_4.
            panel2.api.moveTo({
                group: panel3.api.group,
                position: 'right',
            });

            expect(panel2.api.location.type).toBe('grid');
            expect(dockview.panels).toHaveLength(4);
            // The empty popout reference group should have been cleaned up.
            expect(dockview.groups).toHaveLength(4);

            const gridOrder = collectGridPanelOrder(
                JSON.parse(JSON.stringify(dockview.toJSON())).grid.root
            );
            expect(gridOrder).toEqual([
                'panel_1',
                'panel_3',
                'panel_2',
                'panel_4',
            ]);
        });

        test('issue #1004: panel from single-panel popout dropped past far edge does not throw', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });
            dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { direction: 'right' },
            });
            const panel4 = dockview.addPanel({
                id: 'panel_4',
                component: 'default',
                position: { direction: 'right' },
            });

            await dockview.addPopoutGroup(panel2);
            expect(panel2.api.location.type).toBe('popout');

            // Drop on the far right edge. Pre-fix this threw "Invalid index"
            // because the stale target index pointed past the end of the grid
            // after the empty reference group was cascade-removed.
            expect(() =>
                panel2.api.moveTo({
                    group: panel4.api.group,
                    position: 'right',
                })
            ).not.toThrow();

            expect(panel2.api.location.type).toBe('grid');
            expect(dockview.panels).toHaveLength(4);
            expect(dockview.groups).toHaveLength(4);

            const gridOrder = collectGridPanelOrder(
                JSON.parse(JSON.stringify(dockview.toJSON())).grid.root
            );
            expect(gridOrder).toEqual([
                'panel_1',
                'panel_3',
                'panel_4',
                'panel_2',
            ]);
        });

        test('add a popout group', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(1);
            expect(dockview.panels).toHaveLength(2);

            const events: SizeEvent[] = [];

            panel2.api.onDidDimensionsChange((event) => {
                events.push(event);
            });

            const originalGroup = panel2.group;

            expect(await dockview.addPopoutGroup(panel2.group)).toBeTruthy();

            expect(events).toEqual([{ height: 2000, width: 1000 }]);

            expect(originalGroup.api.location.type).toBe('grid');
            expect(originalGroup.api.isVisible).toBeFalsy();

            expect(panel1.group.api.location.type).toBe('popout');
            expect(panel2.group.api.location.type).toBe('popout');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(2);

            if (panel2.api.location.type !== 'popout') {
                fail('unexpected');
            }
            const alternativeWindow = panel2.api.location.getWindow();
            alternativeWindow.dispatchEvent(new Event('resize'));

            expect(events).toEqual([
                { height: 2000, width: 1000 },
                { height: 2001, width: 1001 },
            ]);
        });

        test('popout / floating layouts', async () => {
            jest.useRealTimers();
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            let panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            let panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            let panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
            });

            let panel4 = dockview.addPanel({
                id: 'panel_4',
                component: 'default',
            });

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('grid');
            expect(panel3.api.location.type).toBe('grid');
            expect(panel4.api.location.type).toBe('grid');

            dockview.addFloatingGroup(panel2);
            dockview.addFloatingGroup(panel3);

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('floating');
            expect(panel3.api.location.type).toBe('floating');
            expect(panel4.api.location.type).toBe('grid');

            await dockview.addPopoutGroup(panel2);
            await dockview.addPopoutGroup(panel4);

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('popout');
            expect(panel3.api.location.type).toBe('floating');
            expect(panel4.api.location.type).toBe('popout');

            const state = dockview.toJSON();
            dockview.fromJSON(state);

            /**
             * Wait for delayed popout group creation to complete
             */
            await dockview.popoutRestorationPromise;

            expect(dockview.panels).toHaveLength(4);

            panel1 = dockview.api.getPanel('panel_1') as DockviewPanel;
            panel2 = dockview.api.getPanel('panel_2') as DockviewPanel;
            panel3 = dockview.api.getPanel('panel_3') as DockviewPanel;
            panel4 = dockview.api.getPanel('panel_4') as DockviewPanel;

            expect(panel1.api.location.type).toBe('grid');
            expect(panel2.api.location.type).toBe('popout');
            expect(panel3.api.location.type).toBe('floating');
            expect(panel4.api.location.type).toBe('popout');

            dockview.clear();
            expect(dockview.groups).toHaveLength(0);
            expect(dockview.panels).toHaveLength(0);
        });

        test('close popout window object', async () => {
            const container = document.createElement('div');

            const mockWindow = setupMockWindow();
            window.open = () => mockWindow;

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            let panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            let panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'within' },
            });

            let panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
            });

            dockview.addFloatingGroup(panel2);
            await dockview.addPopoutGroup(panel2);

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('popout');
            expect(panel3.group.api.location.type).toBe('grid');

            mockWindow.close();

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('floating');
            expect(panel3.group.api.location.type).toBe('grid');

            dockview.clear();
            expect(dockview.groups).toHaveLength(0);
            expect(dockview.panels).toHaveLength(0);
        });

        test('remove all panels from popout group', async () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { referencePanel: panel2 },
            });

            expect(await dockview.addPopoutGroup(panel2.group)).toBeTruthy();

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('popout');
            expect(panel3.group.api.location.type).toBe('popout');

            expect(dockview.panels).toHaveLength(3);
            expect(dockview.groups).toHaveLength(3); // includes one hidden group

            panel2.api.moveTo({ group: panel1.group, position: 'left' });
            expect(dockview.panels).toHaveLength(3);
            expect(dockview.groups).toHaveLength(4);

            panel3.api.moveTo({ group: panel1.group, position: 'left' });
            expect(dockview.panels).toHaveLength(3);
            expect(dockview.groups).toHaveLength(3);
        });

        test('that can remove a popout group', async () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            expect(await dockview.addPopoutGroup(panel1)).toBeTruthy();

            expect(dockview.panels).toHaveLength(1);
            expect(dockview.groups).toHaveLength(2);
            expect(panel1.api.group.api.location.type).toBe('popout');

            dockview.removePanel(panel1);

            expect(dockview.panels).toHaveLength(0);
            expect(dockview.groups).toHaveLength(0);
        });

        test('getPopupServiceForGroup returns a per-popout service rooted in the popout window', async () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const dockedGroup = panel1.api.group;

            // Before popout, the group shares the main popupService
            expect(dockview.getPopupServiceForGroup(dockedGroup)).toBe(
                dockview.popupService
            );

            expect(await dockview.addPopoutGroup(panel1)).toBeTruthy();

            // addPopoutGroup creates a new group for the popout window, so
            // panel1's group reference now points at it
            const popoutGroup = panel1.api.group;
            expect(popoutGroup).not.toBe(dockedGroup);

            // The popout group has a dedicated popupService, required so
            // its context menus render in the popout window, not the main one
            const popoutService = dockview.getPopupServiceForGroup(popoutGroup);
            expect(popoutService).not.toBe(dockview.popupService);

            // Closing the popout removes its popupService from the registry
            dockview.removePanel(panel1);
            expect(dockview.getPopupServiceForGroup(popoutGroup)).toBe(
                dockview.popupService
            );
        });

        test('popout single panel -> save layout -> load layout', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
            });

            const panel4 = dockview.addPanel({
                id: 'panel_4',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(dockview.panels).toHaveLength(4);
            expect(dockview.groups).toHaveLength(2);

            expect(await dockview.addPopoutGroup(panel1)).toBeTruthy();

            expect(dockview.panels).toHaveLength(4);
            expect(dockview.groups).toHaveLength(3);

            expect(panel1.api.location.type).toBe('popout');

            dockview.fromJSON(dockview.toJSON());

            await new Promise((resolve) => setTimeout(resolve, 0)); // popout views are completed as a promise so must complete microtask-queue

            expect(dockview.panels).toHaveLength(4);
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.groups.every((g) => g.api.isVisible)).toBeTruthy();
        });

        test('move from fixed to popout group and back', async () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: {
                    direction: 'right',
                },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);

            expect(await dockview.addPopoutGroup(panel2.group)).toBeTruthy();

            expect(panel1.group.api.location.type).toBe('popout');
            expect(panel2.group.api.location.type).toBe('popout');
            expect(panel3.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(3);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: panel2.id },
                to: { group: panel3.group, position: 'right' },
            });

            expect(panel1.group.api.location.type).toBe('popout');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(4);
            expect(dockview.panels).toHaveLength(3);

            dockview.moveGroupOrPanel({
                from: { groupId: panel1.group.id, panelId: panel1.id },
                to: { group: panel3.group, position: 'center' },
            });

            expect(panel1.group.api.location.type).toBe('grid');
            expect(panel2.group.api.location.type).toBe('grid');
            expect(panel3.group.api.location.type).toBe('grid');
            expect(dockview.groups).toHaveLength(2);
            expect(dockview.panels).toHaveLength(3);
        });

        test('persistance with custom url', async () => {
            jest.useFakeTimers();
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            const panel3 = dockview.addPanel({
                id: 'panel_3',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(await dockview.addPopoutGroup(panel2.group)).toBeTruthy();
            expect(
                await dockview.addPopoutGroup(panel3.group, {
                    popoutUrl: '/custom.html',
                })
            ).toBeTruthy();

            const state = dockview.toJSON();

            expect(state.popoutGroups).toEqual([
                {
                    data: {
                        activeView: 'panel_2',
                        id: '4',
                        views: ['panel_2'],
                    },
                    gridReferenceGroup: '2',
                    position: {
                        height: 2001,
                        left: undefined,
                        top: undefined,
                        width: 1001,
                    },
                    url: undefined,
                },
                {
                    data: {
                        activeView: 'panel_3',
                        id: '5',
                        views: ['panel_3'],
                    },
                    gridReferenceGroup: '3',
                    position: {
                        height: 2001,
                        left: undefined,
                        top: undefined,
                        width: 1001,
                    },
                    url: '/custom.html',
                },
            ]);

            dockview.clear();
            expect(dockview.groups).toHaveLength(0);

            dockview.fromJSON(state);

            // Advance timers to trigger delayed popout creation (0ms, 100ms delays)
            jest.advanceTimersByTime(200);

            // Wait for the popout restoration to complete
            await dockview.popoutRestorationPromise;

            expect(dockview.toJSON().popoutGroups).toEqual([
                {
                    data: {
                        activeView: 'panel_2',
                        id: '4',
                        views: ['panel_2'],
                    },
                    gridReferenceGroup: '2',
                    position: {
                        height: 2001,
                        left: undefined,
                        top: undefined,
                        width: 1001,
                    },
                    url: undefined,
                },
                {
                    data: {
                        activeView: 'panel_3',
                        id: '5',
                        views: ['panel_3'],
                    },
                    gridReferenceGroup: '3',
                    position: {
                        height: 2001,
                        left: undefined,
                        top: undefined,
                        width: 1001,
                    },
                    url: '/custom.html',
                },
            ]);

            jest.useRealTimers();
        });

        test('restoring popouts while the browser blocks popups falls back to the grid and clears cleanly', async () => {
            jest.useFakeTimers();
            window.open = () => setupMockWindow();
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent(o) {
                    return new PanelContentPartTest(o.id, o.name);
                },
            });
            dockview.layout(1000, 500);
            dockview.addPanel({ id: 'p1', component: 'default' });
            const p2 = dockview.addPanel({
                id: 'p2',
                component: 'default',
                position: { direction: 'right' },
            });
            const p3 = dockview.addPanel({
                id: 'p3',
                component: 'default',
                position: { direction: 'right' },
            });
            await dockview.addPopoutGroup(p2.group);
            await dockview.addPopoutGroup(p3.group);
            const state = dockview.toJSON();

            // the browser blocks the popouts when the layout is restored
            (window as any).open = () => null;

            dockview.clear();
            dockview.fromJSON(state);
            jest.advanceTimersByTime(500);
            await dockview.popoutRestorationPromise;

            // blocked popout content is not lost; it falls back into the grid
            expect(dockview.panels.map((p) => p.id).sort()).toEqual([
                'p1',
                'p2',
                'p3',
            ]);
            expect(
                dockview.groups.filter((g) => g.api.location.type === 'popout')
            ).toHaveLength(0);

            // and clearing the restored layout doesn't throw on orphaned groups
            expect(() => dockview.clear()).not.toThrow();
            expect(dockview.groups).toHaveLength(0);

            jest.useRealTimers();
        });

        describe('when browsers block popups', () => {
            let container: HTMLDivElement;
            let dockview: DockviewComponent;
            let panel: DockviewPanel;

            beforeEach(() => {
                jest.spyOn(window, 'open').mockReturnValue(null);

                container = document.createElement('div');

                dockview = new DockviewComponent(container, {
                    createComponent(options) {
                        switch (options.name) {
                            case 'default':
                                return new PanelContentPartTest(
                                    options.id,
                                    options.name
                                );
                            default:
                                throw new Error(`unsupported`);
                        }
                    },
                });

                dockview.layout(1000, 500);

                panel = dockview.addPanel({
                    id: 'panel_1',
                    component: 'default',
                });
            });

            test('onDidOpenPoputWindowFail event is emitted', async () => {
                const onDidBlockPopoutHandler = jest.fn();
                dockview.onDidOpenPopoutWindowFail(onDidBlockPopoutHandler);

                await dockview.addPopoutGroup(panel.group);

                expect(onDidBlockPopoutHandler).toHaveBeenCalledTimes(1);
            });

            test('popout group is restored to its original position', async () => {
                await dockview.addPopoutGroup(panel.group);

                expect(panel.group.api.location.type).toBe('grid');
            });
        });

        test('issue #1304: re-entrant fromJSON cancels pending popout restorations', async () => {
            jest.useFakeTimers();
            try {
                const container = document.createElement('div');

                const openSpy = jest.fn().mockImplementation(setupMockWindow);
                window.open = openSpy;

                const dockview = new DockviewComponent(container, {
                    createComponent(options) {
                        switch (options.name) {
                            case 'default':
                                return new PanelContentPartTest(
                                    options.id,
                                    options.name
                                );
                            default:
                                throw new Error(`unsupported`);
                        }
                    },
                });

                dockview.layout(1000, 1000);

                const popoutLayout = {
                    grid: {
                        root: {
                            type: 'branch' as const,
                            data: [
                                {
                                    type: 'leaf' as const,
                                    data: {
                                        views: [],
                                        id: '1',
                                        activeView: undefined as any,
                                    },
                                    visible: false,
                                },
                            ],
                        },
                        orientation: Orientation.VERTICAL,
                        width: 1000,
                        height: 1000,
                    },
                    panels: {
                        id_0: {
                            id: 'id_0',
                            contentComponent: 'default',
                        },
                    },
                    activeGroup: '2',
                    popoutGroups: [
                        {
                            data: {
                                views: ['id_0'],
                                activeView: 'id_0',
                                id: '2',
                            },
                            gridReferenceGroup: '1',
                            position: {
                                top: 500,
                                left: 500,
                                width: 100,
                                height: 100,
                            },
                        },
                    ],
                };

                const emptyLayout = {
                    grid: {
                        root: { type: 'branch' as const, data: [] },
                        orientation: Orientation.VERTICAL,
                        width: 1000,
                        height: 1000,
                    },
                    panels: {},
                };

                expect(() => {
                    dockview.fromJSON(popoutLayout as any);
                    dockview.fromJSON(popoutLayout as any);
                    dockview.fromJSON(emptyLayout as any);
                }).not.toThrow();

                // Drain any timers. None should still be in flight, but if
                // any survive they must not call window.open or throw.
                jest.runAllTimers();
                await dockview.popoutRestorationPromise;

                // Final layout is empty, no popouts should have opened.
                expect(openSpy).not.toHaveBeenCalled();
                expect(dockview.groups).toHaveLength(0);
                expect(dockview.panels).toHaveLength(0);

                // The component should still be usable: loading a fresh
                // layout after the sequence must succeed.
                expect(() => {
                    dockview.fromJSON(popoutLayout as any);
                }).not.toThrow();

                jest.runAllTimers();
                await dockview.popoutRestorationPromise;

                dockview.dispose();
            } finally {
                jest.useRealTimers();
            }
        });

        test('rapid repeated fromJSON with popouts does not throw on orphaned groups', async () => {
            jest.useFakeTimers();
            window.open = () => setupMockWindow();
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent: (o) => new PanelContentPartTest(o.id, o.name),
            });
            dockview.layout(1000, 500);
            dockview.addPanel({ id: 'p1', component: 'default' });
            const p2 = dockview.addPanel({
                id: 'p2',
                component: 'default',
                position: { direction: 'right' },
            });
            const p3 = dockview.addPanel({
                id: 'p3',
                component: 'default',
                position: { direction: 'right' },
            });
            await dockview.addPopoutGroup(p2.group);
            await dockview.addPopoutGroup(p3.group);
            const state = JSON.parse(JSON.stringify(dockview.toJSON()));

            for (let i = 0; i < 6; i++) {
                expect(() => dockview.fromJSON(state)).not.toThrow();
                jest.advanceTimersByTime(60); // let some popout timers fire
            }
            dockview.dispose();
            jest.useRealTimers();
        });

        test('dispose of dockview instance when popup is open', async () => {
            const container = document.createElement('div');

            window.open = () => setupMockWindow();

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
            });

            expect(await dockview.addPopoutGroup(panel2.group)).toBeTruthy();

            dockview.dispose();
        });
    });

    describe('maximized group', () => {
        test('that a maximzied group is set to active', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 500);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.api.isActive).toBeFalsy();
            expect(panel1.group.api.isActive).toBeFalsy();
            expect(panel2.api.isActive).toBeTruthy();
            expect(panel2.group.api.isActive).toBeTruthy();

            panel1.api.maximize();

            expect(panel1.api.isActive).toBeTruthy();
            expect(panel1.group.api.isActive).toBeTruthy();
            expect(panel2.api.isActive).toBeFalsy();
            expect(panel2.group.api.isActive).toBeFalsy();
        });

        describe('setSize behind the maximised group (DV-159)', () => {
            function createDock() {
                const dockview = new DockviewComponent(
                    document.createElement('div'),
                    {
                        createComponent: (options) =>
                            new PanelContentPartTest(options.id, options.name),
                    }
                );
                dockview.layout(1000, 500);
                const add = (id: string, position?: AddPanelPositionOptions) =>
                    dockview.addPanel({ id, component: 'default', position });
                return { dockview, add };
            }

            /** a | (b / c); `c` resized, then the dock resized. */
            function resizeBehind(maximise: boolean) {
                const { dockview, add } = createDock();
                add('a');
                const b = add('b', { direction: 'right' });
                const c = add('c', { referencePanel: 'b', direction: 'below' });
                if (maximise) {
                    b.api.maximize();
                }
                c.group.api.setSize({ height: 100 });
                dockview.layout(1000, 1000);
                const saved = dockview.toJSON();
                dockview.exitMaximizedGroup();
                return {
                    saved: saved.grid.root,
                    heights: [b.group.api.height, c.group.api.height],
                };
            }

            test('is applied once, as without the maximise', () => {
                const maximised = resizeBehind(true);
                const control = resizeBehind(false);

                expect(maximised.heights).toEqual(control.heights);
                expect(maximised.saved).toEqual(control.saved);
            });

            test('a request held by a hidden group survives maximising it', () => {
                const run = (maximise: boolean) => {
                    const { dockview, add } = createDock();
                    const a = add('a');
                    const b = add('b', { direction: 'right' });
                    b.group.api.setVisible(false);
                    b.group.api.setSize({ width: 200 });
                    if (maximise) {
                        b.api.maximize();
                        dockview.layout(1000, 500);
                        dockview.exitMaximizedGroup();
                    }
                    b.group.api.setVisible(true);
                    return [a, b].map((panel) => panel.group.api.width);
                };

                expect(run(true)).toEqual(run(false));
            });

            test('the last request wins, as without the maximise', () => {
                const run = (maximise: boolean) => {
                    const { dockview, add } = createDock();
                    const a = add('a');
                    const b = add('b', { direction: 'right' });
                    const c = add('c', { direction: 'right' });
                    if (maximise) {
                        c.api.maximize();
                    }
                    b.group.api.setSize({ width: 100 });
                    a.group.api.setSize({ width: 100 });
                    dockview.exitMaximizedGroup();
                    return [a, b, c].map((panel) => panel.group.api.width);
                };

                expect(run(true)).toEqual(run(false));
            });
        });

        test('a listener that maximises another group while it ends leaves that maximise', () => {
            const dockview = new DockviewComponent(container, {
                createComponent: (options) =>
                    new PanelContentPartTest(options.id, options.name),
            });
            dockview.layout(900, 500);
            const add = (id: string) =>
                dockview.addPanel({
                    id,
                    component: 'default',
                    position: { direction: 'right' },
                });
            const [a, b, c] = [add('a'), add('b'), add('c')];
            a.api.maximize();
            const changes: [string, boolean][] = [];
            dockview.onDidMaximizedGroupChange(({ group, isMaximized }) =>
                changes.push([group.id, isMaximized])
            );
            const listener = c.group.api.onDidVisibilityChange(
                ({ isVisible }) => {
                    if (isVisible) {
                        listener.dispose();
                        b.api.maximize();
                    }
                }
            );

            dockview.exitMaximizedGroup();

            expect(changes).toEqual([
                [a.group.id, false],
                [b.group.id, true],
            ]);
            expect(b.group.api.isMaximized()).toBe(true);
            expect([a, c].map((panel) => panel.group.api.isVisible)).toEqual([
                false,
                false,
            ]);

            dockview.exitMaximizedGroup();

            expect(dockview.hasMaximizedGroup()).toBe(false);
            expect([a, b, c].map((panel) => panel.group.api.isVisible)).toEqual(
                [true, true, true]
            );
            expect(
                container.querySelectorAll('.dv-splitview-maximized')
            ).toHaveLength(0);
        });

        test('ending it tells the groups behind it while it still holds', () => {
            const dockview = new DockviewComponent(container, {
                createComponent: (options) =>
                    new PanelContentPartTest(options.id, options.name),
            });
            dockview.layout(1000, 500);
            const a = dockview.addPanel({ id: 'a', component: 'default' });
            const b = dockview.addPanel({
                id: 'b',
                component: 'default',
                position: { direction: 'right' },
            });
            const c = dockview.addPanel({
                id: 'c',
                component: 'default',
                position: { direction: 'right' },
            });
            a.api.maximize();
            const seen: [string, boolean, boolean][] = [];
            for (const panel of [b, c]) {
                panel.group.api.onDidVisibilityChange(({ isVisible }) =>
                    seen.push([
                        panel.id,
                        isVisible,
                        dockview.hasMaximizedGroup(),
                    ])
                );
            }

            dockview.exitMaximizedGroup();

            expect(seen).toEqual([
                ['c', true, true],
                ['b', true, true],
            ]);
        });

        test('toJSON tells the groups and panels nothing (DV-159)', () => {
            const dockview = new DockviewComponent(container, {
                createComponent: (options) =>
                    new PanelContentPartTest(options.id, options.name),
            });
            dockview.layout(1000, 500);
            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
            });
            panel1.api.maximize();
            const before = dockview.toJSON();

            const events = jest.fn();
            for (const panel of [panel1, panel2]) {
                panel.api.onDidVisibilityChange(events);
                panel.api.onDidActiveChange(events);
                panel.api.onDidDimensionsChange(events);
                panel.group.api.onDidVisibilityChange(events);
                panel.group.api.onDidActiveChange(events);
                panel.group.api.onDidDimensionsChange(events);
            }
            dockview.onDidMaximizedGroupChange(events);

            const saved = dockview.toJSON();

            expect(events).not.toHaveBeenCalled();
            expect(saved).toEqual(before);
            expect(saved.grid.maximizedNode).toBeDefined();
            expect(panel2.group.api.isVisible).toBe(false);
        });
    });

    describe('that emits onDidLayoutChange', () => {
        let dockview: DockviewComponent;

        beforeEach(() => {
            jest.useFakeTimers();

            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
        });

        afterEach(() => {
            jest.runAllTimers();
            jest.useRealTimers();
        });

        test('when panels or groups change', () => {
            const didLayoutChangeHandler = jest.fn();
            dockview.onDidLayoutChange(didLayoutChangeHandler);

            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { referenceGroup: panel1.group },
            });
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(1);

            const group = dockview.addGroup();
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(2);

            group.api.close();
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(3);

            panel1.api.setActive();
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(4);

            dockview.moveGroupOrPanel({
                from: {
                    groupId: panel1.group.api.id,
                    panelId: panel1.api.id,
                },
                to: {
                    group: panel1.group,
                    position: 'center',
                    index: 1,
                },
            });

            panel2.api.close();
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(5);
        });

        test('that emits onDidPanelTitleChange and onDidLayoutChange when the panel set a title', () => {
            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const didLayoutChangeHandler = jest.fn();
            const { dispose: disposeDidLayoutChangeHandler } =
                dockview.onDidLayoutChange(didLayoutChangeHandler);

            panel1.setTitle('new title');

            jest.runAllTimers();

            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(1);

            disposeDidLayoutChangeHandler();
        });

        test('that emits onDidPanelParametersChange and onDidLayoutChange when the panel updates parameters', () => {
            const panel1 = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const didLayoutChangeHandler = jest.fn();
            const { dispose: disposeDidLayoutChangeHandler } =
                dockview.onDidLayoutChange(didLayoutChangeHandler);

            panel1.api.updateParameters({ keyA: 'valueA' });

            jest.runAllTimers();

            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(1);

            disposeDidLayoutChangeHandler();
        });

        test('when edge groups are added or removed (including empty)', () => {
            const didLayoutChangeHandler = jest.fn();
            dockview.onDidLayoutChange(didLayoutChangeHandler);

            dockview.addEdgeGroup('left', { id: 'edge-left' });
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(1);

            // remove an empty edge group: fires only _onDidRemoveGroup (no
            // panel events). Without _onDidRemoveGroup in the composition
            // this would not fire.
            dockview.removeEdgeGroup('left');
            jest.runAllTimers();
            expect(didLayoutChangeHandler).toHaveBeenCalledTimes(2);
        });
    });

    describe('panel visibility', () => {
        test('that setVisible toggles visiblity', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'within' },
            });

            const panel3 = api.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: panel1, direction: 'right' },
            });

            const panel4 = api.addPanel({
                id: 'panel4',
                component: 'default',
                position: { referencePanel: panel3, direction: 'within' },
            });

            expect(api.groups).toHaveLength(2);
            expect(panel1.group).toBe(panel2.group);
            expect(panel3.group).toBe(panel4.group);

            expect(panel1.group.api.isVisible).toBeTruthy();
            expect(panel2.group.api.isVisible).toBeTruthy();
            expect(panel3.group.api.isVisible).toBeTruthy();
            expect(panel4.group.api.isVisible).toBeTruthy();

            expect(panel1.api.isVisible).toBeFalsy();
            expect(panel2.api.isVisible).toBeTruthy();
            expect(panel3.api.isVisible).toBeFalsy();
            expect(panel4.api.isVisible).toBeTruthy();

            // case #1
            panel1.group.api.setVisible(false);

            expect(panel1.group.api.isVisible).toBeFalsy();
            expect(panel2.group.api.isVisible).toBeFalsy();
            expect(panel3.group.api.isVisible).toBeTruthy();
            expect(panel4.group.api.isVisible).toBeTruthy();

            expect(panel1.api.isVisible).toBeFalsy();
            expect(panel2.api.isVisible).toBeFalsy();
            expect(panel3.api.isVisible).toBeFalsy();
            expect(panel4.api.isVisible).toBeTruthy();

            // case #2

            panel3.group.api.setVisible(false);

            expect(panel1.group.api.isVisible).toBeFalsy();
            expect(panel2.group.api.isVisible).toBeFalsy();
            expect(panel3.group.api.isVisible).toBeFalsy();
            expect(panel4.group.api.isVisible).toBeFalsy();

            expect(panel1.api.isVisible).toBeFalsy();
            expect(panel2.api.isVisible).toBeFalsy();
            expect(panel3.api.isVisible).toBeFalsy();
            expect(panel4.api.isVisible).toBeFalsy();

            // case #2

            panel3.group.api.setVisible(true);

            expect(panel1.group.api.isVisible).toBeFalsy();
            expect(panel2.group.api.isVisible).toBeFalsy();
            expect(panel3.group.api.isVisible).toBeTruthy();
            expect(panel4.group.api.isVisible).toBeTruthy();

            expect(panel1.api.isVisible).toBeFalsy();
            expect(panel2.api.isVisible).toBeFalsy();
            expect(panel3.api.isVisible).toBeFalsy();
            expect(panel4.api.isVisible).toBeTruthy();

            // case #2

            panel1.group.api.setVisible(true);

            expect(panel1.group.api.isVisible).toBeTruthy();
            expect(panel2.group.api.isVisible).toBeTruthy();
            expect(panel3.group.api.isVisible).toBeTruthy();
            expect(panel4.group.api.isVisible).toBeTruthy();

            expect(panel1.api.isVisible).toBeFalsy();
            expect(panel2.api.isVisible).toBeTruthy();
            expect(panel3.api.isVisible).toBeFalsy();
            expect(panel4.api.isVisible).toBeTruthy();
        });

        test('setVisible #1', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            const panel3 = api.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            expect(api.groups).toHaveLength(3);

            panel1.group.api.setVisible(false);
            panel2.group.api.setVisible(false);
            panel3.group.api.setVisible(false);

            expect(panel1.group.api.isVisible).toBeFalsy();
            expect(panel2.group.api.isVisible).toBeFalsy();
            expect(panel3.group.api.isVisible).toBeFalsy();

            panel1.group.api.setVisible(true);

            expect(panel1.group.api.isVisible).toBeTruthy();
            expect(panel2.group.api.isVisible).toBeFalsy();
            expect(panel3.group.api.isVisible).toBeFalsy();
        });

        test('that watermark appears when all views are not visible', () => {
            jest.useFakeTimers();
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: {
                    direction: 'right',
                },
            });

            let query = queryByTestId(container, 'watermark-component');
            expect(query).toBeFalsy();

            panel1.group.api.setVisible(false);
            jest.runAllTicks(); // visibility events check fires on microtask-queue
            query = queryByTestId(container, 'watermark-component');
            expect(query).toBeFalsy();

            panel2.group.api.setVisible(false);
            jest.runAllTicks(); // visibility events check fires on microtask-queue
            query = queryByTestId(container, 'watermark-component');
            expect(query).toBeTruthy();

            panel1.group.api.setVisible(true);
            jest.runAllTicks(); // visibility events check fires on microtask-queue
            query = queryByTestId(container, 'watermark-component');
            expect(query).toBeFalsy();
        });

        test('setVisible on floating group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            const panel3 = api.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            api.addFloatingGroup(panel2);
            expect(panel2.api.location.type).toBe('floating');

            panel2.api.group.api.setVisible(false);
            expect(panel2.api.isVisible).toBeFalsy();
            expect(panel2.api.group.api.isVisible).toBeFalsy();

            panel2.api.group.api.setVisible(true);
            expect(panel2.api.isVisible).toBeTruthy();
            expect(panel2.api.group.api.isVisible).toBeTruthy();

            panel2.api.group.api.setVisible(false);
            expect(panel2.api.isVisible).toBeFalsy();
            expect(panel2.api.group.api.isVisible).toBeFalsy();

            panel2.api.group.api.moveTo({
                group: panel1.group,
                position: 'left',
            });
            expect(api.groups).toHaveLength(3);
            expect(panel2.api.isVisible).toBeFalsy();
            expect(panel2.api.group.api.isVisible).toBeFalsy();
            // laid out hidden, with no room, like a group hidden in the grid
            expect(
                panel2.api.group.element.parentElement!.classList.contains(
                    'visible'
                )
            ).toBeFalsy();
            expect(panel2.api.group.api.width).toBe(0);
            expect(panel1.api.group.api.width).toBe(1000);

            panel2.api.group.api.setVisible(true);
            expect(panel2.api.isVisible).toBeTruthy();
            expect(panel2.api.group.api.isVisible).toBeTruthy();
            expect(
                panel2.api.group.element.parentElement!.classList.contains(
                    'visible'
                )
            ).toBeTruthy();
            expect(panel2.api.group.api.width).toBeGreaterThan(0);
            expect(panel1.api.group.api.width).toBeGreaterThan(0);
            expect(
                panel1.api.group.api.width + panel2.api.group.api.width
            ).toBe(1000);
        });

        describe('a hidden group moved stays hidden, laid out with no room', () => {
            function setup() {
                const container = document.createElement('div');
                const dockview = new DockviewComponent(container, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                });
                const api = new DockviewApi(dockview);
                dockview.layout(1000, 1000);

                const panel1 = api.addPanel({ id: 'panel1', component: 'x' });
                const panel2 = api.addPanel({
                    id: 'panel2',
                    component: 'x',
                    position: { referencePanel: panel1, direction: 'right' },
                });
                const panel3 = api.addPanel({
                    id: 'panel3',
                    component: 'x',
                    position: { referencePanel: panel2, direction: 'right' },
                });

                const events: boolean[] = [];
                panel2.group.api.onDidVisibilityChange((e) =>
                    events.push(e.isVisible)
                );
                panel2.group.api.setVisible(false);

                return { dockview, api, panel1, panel2, panel3, events };
            }

            const isViewShown = (group: DockviewGroupPanel) =>
                group.element.parentElement!.classList.contains('visible');
            const overlayOf = (group: DockviewGroupPanel) =>
                group.element.closest('.dv-resize-container')!;

            /** The size kept for a hidden group for when it is shown. */
            function keptSize(
                dockview: DockviewComponent,
                group: DockviewGroupPanel
            ): number | undefined {
                const location = getGridLocation(group.element);
                const parent = dockview
                    .getGridviewForGroup(group)
                    .getView(location.slice(0, -1));
                if (!('children' in parent)) {
                    throw new Error('expected a branch');
                }
                return parent.children[location[location.length - 1]]
                    .cachedVisibleSize;
            }

            test.each([
                ['left', 'width'],
                ['bottom', 'height'],
            ] as const)('moved into the grid, %s of a group', (position, extent) => {
                const { dockview, panel1, panel2, events } = setup();
                const group = panel2.group;

                group.api.moveTo({ group: panel1.group, position });
                const kept = keptSize(dockview, group);

                expect(group.api.location.type).toBe('grid');
                expect(group.api.isVisible).toBeFalsy();
                expect(panel2.api.isVisible).toBeFalsy();
                expect(isViewShown(group)).toBeFalsy();
                expect(group.api[extent]).toBe(0);
                expect(events).toEqual([false]);

                group.api.setVisible(true);

                expect(isViewShown(group)).toBeTruthy();
                // left of panel1 is a reorder within the row, which keeps
                // the third of it the group had; below splits panel1
                expect(kept).toBe(position === 'left' ? 333 : 500);
                expect(group.api[extent]).toBe(kept);
                expect(panel1.group.api[extent]).toBeGreaterThan(0);
                expect(events).toEqual([false, true]);
            });

            test.each([
                ['left of the first group', 'panel1', 'left'],
                ['right of the last group', 'panel3', 'right'],
            ] as const)('reordered within its row, %s, comes back at the size it had', (_, target, position) => {
                const { dockview, panel2 } = setup();
                const group = panel2.group;
                const kept = keptSize(dockview, group);
                expect(kept).toBe(333);

                group.api.moveTo({
                    group: dockview.getGroupPanel(target)!.group,
                    position,
                });

                expect(group.api.isVisible).toBeFalsy();
                expect(group.api.width).toBe(0);
                expect(keptSize(dockview, group)).toBe(kept);

                group.api.setVisible(true);

                expect(group.api.width).toBe(kept);
                dockview.dispose();
            });

            test('reordered within a column comes back at the size it had', () => {
                const { dockview, api, panel1, panel2 } = setup();
                const group = panel2.group;
                group.api.moveTo({ group: panel1.group, position: 'bottom' });
                const below = api.addPanel({
                    id: 'panel4',
                    component: 'x',
                    position: { referenceGroup: group, direction: 'below' },
                });
                const kept = keptSize(dockview, group);
                expect(kept).toBeGreaterThan(0);

                group.api.moveTo({ group: below.group, position: 'bottom' });

                expect(group.api.isVisible).toBeFalsy();
                expect(keptSize(dockview, group)).toBe(kept);

                group.api.setVisible(true);

                expect(group.api.height).toBe(kept);
                dockview.dispose();
            });

            test('floated', () => {
                const { dockview, api, panel2, panel3, events } = setup();
                const group = panel2.group;

                api.addFloatingGroup(group);
                // jsdom reports no size, so lay the window out as its resize
                // observer would
                dockview.getGridviewForGroup(group).layout(400, 300);

                expect(group.api.location.type).toBe('floating');
                expect(group.api.isVisible).toBeFalsy();
                expect(panel2.api.isVisible).toBeFalsy();
                expect(overlayOf(group).classList.contains('dv-hidden')).toBe(
                    true
                );
                expect(events).toEqual([false]);

                group.api.setVisible(true);

                expect(overlayOf(group).classList.contains('dv-hidden')).toBe(
                    false
                );
                expect(isViewShown(group)).toBeTruthy();
                expect(group.api.width).toBe(400);
                expect(group.api.height).toBe(300);
                expect(panel3.group.api.isVisible).toBeTruthy();
                expect(events).toEqual([false, true]);

                group.api.setVisible(false);
                expect(overlayOf(group).classList.contains('dv-hidden')).toBe(
                    true
                );
                expect(events).toEqual([false, true, false]);
            });

            test("moved into a floating window's layout", () => {
                const { api, panel2, panel3, events } = setup();
                const group = panel2.group;
                api.addFloatingGroup(panel3.group);
                const floating = panel3.group;

                group.api.moveTo({ group: floating, position: 'right' });

                expect(group.api.location.type).toBe('floating');
                expect(overlayOf(group)).toBe(overlayOf(floating));
                expect(overlayOf(group).classList.contains('dv-hidden')).toBe(
                    false
                );
                expect(group.api.isVisible).toBeFalsy();
                expect(isViewShown(group)).toBeFalsy();
                expect(group.api.width).toBe(0);
                expect(floating.api.isVisible).toBeTruthy();
                expect(events).toEqual([false]);

                group.api.setVisible(true);

                expect(isViewShown(group)).toBeTruthy();
                expect(group.api.width).toBeGreaterThan(0);
                expect(floating.api.width).toBeGreaterThan(0);
                expect(events).toEqual([false, true]);
            });

            test("moved into a popout window's layout", async () => {
                window.open = () => setupMockWindow();
                const { api, panel2, panel3, events } = setup();
                const group = panel2.group;
                await api.addPopoutGroup(panel3.group);
                const popout = api.getPanel('panel3')!.group;

                group.api.moveTo({ group: popout, position: 'right' });

                expect(group.api.location.type).toBe('popout');
                expect(group.api.isVisible).toBeFalsy();
                expect(isViewShown(group)).toBeFalsy();
                expect(events).toEqual([false]);

                group.api.setVisible(true);

                expect(group.api.isVisible).toBeTruthy();
                expect(isViewShown(group)).toBeTruthy();
                expect(events).toEqual([false, true]);
            });

            describe("in a floating window's layout, beside its anchor", () => {
                function floatingSetup() {
                    const s = setup();
                    s.api.addFloatingGroup(s.panel3.group);
                    s.panel2.group.api.moveTo({
                        group: s.panel3.group,
                        position: 'right',
                    });
                    return {
                        ...s,
                        member: s.panel2.group,
                        anchor: s.panel3.group,
                    };
                }

                /** `saved` with every group of its floating window hidden. */
                function allMembersHidden(saved: SerializedDockview) {
                    const hide = (node: { type: string; data: unknown }) => {
                        (node as { visible?: boolean }).visible = false;
                        if (node.type === 'branch') {
                            (
                                node.data as { type: string; data: unknown }[]
                            ).forEach(hide);
                        }
                    };
                    const root = saved.floatingGroups![0].grid!.root as {
                        data: { type: string; data: unknown }[];
                    };
                    root.data.forEach(hide);
                    return saved;
                }

                test('showing it while every group of its window is hidden shows the window before reporting', () => {
                    const { dockview, member, anchor, panel2, events } =
                        floatingSetup();
                    anchor.api.setVisible(false);
                    expect(
                        overlayOf(member).classList.contains('dv-hidden')
                    ).toBe(true);

                    const windowShownWhenReported: boolean[] = [];
                    member.api.onDidVisibilityChange(() =>
                        windowShownWhenReported.push(
                            !overlayOf(member).classList.contains('dv-hidden')
                        )
                    );

                    member.api.setVisible(true);

                    expect(
                        overlayOf(member).classList.contains('dv-hidden')
                    ).toBe(false);
                    expect(isViewShown(member)).toBeTruthy();
                    expect(member.api.isVisible).toBeTruthy();
                    expect(panel2.api.isVisible).toBeTruthy();
                    expect(windowShownWhenReported).toEqual([true]);
                    expect(events).toEqual([false, true]);
                    // the anchor stays hidden, and the shown group anchors
                    expect(anchor.api.isVisible).toBeFalsy();
                    expect(isViewShown(anchor)).toBeFalsy();
                    expect(
                        dockview.getFloatingWindowForGroup(member)!.group
                    ).toBe(member);
                    dockview.dispose();
                });

                test('reordered beside its anchor, it comes back at the size it had', () => {
                    const { dockview, member, anchor } = floatingSetup();
                    dockview.getGridviewForGroup(member).layout(400, 300);
                    const kept = keptSize(dockview, member);
                    expect(kept).toBeGreaterThan(0);

                    member.api.moveTo({ group: anchor, position: 'left' });

                    expect(member.api.location.type).toBe('floating');
                    expect(member.api.isVisible).toBeFalsy();
                    expect(keptSize(dockview, member)).toBe(kept);

                    member.api.setVisible(true);

                    expect(member.api.width).toBe(kept);
                    dockview.dispose();
                });

                describe('when its anchor leaves the window', () => {
                    const leaves: [
                        string,
                        (
                            s: ReturnType<typeof floatingSetup>
                        ) => void | Promise<void>,
                    ][] = [
                        [
                            'moved into the grid',
                            ({ dockview, anchor, panel1 }) =>
                                dockview.moveGroupOrPanel({
                                    from: { groupId: anchor.id },
                                    to: {
                                        group: panel1.group,
                                        position: 'bottom',
                                    },
                                }),
                        ],
                        [
                            'its panel moved into a grid group',
                            ({ panel3, panel1 }) =>
                                panel3.api.moveTo({
                                    group: panel1.group,
                                    position: 'center',
                                }),
                        ],
                        [
                            'its panel closed',
                            ({ panel3 }) => panel3.api.close(),
                        ],
                        [
                            'removed',
                            ({ dockview, anchor }) =>
                                dockview.removeGroup(anchor),
                        ],
                        [
                            'floated in a window of its own',
                            ({ dockview, anchor }) =>
                                dockview.addFloatingGroup(anchor),
                        ],
                        [
                            'popped out',
                            async ({ dockview, anchor }) => {
                                window.open = () => setupMockWindow();
                                await dockview.addPopoutGroup(anchor);
                            },
                        ],
                    ];

                    test.each(
                        leaves
                    )('%s, a window of hidden groups hides', async (_, leave) => {
                        const s = floatingSetup();
                        const { dockview, member, panel2, events } = s;

                        await leave(s);

                        expect(member.api.location.type).toBe('floating');
                        expect(member.api.isVisible).toBeFalsy();
                        expect(
                            overlayOf(member).classList.contains('dv-hidden')
                        ).toBe(true);

                        member.api.setVisible(true);

                        expect(
                            overlayOf(member).classList.contains('dv-hidden')
                        ).toBe(false);
                        expect(isViewShown(member)).toBeTruthy();
                        expect(panel2.api.isVisible).toBeTruthy();
                        expect(events).toEqual([false, true]);
                        dockview.dispose();
                    });

                    test('with a shown group left in it, a shown group takes over as anchor', () => {
                        const s = floatingSetup();
                        const { dockview, api, member, anchor, panel1 } = s;
                        const shown = api.addPanel({
                            id: 'panel4',
                            component: 'x',
                            position: {
                                referenceGroup: anchor,
                                direction: 'below',
                            },
                        }).group;
                        expect(shown.api.location.type).toBe('floating');

                        dockview.moveGroupOrPanel({
                            from: { groupId: anchor.id },
                            to: { group: panel1.group, position: 'bottom' },
                        });

                        expect(
                            dockview.getFloatingWindowForGroup(shown)!.group
                        ).toBe(shown);
                        expect(
                            overlayOf(shown).classList.contains('dv-hidden')
                        ).toBe(false);

                        // hiding the hidden group leaves the window shown
                        member.api.setVisible(false);
                        expect(
                            overlayOf(shown).classList.contains('dv-hidden')
                        ).toBe(false);
                        expect(shown.api.isVisible).toBeTruthy();

                        shown.api.setVisible(false);
                        expect(
                            overlayOf(shown).classList.contains('dv-hidden')
                        ).toBe(true);
                        dockview.dispose();
                    });

                    test('after the anchor is hidden, the shown group left in it keeps the window shown', () => {
                        const s = floatingSetup();
                        const { dockview, api, anchor, panel1 } = s;
                        const shown = api.addPanel({
                            id: 'panel4',
                            component: 'x',
                            position: {
                                referenceGroup: anchor,
                                direction: 'below',
                            },
                        }).group;
                        anchor.api.setVisible(false);
                        expect(
                            overlayOf(shown).classList.contains('dv-hidden')
                        ).toBe(false);
                        expect(
                            dockview.getFloatingWindowForGroup(shown)!.group
                        ).toBe(shown);

                        dockview.moveGroupOrPanel({
                            from: { groupId: anchor.id },
                            to: { group: panel1.group, position: 'bottom' },
                        });

                        expect(anchor.api.isVisible).toBeFalsy();
                        expect(shown.api.isVisible).toBeTruthy();
                        expect(
                            overlayOf(shown).classList.contains('dv-hidden')
                        ).toBe(false);
                        dockview.dispose();
                    });
                });

                test('restored with a hidden group first, a shown group anchors the window', () => {
                    const { dockview, member, anchor } = floatingSetup();
                    member.api.moveTo({ group: anchor, position: 'left' });
                    expect(member.api.isVisible).toBeFalsy();

                    dockview.fromJSON(dockview.toJSON());
                    const restored = dockview.getGroupPanel('panel2')!.group;
                    const restoredAnchor =
                        dockview.getGroupPanel('panel3')!.group;

                    expect(
                        dockview.getFloatingWindowForGroup(restored)!.group
                    ).toBe(restoredAnchor);
                    restored.api.setVisible(false);
                    expect(
                        overlayOf(restored).classList.contains('dv-hidden')
                    ).toBe(false);
                    expect(restoredAnchor.api.isVisible).toBeTruthy();
                    dockview.dispose();
                });

                test('hiding it again once shown hides only it', () => {
                    const { dockview, member, anchor, events } =
                        floatingSetup();
                    member.api.setVisible(true);

                    member.api.setVisible(false);

                    expect(member.api.isVisible).toBeFalsy();
                    expect(isViewShown(member)).toBeFalsy();
                    expect(
                        overlayOf(member).classList.contains('dv-hidden')
                    ).toBe(false);
                    expect(anchor.api.isVisible).toBeTruthy();
                    expect(events).toEqual([false, true, false]);
                    dockview.dispose();
                });

                test('showing it in a restored window whose groups were all saved hidden shows the window', () => {
                    const { dockview, member } = floatingSetup();
                    const saved = allMembersHidden(dockview.toJSON());

                    dockview.fromJSON(saved);
                    const restored = dockview.getGroupPanel('panel2')!.group;
                    const restoredAnchor =
                        dockview.getGroupPanel('panel3')!.group;
                    expect(restored).not.toBe(member);
                    expect(
                        overlayOf(restored).classList.contains('dv-hidden')
                    ).toBe(true);
                    expect(restored.api.isVisible).toBeFalsy();

                    restored.api.setVisible(true);

                    expect(
                        overlayOf(restored).classList.contains('dv-hidden')
                    ).toBe(false);
                    expect(isViewShown(restored)).toBeTruthy();
                    expect(restored.api.isVisible).toBeTruthy();
                    expect(isViewShown(restoredAnchor)).toBeFalsy();
                    expect(restoredAnchor.api.isVisible).toBeFalsy();
                    dockview.dispose();
                });

                test('showing it in a restored window whose groups were all saved hidden makes it the anchor', () => {
                    const { dockview } = floatingSetup();
                    dockview.fromJSON(allMembersHidden(dockview.toJSON()));
                    const restored = dockview.getGroupPanel('panel2')!.group;
                    const restoredAnchor =
                        dockview.getGroupPanel('panel3')!.group;
                    expect(
                        dockview.getFloatingWindowForGroup(restored)!.group
                    ).toBe(restoredAnchor);

                    restored.api.setVisible(true);

                    expect(
                        dockview.getFloatingWindowForGroup(restored)!.group
                    ).toBe(restored);
                    // hiding the group still hidden leaves the window shown
                    restoredAnchor.api.setVisible(false);
                    expect(
                        overlayOf(restored).classList.contains('dv-hidden')
                    ).toBe(false);
                    expect(restored.api.isVisible).toBeTruthy();
                    dockview.dispose();
                });

                test.each([
                    ['fromJSON', false],
                    ['fromJSON with reuseExistingPanels', true],
                ] as const)('%s restores it hidden without reporting visible first', (_, reuseExistingPanels) => {
                    const { dockview, member } = floatingSetup();
                    const saved = dockview.toJSON();

                    const values: boolean[] = [];
                    const panelValues: boolean[] = [];
                    dockview.onDidAddGroup((group) => {
                        if (group.id === member.id) {
                            values.push(group.api.isVisible);
                            group.api.onDidVisibilityChange((e) =>
                                values.push(e.isVisible)
                            );
                        }
                    });
                    const panel = dockview.getGroupPanel('panel2')!;
                    if (reuseExistingPanels) {
                        panel.api.onDidVisibilityChange((e) =>
                            panelValues.push(e.isVisible)
                        );
                    }

                    dockview.fromJSON(saved, { reuseExistingPanels });

                    const restored = dockview.getGroupPanel('panel2')!;
                    expect(restored.group.api.isVisible).toBeFalsy();
                    expect(restored.api.isVisible).toBeFalsy();
                    expect(isViewShown(restored.group)).toBeFalsy();
                    expect(values).toEqual([false]);
                    expect(panelValues).toEqual([]);
                    dockview.dispose();
                });
            });

            describe('showing it fires onDidLayoutChange', () => {
                // an earlier test in this file leaves fake timers on
                beforeEach(() => {
                    jest.useRealTimers();
                });

                const flush = () =>
                    new Promise((resolve) => setTimeout(resolve, 0));

                test("in a floating window's layout", async () => {
                    const { dockview, api, panel2, panel3 } = setup();
                    api.addFloatingGroup(panel3.group);
                    panel2.group.api.moveTo({
                        group: panel3.group,
                        position: 'right',
                    });
                    await flush();
                    const before = JSON.stringify(dockview.toJSON());
                    const reasons: string[][] = [];
                    dockview.onDidLayoutChange((e) =>
                        reasons.push([...e.reasons])
                    );

                    panel2.group.api.setVisible(true);
                    await flush();

                    expect(JSON.stringify(dockview.toJSON())).not.toBe(before);
                    expect(reasons).toEqual([['geometry']]);
                    dockview.dispose();
                });

                test("in a popout window's layout", async () => {
                    window.open = () => setupMockWindow();
                    const { dockview, api, panel2, panel3 } = setup();
                    await api.addPopoutGroup(panel3.group);
                    panel2.group.api.moveTo({
                        group: api.getPanel('panel3')!.group,
                        position: 'right',
                    });
                    await flush();
                    const before = JSON.stringify(dockview.toJSON());
                    const reasons: string[][] = [];
                    dockview.onDidLayoutChange((e) =>
                        reasons.push([...e.reasons])
                    );

                    panel2.group.api.setVisible(true);
                    await flush();

                    expect(JSON.stringify(dockview.toJSON())).not.toBe(before);
                    expect(reasons).toEqual([['geometry']]);
                    dockview.dispose();
                });
            });
        });

        test('setVisible with the value a floating group reports fires nothing', () => {
            const dockview = new DockviewComponent(
                document.createElement('div'),
                {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                }
            );
            dockview.layout(1000, 1000);
            dockview.addPanel({ id: 'panel1', component: 'x' });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'x',
                position: { referencePanel: 'panel1', direction: 'right' },
            });
            dockview.addFloatingGroup(panel2.group);
            const group = panel2.group;
            const events: boolean[] = [];
            group.api.onDidVisibilityChange((e) => events.push(e.isVisible));

            group.api.setVisible(true);
            expect(events).toEqual([]);

            group.api.setVisible(false);
            group.api.setVisible(false);
            expect(events).toEqual([false]);
            expect(
                group.element
                    .closest('.dv-resize-container')!
                    .classList.contains('dv-hidden')
            ).toBe(true);
            dockview.dispose();
        });

        test('setVisible on popout group should have no effect', async () => {
            window.open = () => setupMockWindow();

            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            const panel3 = api.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            await api.addPopoutGroup(panel2);
            expect(panel2.api.location.type).toBe('popout');

            expect(panel2.api.group.api.isVisible).toBeTruthy();
            panel2.api.group.api.setVisible(false);
            expect(panel2.api.group.api.isVisible).toBeTruthy();
        });

        test('setVisible(true) on a shown popout group warns of nothing', async () => {
            window.open = () => setupMockWindow();
            const dockview = new DockviewComponent(
                document.createElement('div'),
                {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                }
            );
            dockview.layout(1000, 1000);
            dockview.addPanel({ id: 'panel1', component: 'x' });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'x',
                position: { referencePanel: 'panel1', direction: 'right' },
            });
            await dockview.addPopoutGroup(panel2.group);
            const group = dockview.getGroupPanel('panel2')!.group;
            const warn = jest
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);

            try {
                group.api.setVisible(true);
                expect(warn).not.toHaveBeenCalled();

                group.api.setVisible(false);
                expect(warn).toHaveBeenCalledWith(
                    'dockview: You cannot hide a group that is in a popout window'
                );
                expect(group.api.isVisible).toBeTruthy();
            } finally {
                warn.mockRestore();
                dockview.dispose();
            }
        });

        test('opening a popout group from a group that is non visible should automatically make it visible', async () => {
            window.open = () => setupMockWindow();

            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel2',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            const panel3 = api.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: panel1, direction: 'below' },
            });

            panel2.api.group.api.setVisible(false);

            await api.addPopoutGroup(panel2);
            expect(panel2.api.location.type).toBe('popout');
            expect(panel2.api.group.api.isVisible).toBeTruthy();
        });
    });

    describe('addPanel', () => {
        test('that can add panel to index with referencePanel', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: {
                    referencePanel: panel1,
                },
            });

            const panel3 = api.addPanel({
                id: 'panel_3',
                component: 'default',
                position: {
                    referencePanel: panel1,
                    index: 1,
                },
            });

            expect(panel1.api.group.panels).toEqual([panel1, panel3, panel2]);
        });

        test('that can add panel to index with referenceGroup', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            const panel2 = api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: {
                    referencePanel: panel1,
                    index: 1,
                },
            });

            const panel3 = api.addPanel({
                id: 'panel_3',
                component: 'default',
                position: {
                    referenceGroup: panel1.api.group,
                    index: 1,
                },
            });

            expect(panel1.api.group.panels).toEqual([panel1, panel3, panel2]);

            panel1.api.moveTo({ index: 1 });

            expect(panel1.api.group.panels).toEqual([panel3, panel1, panel2]);
        });

        test('panel moveTo with skipSetActive should not activate group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;

            // Move panel2 to a new group to the right
            panel2.api.moveTo({ position: 'right' });

            // panel2's group should be active
            expect(dockview.activeGroup).toBe(panel2.group);
            expect(dockview.activePanel?.id).toBe(panel2.id);

            // Now move panel1 to panel2's group without setting it active
            panel1.api.moveTo({
                group: panel2.group,
                position: 'center',
                skipSetActive: true,
            });

            // panel2's group should still be active, but panel2 should still be the active panel
            expect(dockview.activeGroup).toBe(panel2.group);
            expect(dockview.activePanel?.id).toBe(panel2.id);
            expect(panel1.group).toBe(panel2.group);
        });

        test('group moveTo with skipSetActive should not activate group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel3',
                component: 'default',
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;
            const panel3 = dockview.getGroupPanel('panel3')!;

            panel2.api.moveTo({ position: 'right' });

            panel3.api.moveTo({ group: panel2.group, position: 'center' });

            expect(dockview.activeGroup).toBe(panel2.group);

            dockview.doSetGroupActive(panel1.group);
            expect(dockview.activeGroup).toBe(panel1.group);

            panel2.group.api.moveTo({
                group: panel1.group,
                position: 'center',
                skipSetActive: true,
            });

            expect(dockview.activeGroup).toBe(panel1.group);
            expect(dockview.activePanel).toBeTruthy();
            expect(panel2.group).toBe(panel1.group);
            expect(panel3.group).toBe(panel1.group);
        });

        test('panel moveTo without skipSetActive should activate group (default behavior)', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;

            panel2.api.moveTo({ position: 'right' });

            dockview.doSetGroupActive(panel1.group);
            expect(dockview.activeGroup).toBe(panel1.group);

            panel1.api.moveTo({
                group: panel2.group,
                position: 'center',
            });

            expect(dockview.activeGroup).toBe(panel2.group);
            expect(dockview.activePanel?.id).toBe(panel1.id);
            expect(panel1.group).toBe(panel2.group);
        });

        describe('active flags across moves and adds', () => {
            function create() {
                const dockview = new DockviewComponent(
                    document.createElement('div'),
                    {
                        createComponent(options) {
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        },
                    }
                );
                dockview.layout(1000, 1000);
                return dockview;
            }

            function recordActive(panels: IDockviewPanel[]) {
                const events: Record<string, boolean[]> = {};
                for (const panel of panels) {
                    events[panel.id] = [];
                    panel.api.onDidActiveChange((e) =>
                        events[panel.id].push(e.isActive)
                    );
                }
                return events;
            }

            /**
             * [p1, p3] in the active group with p1 active, p2 alone in an
             * inactive group to the right.
             */
            function arrangeMove(dockview: DockviewComponent) {
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const p2 = dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { referencePanel: 'p1', direction: 'right' },
                });
                const p3 = dockview.addPanel({
                    id: 'p3',
                    component: 'default',
                    position: { referencePanel: 'p1' },
                });
                p1.api.setActive();

                expect(dockview.activeGroup).toBe(p1.group);
                expect(p1.group).toBe(p3.group);
                expect(p1.group).not.toBe(p2.group);
                expect(p1.api.isActive).toBe(true);
                expect(p2.api.isActive).toBe(false);
                expect(p3.api.isActive).toBe(false);

                return { p1, p2, p3 };
            }

            test('moveTo with skipSetActive clears the moved panel active flag', () => {
                const dockview = create();
                const { p1, p2, p3 } = arrangeMove(dockview);
                const events = recordActive([p1, p2, p3]);

                p1.api.moveTo({
                    group: p2.group,
                    position: 'center',
                    skipSetActive: true,
                });

                // the destination keeps its active panel and stays inactive
                expect(p1.group).toBe(p2.group);
                expect(p2.group.activePanel).toBe(p2);
                expect(dockview.activeGroup).toBe(p3.group);
                expect(dockview.activePanel).toBe(p3);

                // the moved panel is neither visible nor active; the flags
                // must agree
                expect(p1.api.isVisible).toBe(false);
                expect(p1.api.isActive).toBe(false);
                expect(p3.api.isActive).toBe(true);
                // p2 heads an inactive group, so it is not active either
                expect(p2.api.isActive).toBe(false);

                expect(events).toEqual({ p1: [false], p2: [], p3: [true] });
            });

            test('moveTo without skipSetActive activates the moved panel in the destination', () => {
                const dockview = create();
                const { p1, p2, p3 } = arrangeMove(dockview);
                const events = recordActive([p1, p2, p3]);

                p1.api.moveTo({ group: p2.group, position: 'center' });

                expect(p1.group).toBe(p2.group);
                expect(dockview.activeGroup).toBe(p2.group);
                expect(dockview.activePanel).toBe(p1);

                expect(p1.api.isActive).toBe(true);
                expect(p1.api.isVisible).toBe(true);
                expect(p2.api.isActive).toBe(false);
                expect(p3.api.isActive).toBe(false);

                // p1 stays active across the move; p3 heads the source group
                // until that group loses activation
                expect(events).toEqual({
                    p1: [],
                    p2: [],
                    p3: [true, false],
                });
            });

            test('panel added to the already-active group reports that group deactivating', () => {
                const dockview = create();
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const p2 = dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { referencePanel: 'p1', direction: 'right' },
                });
                expect(dockview.activeGroup).toBe(p2.group);

                const p3 = dockview.addPanel({
                    id: 'p3',
                    component: 'default',
                    position: { referencePanel: 'p2' },
                });
                expect(p3.group).toBe(p2.group);
                expect(p3.api.isGroupActive).toBe(true);

                const events: boolean[] = [];
                p3.api.onDidActiveGroupChange((e) => events.push(e.isActive));

                dockview.doSetGroupActive(p1.group);
                expect(p3.api.isGroupActive).toBe(false);
                expect(events).toEqual([false]);

                dockview.doSetGroupActive(p2.group);
                expect(p3.api.isGroupActive).toBe(true);
                expect(events).toEqual([false, true]);
            });

            test('panel moved into the already-active group with skipSetActive reports that group deactivating', () => {
                const dockview = create();
                const p0 = dockview.addPanel({
                    id: 'p0',
                    component: 'default',
                });
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                    position: { referencePanel: 'p0', direction: 'right' },
                });
                const p2 = dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { referencePanel: 'p1', direction: 'right' },
                });
                expect(dockview.activeGroup).toBe(p2.group);
                expect(p1.api.isGroupActive).toBe(false);

                const events: boolean[] = [];
                p1.api.onDidActiveGroupChange((e) => events.push(e.isActive));

                p1.api.moveTo({
                    group: p2.group,
                    position: 'center',
                    skipSetActive: true,
                });
                expect(p1.group).toBe(p2.group);
                expect(dockview.activeGroup).toBe(p2.group);
                expect(p1.api.isGroupActive).toBe(true);
                // the destination was already active, so its state never
                // re-fired; the crossing from an inactive group into it is
                // reported by the move itself
                expect(events).toEqual([true]);

                dockview.doSetGroupActive(p0.group);
                expect(p1.api.isGroupActive).toBe(false);
                expect(events).toEqual([true, false]);

                dockview.doSetGroupActive(p2.group);
                expect(p1.api.isGroupActive).toBe(true);
                expect(events).toEqual([true, false, true]);
            });

            test('panel moved into a group that is then activated keeps tracking that group', () => {
                const dockview = create();
                const p0 = dockview.addPanel({
                    id: 'p0',
                    component: 'default',
                });
                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                    position: { referencePanel: 'p0', direction: 'right' },
                });
                const p2 = dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { referencePanel: 'p1', direction: 'right' },
                });
                dockview.doSetGroupActive(p1.group);
                expect(p1.api.isGroupActive).toBe(true);
                const sourceGroup = p1.group;

                const events: boolean[] = [];
                p1.api.onDidActiveGroupChange((e) => events.push(e.isActive));

                p1.api.moveTo({ group: p2.group, position: 'center' });
                expect(p1.group).toBe(p2.group);
                expect(dockview.activeGroup).toBe(p2.group);
                expect(p1.api.isGroupActive).toBe(true);
                // p1 left an active group for an inactive one, which was then
                // activated: both transitions are reported, in order
                expect(events).toEqual([false, true]);
                // the emptied source group is gone
                expect(dockview.groups).not.toContain(sourceGroup);

                dockview.doSetGroupActive(p0.group);
                expect(p1.api.isGroupActive).toBe(false);
                expect(events).toEqual([false, true, false]);

                dockview.doSetGroupActive(p1.group);
                expect(p1.api.isGroupActive).toBe(true);
                expect(events).toEqual([false, true, false, true]);
            });

            function recordGroupActive(panels: IDockviewPanel[]) {
                const events: Record<string, boolean[]> = {};
                for (const panel of panels) {
                    events[panel.id] = [];
                    panel.api.onDidActiveGroupChange((e) =>
                        events[panel.id].push(e.isActive)
                    );
                }
                return events;
            }

            /**
             * The last value a panel reported through `onDidActiveGroupChange`
             * must agree with `api.isGroupActive` once the mutation settles,
             * and the stream never repeats a value.
             */
            function expectGroupActiveSettled(
                panels: IDockviewPanel[],
                events: Record<string, boolean[]>
            ) {
                for (const panel of panels) {
                    const stream = events[panel.id];
                    for (let i = 1; i < stream.length; i++) {
                        expect(stream[i]).not.toBe(stream[i - 1]);
                    }
                    if (stream.length > 0) {
                        expect(stream[stream.length - 1]).toBe(
                            panel.api.isGroupActive
                        );
                    }
                }
            }

            test('moveTo out of the active group reports leaving it before the destination activates', () => {
                const dockview = create();
                const { p1, p2, p3 } = arrangeMove(dockview);
                const panels = [p1, p2, p3];
                const events = recordGroupActive(panels);

                p1.api.moveTo({ group: p2.group, position: 'center' });

                expect(p1.group).toBe(p2.group);
                expect(dockview.activeGroup).toBe(p2.group);
                expect(p1.api.isGroupActive).toBe(true);
                expect(p2.api.isGroupActive).toBe(true);
                expect(p3.api.isGroupActive).toBe(false);

                // p1 is re-homed into the inactive destination first, and only
                // then is that destination activated
                expect(events).toEqual({
                    p1: [false, true],
                    p2: [true],
                    p3: [false],
                });
                expectGroupActiveSettled(panels, events);
            });

            test('moveTo with skipSetActive out of the active group reports the moved panel leaving it', () => {
                const dockview = create();
                const { p1, p2, p3 } = arrangeMove(dockview);
                const panels = [p1, p2, p3];
                const events = recordGroupActive(panels);

                p1.api.moveTo({
                    group: p2.group,
                    position: 'center',
                    skipSetActive: true,
                });

                expect(p1.group).toBe(p2.group);
                expect(dockview.activeGroup).toBe(p3.group);
                expect(p1.api.isGroupActive).toBe(false);
                expect(p2.api.isGroupActive).toBe(false);
                expect(p3.api.isGroupActive).toBe(true);

                // nothing is activated, so the only transition is p1's
                expect(events).toEqual({ p1: [false], p2: [], p3: [] });
                expectGroupActiveSettled(panels, events);
            });

            test('merging the active group into an inactive group reports each panel leaving then arriving', () => {
                const dockview = create();
                const { p1, p2, p3 } = arrangeMove(dockview);
                const panels = [p1, p2, p3];
                const events = recordGroupActive(panels);

                p1.group.api.moveTo({ group: p2.group, position: 'center' });

                expect(p1.group).toBe(p2.group);
                expect(p3.group).toBe(p2.group);
                expect(dockview.activeGroup).toBe(p2.group);
                expect(p1.api.isGroupActive).toBe(true);
                expect(p2.api.isGroupActive).toBe(true);
                expect(p3.api.isGroupActive).toBe(true);

                expect(events).toEqual({
                    p1: [false, true],
                    p2: [true],
                    p3: [false, true],
                });
                expectGroupActiveSettled(panels, events);
            });

            test('panel re-homed from an active floating group into an inactive grid group reports leaving then arriving', () => {
                const dockview = create();
                const { p1, p2, p3 } = arrangeMove(dockview);

                dockview.addFloatingGroup(p1);
                expect(p1.api.location.type).toBe('floating');
                expect(p1.api.isGroupActive).toBe(true);
                expect(p2.api.isGroupActive).toBe(false);

                const panels = [p1, p2, p3];
                const events = recordGroupActive(panels);

                p1.api.moveTo({ group: p2.group, position: 'center' });

                expect(p1.group).toBe(p2.group);
                expect(p1.api.location.type).toBe('grid');
                expect(dockview.activeGroup).toBe(p2.group);
                expect(p1.api.isGroupActive).toBe(true);

                expect(events).toEqual({
                    p1: [false, true],
                    p2: [true],
                    p3: [],
                });
                expectGroupActiveSettled(panels, events);
                expect(dockview.floatingGroups).toHaveLength(0);
            });
        });

        test('that can add panel', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            expect(api.activePanel).toBe(panel1);

            api.addPanel({
                id: 'panel_2',
                component: 'default',
                inactive: true,
            });
            expect(api.activePanel).toBe(panel1);
        });

        test('that can add panel with absolute direction', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
                position: { direction: 'right' },
            });
            expect(api.activePanel).toBe(panel1);

            api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right' },
                inactive: true,
            });
            expect(api.activePanel).toBe(panel1);
        });

        test('that can add floating panel', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
                floating: true,
            });
            expect(api.activePanel).toBe(panel1);

            api.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
                inactive: true,
            });
            expect(api.activePanel).toBe(panel1);
        });

        test('that can add panel positional to another (within)', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            expect(api.activePanel).toBe(panel1);

            const panel2 = api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'within', referencePanel: panel1 },
                inactive: true,
            });
            expect(api.activePanel).toBe(panel1);
            expect(panel1.group.model.activePanel).toBe(panel1);
            expect(panel2.view.content.element.parentElement).toBeNull();
        });

        test('that can add an inactive panel to a new group without activating the group', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            const panel1 = api.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            expect(api.activePanel).toBe(panel1);

            const panel2 = api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { direction: 'right', referencePanel: panel1 },
                inactive: true,
            });
            expect(api.activePanel).toBe(panel1);
            expect(panel2.group).not.toBe(panel1.group);
            expect(panel2.group.model.activePanel).toBe(panel2);
            expect(panel2.view.content.element.parentElement).toBeTruthy();
        });
    });

    describe('events flow', () => {
        test('that floating a panel should not call an additional addPanel event', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);

            let addPanelCount = 0;
            let addGroupCount = 0;

            api.onDidAddPanel((event) => {
                addPanelCount++;
            });
            api.onDidAddGroup((event) => {
                addGroupCount++;
            });

            api.addPanel({
                id: 'panel_1',
                component: 'default',
            });
            const panel2 = api.addPanel({
                id: 'panel_2',
                component: 'default',
                position: { referencePanel: 'panel_1' },
            });

            expect(addPanelCount).toBe(2);
            expect(addGroupCount).toBe(1);

            api.addFloatingGroup(panel2);

            expect(addPanelCount).toBe(2);
            expect(addGroupCount).toBe(2);
        });
    });

    test('that `onDidLayoutChange` only subscribes to events after initial subscription time', () => {
        jest.useFakeTimers();

        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
        const api = new DockviewApi(dockview);

        dockview.layout(1000, 1000);

        let a = 0;

        api.onDidLayoutChange((e) => {
            a++;
        });

        api.addPanel({
            id: 'panel_1',
            component: 'default',
        });
        api.addPanel({
            id: 'panel_2',
            component: 'default',
        });
        api.addPanel({
            id: 'panel_3',
            component: 'default',
        });

        let b = 0;

        api.onDidLayoutChange((e) => {
            b++;
        });

        jest.runAllTicks();

        expect(a).toBe(1);
        expect(b).toBe(0);
    });

    test('addGroup with absolute position', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
        const api = new DockviewApi(dockview);

        dockview.layout(1000, 1000);

        api.addPanel({
            id: 'panel_1',
            component: 'default',
        });
        api.addPanel({
            id: 'panel_2',
            component: 'default',
        });
        const panel3 = api.addPanel({
            id: 'panel_3',
            component: 'default',
            position: { direction: 'right' },
        });

        expect(api.panels).toHaveLength(3);
        expect(api.groups).toHaveLength(2);

        api.addGroup({ direction: 'left' });

        expect(api.panels).toHaveLength(3);
        expect(api.groups).toHaveLength(3);
    });

    test('addGroup calls normalize method on gridview', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
        const api = new DockviewApi(dockview);

        dockview.layout(1000, 1000);

        // Add initial panel
        api.addPanel({
            id: 'panel_1',
            component: 'default',
        });

        // Access gridview through the (any) cast to bypass protected access
        const gridview = (dockview as any).gridview;

        // Mock the normalize method to verify it's called
        const normalizeSpy = jest.spyOn(gridview, 'normalize');

        // Adding a group should trigger normalization
        api.addGroup({ direction: 'left' });

        // Verify normalize was called during addGroup
        expect(normalizeSpy).toHaveBeenCalled();

        // Should have the new empty group plus the existing group with panels
        expect(api.panels).toHaveLength(1);
        expect(api.groups).toHaveLength(2);

        normalizeSpy.mockRestore();
    });

    test('add group with custom group is', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });
        const api = new DockviewApi(dockview);

        dockview.layout(1000, 1000);

        const panel1 = api.addPanel({
            id: 'panel_1',
            component: 'default',
        });

        const group1 = api.addGroup({
            id: 'group_1',
            direction: 'left',
        });

        const group2 = api.addGroup({
            id: 'group_2',
            direction: 'left',
            referencePanel: panel1,
        });

        const group3 = api.addGroup({
            id: 'group_3',
            direction: 'left',
            referenceGroup: panel1.api.group,
        });

        expect(group1.api.id).toBe('group_1');
        expect(group2.api.id).toBe('group_2');
        expect(group3.api.id).toBe('group_3');
    });

    describe('dndEdges', () => {
        test('that can init dndEdges property', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                dndEdges: {
                    size: { value: 100, type: 'pixels' },
                    activationSize: { value: 5, type: 'percentage' },
                },
            });
            const api = new DockviewApi(dockview);

            dockview.layout(1000, 1000);
        });
    });

    describe('GitHub Issue #991 - Group remains active after tab header space drag', () => {
        let container: HTMLElement;

        beforeEach(() => {
            container = document.createElement('div');
        });

        test('single panel group remains active after move to edge', () => {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const originalGroup = panel1.group;

            dockview.doSetGroupActive(originalGroup);
            expect(dockview.activeGroup).toBe(originalGroup);
            expect(dockview.activePanel?.id).toBe('panel1');

            panel1.api.moveTo({ position: 'right' });

            expect(dockview.activeGroup).toBeTruthy();
            expect(dockview.activePanel).toBeTruthy();
            expect(dockview.activePanel?.id).toBe('panel1');

            // When moving a single panel to an edge, the existing group gets repositioned
            // rather than creating a new group (since there would be no panels left in the original group)
            expect(panel1.group).toBe(originalGroup);
            expect(dockview.activeGroup).toBe(panel1.group);
        });

        test('merged group becomes active after center position group move', () => {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;
            const group1 = panel1.group;
            const group2 = panel2.group;

            dockview.doSetGroupActive(group1);
            expect(dockview.activeGroup).toBe(group1);
            expect(dockview.activePanel?.id).toBe('panel1');

            dockview.moveGroupOrPanel({
                from: { groupId: group2.id },
                to: { group: group1, position: 'center' },
            });

            expect(dockview.activeGroup).toBeTruthy();
            expect(dockview.activePanel).toBeTruthy();
            expect(panel1.group).toBe(panel2.group);
        });

        test('panel content remains visible after group move', () => {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const panel1 = dockview.getGroupPanel('panel1')!;

            expect(panel1.view.content.element.parentElement).toBeTruthy();

            panel1.api.moveTo({ position: 'left' });

            expect(panel1.view.content.element.parentElement).toBeTruthy();
            expect(dockview.activePanel?.id).toBe('panel1');

            expect(panel1.api.isVisible).toBe(true);
            expect(panel1.api.isActive).toBe(true);
        });

        test('first panel in group does not get skipSetActive when moved', () => {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const group = panel1.group;

            expect(dockview.activeGroup).toBe(group);
            expect(dockview.activePanel?.id).toBe('panel1');
            expect(panel1.view.content.element.parentElement).toBeTruthy();

            panel1.api.moveTo({ position: 'right' });

            expect(panel1.view.content.element.parentElement).toBeTruthy();
            expect(dockview.activePanel?.id).toBe('panel1');
            expect(panel1.api.isActive).toBe(true);
        });

        test('skipSetActive option prevents automatic group activation', () => {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dockview.layout(1000, 1000);

            dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;
            const group1 = panel1.group;
            const group2 = panel2.group;

            dockview.doSetGroupActive(group2);
            expect(dockview.activeGroup).toBe(group2);

            dockview.moveGroupOrPanel({
                from: { groupId: group2.id },
                to: { group: group1, position: 'center' },
                skipSetActive: true,
            });

            expect(dockview.activeGroup).toBeTruthy();
            expect(dockview.activePanel).toBeTruthy();
        });
    });

    describe('issue reproduction', () => {
        test('issue 1050: setSize followed immediately by setVisible(false) should preserve size', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(800, 600);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(panel1.group.api.width).toBe(400);
            expect(panel2.group.api.width).toBe(400);

            panel1.group.api.setSize({ width: 350 });
            expect(panel1.group.api.width).toBe(350);

            panel1.group.api.setVisible(false);

            expect(panel1.group.api.isVisible).toBe(false);

            panel1.group.api.setVisible(true);

            // The width should be preserved as 350px, not reverted to initial/minimal size
            expect(panel1.group.api.width).toBe(350);
        });

        test('issue 1050 variant: test that fix works with multiple size changes', () => {
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            dockview.layout(800, 600);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            panel1.group.api.setSize({ width: 350 });
            expect(panel1.group.api.width).toBe(350);

            panel1.group.api.setSize({ width: 400 });
            expect(panel1.group.api.width).toBe(400);

            panel1.group.api.setVisible(false);
            expect(panel1.group.api.isVisible).toBe(false);

            panel1.group.api.setVisible(true);

            // The most recent size (400px) should be preserved
            expect(panel1.group.api.width).toBe(400);
        });

        test('issue 1050: setSize then setVisible(false) before the first layout is applied on show', () => {
            // The ordering from the original report: both calls run in
            // onReady, before the component has been laid out. The group
            // reports its minimum size at that point, so the size can only
            // be honoured once the group becomes visible after layout.
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            panel1.group.api.setSize({ width: 350 });
            panel1.group.api.setVisible(false);

            dockview.layout(1000, 600);

            panel1.group.api.setVisible(true);

            expect(panel1.group.api.width).toBe(350);
        });

        test('setSize before the first layout applies at that layout and is not re-applied later', () => {
            // Unlike the test above the group stays visible through the
            // first layout. The splitview holds the request until it has a
            // usable size, so the first layout applies it; a hide/show
            // afterwards keeps that size and re-applies nothing.
            const container = document.createElement('div');

            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            dockview.addPanel({
                id: 'panel2',
                component: 'default',
                position: { direction: 'right' },
            });

            panel1.group.api.setSize({ width: 350 });

            dockview.layout(1000, 600);
            expect(panel1.group.api.width).toBe(350);

            panel1.group.api.setVisible(false);
            panel1.group.api.setVisible(true);

            expect(panel1.group.api.width).toBe(350);
        });

        describe('issue 1688: setSize on a visible group must not be re-applied later', () => {
            // https://github.com/dockview/dockview/issues/1688
            // A size set on a visible group applies at once. Any resize
            // after it is the newer intent, so a later hide/show (including
            // maximize/restore of another group) must keep that resize.
            function setup() {
                const container = document.createElement('div');

                const dockview = new DockviewComponent(container, {
                    createComponent(options) {
                        switch (options.name) {
                            case 'default':
                                return new PanelContentPartTest(
                                    options.id,
                                    options.name
                                );
                            default:
                                throw new Error(`unsupported`);
                        }
                    },
                });

                dockview.layout(1000, 600);

                const a = dockview.addPanel({
                    id: 'a',
                    component: 'default',
                });

                const b = dockview.addPanel({
                    id: 'b',
                    component: 'default',
                    position: { direction: 'right' },
                });

                return { dockview, a: a.group, b: b.group };
            }

            test('not re-applied after maximize/restore of another group', () => {
                const { dockview, a, b } = setup();

                a.api.setSize({ width: 300 });
                expect(a.api.width).toBe(300);

                // stands in for a later sash drag
                b.api.setSize({ width: 400 });
                expect(a.api.width).toBe(600);

                b.api.maximize();
                dockview.exitMaximizedGroup();

                expect(a.api.width).toBe(600);
            });

            test('not re-applied after hide/show', () => {
                const { a, b } = setup();

                a.api.setSize({ width: 300 });
                b.api.setSize({ width: 400 });
                expect(a.api.width).toBe(600);

                a.api.setVisible(false);
                a.api.setVisible(true);

                expect(a.api.width).toBe(600);
            });

            test('a request the layout clamps is dropped once a later resize lands', () => {
                const { a, b } = setup();

                // wider than the container: clamped by b's minimum width
                a.api.setSize({ width: 5000 });
                expect(a.api.width).toBe(900);

                b.api.setSize({ width: 400 });
                expect(a.api.width).toBe(600);

                a.api.setVisible(false);
                a.api.setVisible(true);

                expect(a.api.width).toBe(600);
            });

            test('not re-applied after a container resize then hide/show', () => {
                const { dockview, a } = setup();

                a.api.setSize({ width: 300 });
                expect(a.api.width).toBe(300);

                dockview.layout(1200, 600);
                expect(a.api.width).toBe(360);

                a.api.setVisible(false);
                a.api.setVisible(true);

                expect(a.api.width).toBe(360);
            });

            test('not re-applied after a sash drag then hide/show', () => {
                const { dockview, a, b } = setup();

                a.api.setSize({ width: 300 });
                expect(a.api.width).toBe(300);
                expect(b.api.width).toBe(700);

                const sash = dockview.element.querySelector(
                    '.dv-sash'
                ) as HTMLElement;
                expect(sash).toBeTruthy();

                fireEvent(
                    sash,
                    new MouseEvent('pointerdown', {
                        clientX: 300,
                        clientY: 100,
                    })
                );
                fireEvent(
                    document,
                    new MouseEvent('pointermove', {
                        clientX: 600,
                        clientY: 100,
                    })
                );
                fireEvent(
                    document,
                    new MouseEvent('pointerup', { clientX: 600, clientY: 100 })
                );

                expect(a.api.width).toBe(600);
                expect(b.api.width).toBe(400);

                a.api.setVisible(false);
                a.api.setVisible(true);

                expect(a.api.width).toBe(600);
            });

            test('a request the layout clamps survives a layout pass reporting the same size', () => {
                const { dockview, a, b } = setup();

                a.api.setSize({ width: 5000 });
                expect(a.api.width).toBe(900);

                // the same dimensions again: not a resize
                dockview.layout(1000, 600);
                expect(a.api.width).toBe(900);

                a.api.setVisible(false);
                // room opens up while the group is hidden
                b.api.setConstraints({ minimumWidth: 50 });
                a.api.setVisible(true);

                // the request is re-applied and clamped against the new room
                expect(a.api.width).toBe(950);
            });

            test('a size set while hidden is still applied on show', () => {
                const { a, b } = setup();

                a.api.setVisible(false);
                a.api.setSize({ width: 300 });

                // resizing the remaining visible group must not discard the
                // pending size of the hidden one
                b.api.setSize({ width: 900 });

                a.api.setVisible(true);

                expect(a.api.width).toBe(300);
            });

            test('a size set while hidden survives adding a panel to that group', () => {
                const { dockview, a } = setup();

                a.api.setVisible(false);
                a.api.setSize({ width: 300 });

                // addPanel calls setSize on the target group with the
                // initialWidth/initialHeight options, both undefined here
                dockview.addPanel({
                    id: 'c',
                    component: 'default',
                    position: { referenceGroup: a },
                });

                a.api.setVisible(true);

                expect(a.api.width).toBe(300);
            });
        });

        test('issue 1020: addGroup + moveTo with defaultRenderer="always" repositions panel overlay', async () => {
            // Reproduces https://github.com/dockview/dockview/issues/1020
            // The user split a group by creating a new adjacent group and
            // moving the active panel into it. With defaultRenderer="always"
            // the panel's content overlay stayed at the old grid coordinates
            // until a resize fired. The fix wires _onDidMovePanel to
            // debouncedUpdateAllPositions on the dockview component so every
            // programmatic move re-runs the overlay positioning pass.

            // An earlier test in this file enables fake timers without
            // restoring them, which makes the requestAnimationFrame await
            // below hang and time out. Force real timers here so the
            // animation-frame callback actually fires.
            jest.useRealTimers();

            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
                defaultRenderer: 'always',
            });
            dv.layout(1000, 1000);

            const panel1 = dv.addPanel({
                id: 'panel1',
                component: 'default',
            });

            expect(panel1.api.renderer).toBe('always');
            const sourceGroup = panel1.api.group;

            const updateSpy = jest.spyOn(
                dv.overlayRenderContainer,
                'updateAllPositions'
            );

            // Mirror the user's exact onClick pattern.
            const newGroup = dv.api.addGroup({
                direction: 'right',
                referenceGroup: sourceGroup,
            });
            panel1.api.moveTo({
                group: newGroup,
                skipSetActive: false,
            });

            expect(panel1.group).toBe(newGroup);
            expect(newGroup.activePanel?.id).toBe('panel1');
            expect(dv.groups).not.toContain(sourceGroup);

            // The fix schedules updateAllPositions on the next animation
            // frame via debouncedUpdateAllPositions(). Without the
            // _onDidMovePanel listener this assertion fails; the overlay
            // would only reposition on the next external resize.
            await new Promise((resolve) => requestAnimationFrame(resolve));
            expect(updateSpy).toHaveBeenCalled();

            expect(panel1.view.content.element.parentElement).toBeTruthy();

            updateSpy.mockRestore();
            dv.dispose();
        });
    });

    describe('renderer: always with fromJSON', () => {
        test('inactive panel with defaultRenderer="always" is attached to DOM after fromJSON', () => {
            dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                defaultRenderer: 'always',
            });
            dockview.layout(1000, 1000);

            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1', 'panel2'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 1000,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        title: 'panel1',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                    },
                },
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;

            expect(panel1.api.isActive).toBe(true);
            expect(panel2.api.isActive).toBe(false);

            // Both panels should use "always" renderer via defaultRenderer
            expect(panel1.api.renderer).toBe('always');
            expect(panel2.api.renderer).toBe('always');

            // The inactive panel's content should be attached to the DOM
            // (via the overlay render container)
            expect(panel2.view.content.element.parentElement).toBeTruthy();
        });

        test('inactive panel with per-panel renderer="always" is attached to DOM after fromJSON', () => {
            dockview.layout(1000, 1000);

            dockview.fromJSON({
                activeGroup: 'group-1',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: ['panel1', 'panel2'],
                                    id: 'group-1',
                                    activeView: 'panel1',
                                },
                                size: 1000,
                            },
                        ],
                        size: 1000,
                    },
                    height: 1000,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {
                    panel1: {
                        id: 'panel1',
                        contentComponent: 'default',
                        title: 'panel1',
                        renderer: 'onlyWhenVisible',
                    },
                    panel2: {
                        id: 'panel2',
                        contentComponent: 'default',
                        title: 'panel2',
                        renderer: 'always',
                    },
                },
            });

            const panel1 = dockview.getGroupPanel('panel1')!;
            const panel2 = dockview.getGroupPanel('panel2')!;

            expect(panel1.api.isActive).toBe(true);
            expect(panel2.api.isActive).toBe(false);

            expect(panel1.api.renderer).toBe('onlyWhenVisible');
            expect(panel2.api.renderer).toBe('always');

            // The inactive "always" panel's content should be attached to the DOM
            expect(panel2.view.content.element.parentElement).toBeTruthy();

            expect(dockview.element.contains(panel1.view.content.element)).toBe(
                true
            );
        });

        test('inactive "always" panel added with inactive:true keeps the active "onlyWhenVisible" panel mounted (#1675)', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'onlyWhenVisible',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                inactive: true,
                position: { referencePanel: 'panel1', direction: 'within' },
            });

            expect(panel1.api.isActive).toBe(true);
            expect(panel2.api.isActive).toBe(false);
            expect(dockview.element.contains(panel1.view.content.element)).toBe(
                true
            );
            expect(panel2.view.content.element.parentElement).toBeTruthy();
        });

        test('changing the renderer of an inactive panel keeps the active panel mounted (#1675)', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'onlyWhenVisible',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'onlyWhenVisible',
                position: { referencePanel: 'panel1', direction: 'within' },
            });
            panel1.api.setActive();

            panel2.api.setRenderer('always');

            expect(panel1.api.isActive).toBe(true);
            expect(dockview.element.contains(panel1.view.content.element)).toBe(
                true
            );
            expect(panel2.view.content.element.parentElement).toBeTruthy();

            panel2.api.setRenderer('onlyWhenVisible');

            expect(dockview.element.contains(panel1.view.content.element)).toBe(
                true
            );
            expect(panel2.view.content.element.parentElement).toBeNull();
        });

        test('moving an inactive "always" panel into a group keeps its active "onlyWhenVisible" panel mounted (#1675)', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'onlyWhenVisible',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                position: { direction: 'right' },
            });
            dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: { referencePanel: 'panel2', direction: 'within' },
            });
            panel1.api.setActive();

            // The path a group move (and a live popout) takes for inactive panels.
            dockview.moveGroupOrPanel({
                from: { groupId: panel2.api.group.id, panelId: 'panel2' },
                to: { group: panel1.api.group, position: 'center' },
                skipSetActive: true,
            });

            expect(panel2.api.group).toBe(panel1.api.group);
            expect(panel1.api.isActive).toBe(true);
            expect(dockview.element.contains(panel1.view.content.element)).toBe(
                true
            );
            expect(panel2.view.content.element.parentElement).toBeTruthy();
        });

        test('swapping the render container keeps the active "onlyWhenVisible" panel mounted once', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
                renderer: 'onlyWhenVisible',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
                renderer: 'always',
                inactive: true,
                position: { referencePanel: 'panel1', direction: 'within' },
            });

            const onShow = jest.fn();
            panel1.view.content.onShow = onShow;

            const host = document.createElement('div');
            dockview.element.appendChild(host);
            panel1.api.group.model.renderContainer = new OverlayRenderContainer(
                host,
                dockview
            );

            expect(panel1.api.isActive).toBe(true);
            expect(dockview.element.contains(panel1.view.content.element)).toBe(
                true
            );
            expect(onShow).toHaveBeenCalledTimes(1);
            expect(host.contains(panel2.view.content.element)).toBe(true);
        });
    });

    describe('tab groups edge cases', () => {
        test('tab moved to another group panel leaves its tab group', () => {
            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
                position: {
                    direction: 'right',
                    referencePanel: 'panel1',
                },
            });

            const groupId = panel1.group.id;
            const tabGroup = dockview.api.createTabGroup({
                groupId,
                label: 'Test',
                color: 'blue',
            });

            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tabGroup.id,
                panelId: 'panel1',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tabGroup.id,
                panelId: 'panel2',
            });

            expect(tabGroup.panelIds).toEqual(['panel1', 'panel2']);

            dockview.moveGroupOrPanel({
                from: { groupId: groupId, panelId: 'panel2' },
                to: { group: panel3.group, position: 'center' },
            });

            expect(tabGroup.containsPanel('panel2')).toBe(false);
            expect(tabGroup.panelIds).toEqual(['panel1']);
        });

        test('collapsed group with single tab auto-destroys when tab is closed', () => {
            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            const groupId = panel1.group.id;
            const tabGroup = dockview.api.createTabGroup({
                groupId,
                label: 'Solo',
                color: 'red',
            });

            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tabGroup.id,
                panelId: 'panel1',
            });

            tabGroup.collapse();
            expect(tabGroup.collapsed).toBe(true);

            dockview.removePanel(panel1);

            // Tab group should have been auto-destroyed (isEmpty triggers dispose)
            expect(
                dockview.api.getTabGroups({ groupId: panel2.group.id })
            ).toHaveLength(0);
        });

        test('no-label group chip renders with empty label class', () => {
            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            const groupId = panel1.group.id;
            const tabGroup = dockview.api.createTabGroup({
                groupId,
                color: 'green',
            });

            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tabGroup.id,
                panelId: 'panel1',
            });

            // Force synchronous chip rendering (updateTabGroups is
            // normally batched via queueMicrotask)
            (panel1.group.model as any).tabsContainer.tabs.updateTabGroups();

            expect(tabGroup.label).toBe('');

            const chips =
                panel1.group.element.querySelectorAll('.dv-tab-group-chip');
            expect(chips.length).toBeGreaterThan(0);

            const labelEl = chips[0].querySelector('.dv-tab-group-chip-label');
            expect(labelEl).toBeTruthy();
            expect(labelEl!.textContent).toBe('');
            expect(
                labelEl!.classList.contains('dv-tab-group-chip-label--empty')
            ).toBe(true);
        });

        test('toJSON/fromJSON round-trip preserves tab groups', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
            });

            const groupId = panel1.group.id;

            const tg1 = dockview.api.createTabGroup({
                groupId,
                label: 'Alpha',
                color: 'blue',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg1.id,
                panelId: 'panel1',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg1.id,
                panelId: 'panel2',
            });
            tg1.collapse();

            const tg2 = dockview.api.createTabGroup({
                groupId,
                label: 'Beta',
                color: 'red',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg2.id,
                panelId: 'panel3',
            });

            const state = dockview.toJSON();
            dockview.fromJSON(state);

            const restoredGroup = dockview.api.panels[0].group;
            const restored = dockview.api.getTabGroups({
                groupId: restoredGroup.id,
            });
            expect(restored).toHaveLength(2);

            const r1 = restored.find((tg) => tg.label === 'Alpha')!;
            expect(r1).toBeDefined();
            expect(r1.color).toBe('blue');
            expect(r1.collapsed).toBe(true);
            expect(r1.panelIds).toEqual(['panel1', 'panel2']);

            const r2 = restored.find((tg) => tg.label === 'Beta')!;
            expect(r2).toBeDefined();
            expect(r2.color).toBe('red');
            expect(r2.collapsed).toBe(false);
            expect(r2.panelIds).toEqual(['panel3']);

            // Second round-trip to ensure stability
            expect(JSON.parse(JSON.stringify(dockview.toJSON()))).toEqual(
                JSON.parse(JSON.stringify(state))
            );
        });

        test('fromJSON with collapsed tab groups does not activate collapsed panels', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
            });

            const groupId = panel1.group.id;

            const tg1 = dockview.api.createTabGroup({
                groupId,
                label: 'Collapsed',
                color: 'blue',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg1.id,
                panelId: 'panel1',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg1.id,
                panelId: 'panel2',
            });
            tg1.collapse();

            // panel3 is ungrouped and should be the active panel
            expect(panel1.group.activePanel?.id).toBe('panel3');

            const state = dockview.toJSON();
            dockview.fromJSON(state);

            // After restore, the active panel should not be in the collapsed group
            const restoredGroup = dockview.api.panels[0].group;
            const activeId = restoredGroup.activePanel?.id;

            expect(activeId).toBe('panel3');

            const restored = dockview.api.getTabGroups({
                groupId: restoredGroup.id,
            });
            const collapsedGroup = restored.find(
                (tg) => tg.label === 'Collapsed'
            );
            expect(collapsedGroup).toBeDefined();
            expect(collapsedGroup!.collapsed).toBe(true);
        });

        test('fromJSON with all panels in collapsed groups shows watermark', () => {
            dockview.layout(1000, 1000);

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            const groupId = panel1.group.id;

            const tg = dockview.api.createTabGroup({
                groupId,
                label: 'AllCollapsed',
                color: 'red',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg.id,
                panelId: 'panel1',
            });
            dockview.api.addPanelToTabGroup({
                groupId,
                tabGroupId: tg.id,
                panelId: 'panel2',
            });
            tg.collapse();

            const state = dockview.toJSON();
            dockview.fromJSON(state);

            // All panels are in collapsed groups, so no active panel and the
            // watermark should be shown
            const restoredGroup = dockview.api.panels[0].group;
            const restored = dockview.api.getTabGroups({
                groupId: restoredGroup.id,
            });
            expect(restored[0].collapsed).toBe(true);
        });
    });

    describe('edge panels', () => {
        function createFixedDockview(
            c: HTMLElement,
            positions: ('left' | 'right' | 'top' | 'bottom')[],
            overrideOptions?: Partial<
                Record<'left' | 'right' | 'top' | 'bottom', EdgeGroupOptions>
            >
        ) {
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            for (const pos of positions) {
                dv.addEdgeGroup(pos, {
                    id: `${pos}-group`,
                    ...overrideOptions?.[pos],
                });
            }
            return dv;
        }

        test('addGroup relative to an edge group with a direction throws before changing anything', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 500);
            dv.addPanel({ id: 'p1', component: 'default' });
            const edgePanel = dv.addPanel({
                id: 'e1',
                component: 'default',
                position: { referenceGroup: 'left-group' },
            });
            const edgeGroup = dv.getEdgeGroupPanel('left')!;
            expect(edgePanel.group).toBe(edgeGroup);
            const groupCount = dv.groups.length;
            const before = JSON.stringify(dv.toJSON());
            const added: unknown[] = [];
            dv.onDidAddGroup((g) => added.push(g));

            expect(() =>
                dv.addGroup({ referenceGroup: edgeGroup, direction: 'right' })
            ).toThrow(/edge group/);
            expect(() =>
                dv.addGroup({ referencePanel: edgePanel, direction: 'below' })
            ).toThrow(/edge group/);
            expect(() =>
                dv.addGroup({
                    referenceGroup: 'left-group',
                    direction: 'above',
                })
            ).toThrow(/edge group/);

            expect(dv.groups).toHaveLength(groupCount);
            expect(added).toHaveLength(0);
            expect(JSON.stringify(dv.toJSON())).toBe(before);
            dv.dispose();
        });

        test('getEdgeGroup returns DockviewGroupPanelApi for configured positions', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left', 'right']);
            expect(dv.getEdgeGroup('left')).toBeDefined();
            expect(dv.getEdgeGroup('right')).toBeDefined();
            dv.dispose();
        });

        test('getEdgeGroup returns undefined for unconfigured positions', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            expect(dv.getEdgeGroup('right')).toBeUndefined();
            expect(dv.getEdgeGroup('top')).toBeUndefined();
            expect(dv.getEdgeGroup('bottom')).toBeUndefined();
            dv.dispose();
        });

        test('getEdgeGroup returns undefined when addEdgeGroup has not been called', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            expect(dv.getEdgeGroup('left')).toBeUndefined();
            dv.dispose();
        });

        test('addEdgeGroup returns DockviewGroupPanelApi', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            const api = dv.addEdgeGroup('left', { id: 'left-group' });
            expect(api).toBeDefined();
            expect(api.location.type).toBe('edge');
            dv.dispose();
        });

        test('addEdgeGroup throws when position already registered', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            dv.addEdgeGroup('left', { id: 'left-group' });
            expect(() =>
                dv.addEdgeGroup('left', { id: 'left-group-2' })
            ).toThrow();
            dv.dispose();
        });

        test('edge group has location.type === edge with correct position', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left', 'top']);

            const leftApi = dv.getEdgeGroup('left')!;
            expect(leftApi.location.type).toBe('edge');
            expect(
                (leftApi.location as { type: 'edge'; position: string })
                    .position
            ).toBe('left');

            const topApi = dv.getEdgeGroup('top')!;
            expect(topApi.location.type).toBe('edge');
            expect(
                (topApi.location as { type: 'edge'; position: string }).position
            ).toBe('top');

            dv.dispose();
        });

        test('setEdgeGroupVisible / isEdgeGroupVisible delegates correctly for left', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            expect(dv.isEdgeGroupVisible('left')).toBe(true);
            dv.setEdgeGroupVisible('left', false);
            expect(dv.isEdgeGroupVisible('left')).toBe(false);
            dv.setEdgeGroupVisible('left', true);
            expect(dv.isEdgeGroupVisible('left')).toBe(true);
            dv.dispose();
        });

        test('setEdgeGroupVisible / isEdgeGroupVisible delegates correctly for right', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['right']);
            dv.setEdgeGroupVisible('right', false);
            expect(dv.isEdgeGroupVisible('right')).toBe(false);
            dv.dispose();
        });

        test('setEdgeGroupVisible / isEdgeGroupVisible delegates correctly for top', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['top']);
            dv.setEdgeGroupVisible('top', false);
            expect(dv.isEdgeGroupVisible('top')).toBe(false);
            dv.dispose();
        });

        test('setEdgeGroupVisible / isEdgeGroupVisible delegates correctly for bottom', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['bottom']);
            dv.setEdgeGroupVisible('bottom', false);
            expect(dv.isEdgeGroupVisible('bottom')).toBe(false);
            dv.dispose();
        });

        test('isEdgeGroupVisible returns false for unconfigured positions', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            expect(dv.isEdgeGroupVisible('right')).toBe(false);
            dv.dispose();
        });

        test('group.api.collapse() and group.api.expand() toggle collapsed state', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);

            const leftApi = dv.getEdgeGroup('left')!;
            expect(leftApi.isCollapsed()).toBe(false);

            leftApi.collapse();
            expect(leftApi.isCollapsed()).toBe(true);

            leftApi.expand();
            expect(leftApi.isCollapsed()).toBe(false);

            dv.dispose();
        });

        test('setEdgeGroupCollapsed / isEdgeGroupCollapsed work end-to-end via component', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['right']);

            const rightApi = dv.getEdgeGroup('right')!;
            expect(rightApi.isCollapsed()).toBe(false);

            rightApi.collapse();
            expect(rightApi.isCollapsed()).toBe(true);

            rightApi.expand();
            expect(rightApi.isCollapsed()).toBe(false);

            dv.dispose();
        });

        test('onDidCollapsedChange fires once per actual state change, not on redundant calls (#1241)', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['right']);
            dv.layout(1000, 800);

            const rightApi = dv.getEdgeGroup('right')!;
            const events: boolean[] = [];
            rightApi.onDidCollapsedChange((e) => events.push(e.isCollapsed));

            rightApi.collapse();
            rightApi.collapse(); // redundant
            rightApi.expand();
            rightApi.expand(); // redundant

            expect(events).toEqual([true, false]);

            dv.dispose();
        });

        test('repeated expand() does not drift the expanded size (#1241)', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                // Non-zero gap is what surfaces splitview rounding drift
                theme: { name: 'test', className: 'test', gap: 10 },
            });
            dv.addEdgeGroup('right', {
                id: 'right-group',
                initialSize: 220,
                minimumSize: 100,
            });
            dv.layout(1000, 800);
            dv.addPanel({
                id: 'right-p1',
                component: 'default',
                position: { referenceGroup: 'right-group' },
            });

            const initialSize = (
                dv as any
            )._shellManager._outerSplitview.getViewSize(
                (dv as any)._shellManager._rightIndex
            );

            const rightApi = dv.getEdgeGroup('right')!;
            for (let i = 0; i < 10; i++) {
                rightApi.expand();
            }

            const finalSize = (
                dv as any
            )._shellManager._outerSplitview.getViewSize(
                (dv as any)._shellManager._rightIndex
            );

            expect(finalSize).toBe(initialSize);

            dv.dispose();
        });

        test('edge group size constraints survive a toJSON/fromJSON round-trip on a fresh component', () => {
            const c1 = document.createElement('div');
            const dv = new DockviewComponent(c1, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dv.layout(1000, 800);
            dv.addEdgeGroup('right', {
                id: 'right-group',
                minimumSize: 150,
                maximumSize: 400,
            });

            const state = dv.toJSON();
            dv.dispose();

            // a fresh component that has not called addEdgeGroup; fromJSON must
            // auto-create the edge group with the serialized constraints
            const c2 = document.createElement('div');
            const fresh = new DockviewComponent(c2, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            fresh.layout(1000, 800);
            fresh.fromJSON(state);

            const view = (fresh as any)._shellManager._rightView;
            expect(view).toBeDefined();
            expect(view.configuredMaximumSize).toBe(400);
            expect(view.configuredMinimumSize).toBe(150);

            fresh.dispose();
        });

        test('edge group locked and hideHeader survive a toJSON/fromJSON round-trip on a fresh component', () => {
            const c1 = document.createElement('div');
            const dv = createFixedDockview(c1, ['left']);
            dv.layout(1000, 800);
            dv.addPanel({
                id: 'edge1',
                component: 'default',
                position: { referenceGroup: 'left-group' },
            });
            const edgeGroup = dv.getEdgeGroupPanel('left')!;
            edgeGroup.locked = 'no-drop-target';
            edgeGroup.header.hidden = true;

            const state = dv.toJSON();
            dv.dispose();
            expect(state.edgeGroups?.left?.group).toMatchObject({
                locked: 'no-drop-target',
                hideHeader: true,
            });

            // a fresh component that has not called addEdgeGroup; fromJSON
            // auto-creates the edge group and must apply the group flags
            const c2 = document.createElement('div');
            const fresh = createFixedDockview(c2, []);
            fresh.layout(1000, 800);
            fresh.fromJSON(state);

            const restored = fresh.getEdgeGroupPanel('left')!;
            expect(restored.locked).toBe('no-drop-target');
            expect(restored.header.hidden).toBe(true);
            expect(restored.panels.map((p) => p.id)).toEqual(['edge1']);

            fresh.dispose();
        });

        test('fromJSON applies locked and hideHeader to an edge group that already exists', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['right']);
            dv.layout(1000, 800);
            dv.addPanel({
                id: 'edge1',
                component: 'default',
                position: { referenceGroup: 'right-group' },
            });
            const edgeGroup = dv.getEdgeGroupPanel('right')!;
            edgeGroup.locked = true;
            edgeGroup.header.hidden = true;
            const state = dv.toJSON();

            // the group was created by addEdgeGroup before the load, so the
            // serialized state has to win over its current flags
            edgeGroup.locked = false;
            edgeGroup.header.hidden = false;
            dv.fromJSON(state);

            const reloaded = dv.getEdgeGroupPanel('right')!;
            expect(reloaded.locked).toBe(true);
            expect(reloaded.header.hidden).toBe(true);

            // and an unlocked, header-visible saved group resets them again
            reloaded.locked = true;
            reloaded.header.hidden = true;
            delete state.edgeGroups!.right!.group!.locked;
            delete state.edgeGroups!.right!.group!.hideHeader;
            dv.fromJSON(state);

            const reset = dv.getEdgeGroupPanel('right')!;
            expect(reset.locked).toBe(false);
            expect(reset.header.hidden).toBe(false);

            dv.dispose();
        });

        test('an expanded-but-hidden edge group serializes its cached size, not 0', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
            });
            dv.layout(1000, 800);
            dv.addEdgeGroup('right', {
                id: 'right-group',
                initialSize: 250,
                minimumSize: 100,
            });
            dv.addPanel({
                id: 'right-p1',
                component: 'default',
                position: { referenceGroup: 'right-group' },
            });
            dv.getEdgeGroup('right')!.expand();

            // hide the expanded edge group; getViewSize now reports 0
            dv.setEdgeGroupVisible('right', false);

            const json = dv.toJSON();
            expect(json.edgeGroups!.right!.visible).toBe(false);
            // the fix: serialize the cached visible size rather than 0, so
            // re-showing restores the prior width instead of snapping to min
            expect(json.edgeGroups!.right!.size).toBeGreaterThan(100);

            dv.dispose();
        });

        test('toJSON includes edgeGroups field for configured positions', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left', 'top']);
            dv.layout(1000, 800);

            const json = dv.toJSON();
            expect(json.edgeGroups).toBeDefined();
            expect(json.edgeGroups!.left).toBeDefined();
            expect(json.edgeGroups!.top).toBeDefined();
            expect(json.edgeGroups!.right).toBeUndefined();
            expect(json.edgeGroups!.bottom).toBeUndefined();
            dv.dispose();
        });

        test('toJSON edgeGroups entries have visible and size fields', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 800);

            const json = dv.toJSON();
            expect(typeof json.edgeGroups!.left!.visible).toBe('boolean');
            expect(typeof json.edgeGroups!.left!.size).toBe('number');
            dv.dispose();
        });

        test('toJSON edgeGroups includes collapsed: true after collapsing', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 800);

            dv.getEdgeGroup('left')!.collapse();
            const json = dv.toJSON();
            expect(json.edgeGroups!.left!.collapsed).toBe(true);
            dv.dispose();
        });

        test('fromJSON restores edge panel visibility state', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 800);

            dv.fromJSON({
                activeGroup: 'center-group',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: [],
                                    id: 'center-group',
                                },
                                size: 500,
                            },
                        ],
                        size: 1000,
                    },
                    height: 800,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {},
                edgeGroups: {
                    left: {
                        size: 200,
                        visible: false,
                    },
                },
            });

            expect(dv.isEdgeGroupVisible('left')).toBe(false);
            dv.dispose();
        });

        test('fromJSON restores edge panel panels via group state', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 800);

            dv.fromJSON({
                activeGroup: 'center-group',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: {
                                    views: [],
                                    id: 'center-group',
                                },
                                size: 500,
                            },
                        ],
                        size: 1000,
                    },
                    height: 800,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {
                    'edge-group-panel-1': {
                        id: 'edge-group-panel-1',
                        contentComponent: 'default',
                        title: 'Edge Panel 1',
                    },
                },
                edgeGroups: {
                    left: {
                        size: 200,
                        visible: true,
                        group: {
                            id: 'left-group',
                            views: ['edge-group-panel-1'],
                            activeView: 'edge-group-panel-1',
                        },
                    },
                },
            });

            // The fixed group should now contain the deserialized panel
            const leftGroup = dv.getEdgeGroup('left')!;
            // group is accessible; verify the panel is in the dockview panels list
            expect(
                dv.panels.find((p) => p.id === 'edge-group-panel-1')
            ).toBeDefined();
            dv.dispose();
        });

        test('shell element is always present in the DOM after construction', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            // Shell is always created even with no edge panels
            expect(c.childNodes.length).toBeGreaterThan(0);
            dv.dispose();
            expect(c.childNodes).toHaveLength(0);
        });

        test('removeEdgeGroup removes the group and disposes its panels', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left', 'right']);

            // Add a panel into the left edge group
            dv.addPanel({
                id: 'panel-1',
                component: 'default',
                title: 'Panel 1',
                position: { referenceGroup: 'left-group' },
            });
            expect(dv.panels.find((p) => p.id === 'panel-1')).toBeDefined();
            expect(dv.getEdgeGroup('left')).toBeDefined();

            const removedGroupEvents: string[] = [];
            dv.onDidRemoveGroup((g) => removedGroupEvents.push(g.id));

            dv.removeEdgeGroup('left');

            // Group is gone
            expect(dv.getEdgeGroup('left')).toBeUndefined();
            // Panel was disposed
            expect(dv.panels.find((p) => p.id === 'panel-1')).toBeUndefined();
            // onDidRemoveGroup fired
            expect(removedGroupEvents).toContain('left-group');
            // Other edge groups are unaffected
            expect(dv.getEdgeGroup('right')).toBeDefined();

            dv.dispose();
        });

        test('removeEdgeGroup throws when position has no group', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);

            expect(() => dv.removeEdgeGroup('right')).toThrow();

            dv.dispose();
        });

        describe('setSize (#1613)', () => {
            function edgeSize(
                dv: DockviewComponent,
                position: 'left' | 'right' | 'top' | 'bottom'
            ): number {
                const shell = (dv as any)._shellManager;
                if (position === 'left' || position === 'right') {
                    return shell._outerSplitview.getViewSize(
                        position === 'left'
                            ? shell._leftIndex
                            : shell._rightIndex
                    );
                }
                return shell._middleColumn.getViewSize(position);
            }

            test('setSize({ width }) resizes a left edge group', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', initialSize: 260 },
                });
                dv.layout(1200, 600);
                dv.addPanel({
                    id: 'side',
                    component: 'default',
                    position: { referenceGroup: 'left-group' },
                });

                expect(edgeSize(dv, 'left')).toBe(260);

                dv.getEdgeGroup('left')!.setSize({ width: 420 });

                expect(edgeSize(dv, 'left')).toBe(420);
                expect(dv.getEdgeGroupExpandedSize('left')).toBe(420);

                dv.dispose();
            });

            test('setSize({ height }) resizes a top edge group', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['top'], {
                    top: { id: 'top-group', initialSize: 150 },
                });
                dv.layout(1200, 600);
                dv.addPanel({
                    id: 'header',
                    component: 'default',
                    position: { referenceGroup: 'top-group' },
                });

                dv.getEdgeGroup('top')!.setSize({ height: 300 });

                expect(edgeSize(dv, 'top')).toBe(300);

                dv.dispose();
            });

            test('the cross-axis value is ignored, the primary axis wins', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', initialSize: 260 },
                });
                dv.layout(1200, 600);

                // height alone means nothing to a left edge group
                dv.getEdgeGroup('left')!.setSize({ height: 400 });
                expect(edgeSize(dv, 'left')).toBe(260);

                dv.getEdgeGroup('left')!.setSize({ width: 420, height: 600 });
                expect(edgeSize(dv, 'left')).toBe(420);

                dv.dispose();
            });

            test('initialSize is honoured for a group added before the first layout', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', initialSize: 260 },
                });

                dv.layout(1200, 600);

                expect(edgeSize(dv, 'left')).toBe(260);

                dv.dispose();
            });

            test('setConstraints on an edge group does not resize it', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', initialSize: 260 },
                });
                dv.layout(1200, 600);

                // constraints travel on the same signal as a size request
                dv.getEdgeGroup('left')!.setConstraints({ minimumWidth: 100 });

                expect(edgeSize(dv, 'left')).toBe(260);

                dv.dispose();
            });

            test('setSize on a collapsed edge group applies when it expands', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', initialSize: 260 },
                });
                dv.layout(1200, 600);
                dv.addPanel({
                    id: 'side',
                    component: 'default',
                    position: { referenceGroup: 'left-group' },
                });

                const api = dv.getEdgeGroup('left')!;
                api.collapse();
                const collapsedSize = edgeSize(dv, 'left');

                api.setSize({ width: 420 });
                expect(edgeSize(dv, 'left')).toBe(collapsedSize);

                api.expand();
                expect(edgeSize(dv, 'left')).toBe(420);

                dv.dispose();
            });

            test('a panel api setSize resizes the edge group hosting it', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', initialSize: 260 },
                });
                dv.layout(1200, 600);
                const panel = dv.addPanel({
                    id: 'side',
                    component: 'default',
                    position: { referenceGroup: 'left-group' },
                });

                panel.api.setSize({ width: 420 });

                expect(edgeSize(dv, 'left')).toBe(420);

                dv.dispose();
            });

            test('setSize no longer reaches the shell once the edge group is removed', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left', 'right'], {
                    left: { id: 'left-group', initialSize: 260 },
                    right: { id: 'right-group', initialSize: 260 },
                });
                dv.layout(1200, 600);

                const api = dv.getEdgeGroup('left')!;
                dv.removeEdgeGroup('left');

                const rightSize = edgeSize(dv, 'right');
                expect(() => api.setSize({ width: 420 })).not.toThrow();
                expect(edgeSize(dv, 'right')).toBe(rightSize);

                dv.dispose();
            });
        });

        test('addEdgeGroup can re-add a position after removeEdgeGroup', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);

            dv.removeEdgeGroup('left');
            expect(dv.getEdgeGroup('left')).toBeUndefined();

            const api = dv.addEdgeGroup('left', { id: 'left-group-new' });
            expect(api).toBeDefined();
            expect(dv.getEdgeGroup('left')).toBeDefined();

            dv.dispose();
        });

        test('panel content is rendered after moving from grid group to edge group', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 1000);

            dv.addPanel({
                id: 'explorer',
                component: 'default',
                title: 'Explorer',
                position: { referenceGroup: 'left-group' },
            });

            const panel1 = dv.addPanel({
                id: 'panel1',
                component: 'default',
                title: 'Panel 1',
            });

            const contentEl = panel1.view.content.element;
            expect(contentEl.parentElement).toBeTruthy();

            const edgeGroup = dv.groups.find(
                (g) => g.api.location.type === 'edge'
            )!;

            panel1.api.moveTo({ group: edgeGroup });

            expect(panel1.group).toBe(edgeGroup);
            expect(panel1.group.api.location.type).toBe('edge');
            expect(contentEl.parentElement).toBeTruthy();
            expect(edgeGroup.activePanel?.id).toBe('panel1');

            dv.dispose();
        });

        test('panel content is rendered with always renderer after moving to edge group', () => {
            const c = document.createElement('div');
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
                defaultRenderer: 'always',
            });
            dv.addEdgeGroup('left', { id: 'left-group', initialSize: 200 });
            dv.layout(1000, 1000);

            dv.addPanel({
                id: 'explorer',
                component: 'default',
                title: 'Explorer',
                position: { referenceGroup: 'left-group' },
            });

            const panel1 = dv.addPanel({
                id: 'panel1',
                component: 'default',
                title: 'Panel 1',
            });

            expect(panel1.api.renderer).toBe('always');

            const contentEl = panel1.view.content.element;
            expect(contentEl.parentElement).toBeTruthy();

            const edgeGroup = dv.groups.find(
                (g) => g.api.location.type === 'edge'
            )!;

            panel1.api.moveTo({ group: edgeGroup });

            expect(panel1.group).toBe(edgeGroup);
            expect(contentEl.parentElement).toBeTruthy();
            expect(edgeGroup.activePanel?.id).toBe('panel1');

            // The overlay render container should be anchored to the shell
            // element (not the gridview) so edge group panels are not clipped
            const shellEl = (dv as any)._shellManager.element;
            expect(dv.overlayRenderContainer.element).toBe(shellEl);

            dv.dispose();
        });

        test('panel content is rendered after moving to empty collapsed edge group', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['right'], {
                right: {
                    id: 'right-group',
                    collapsed: true,
                    initialSize: 200,
                },
            });
            dv.layout(1000, 1000);

            const panel1 = dv.addPanel({
                id: 'panel1',
                component: 'default',
                title: 'Panel 1',
            });

            const contentEl = panel1.view.content.element;
            const edgeGroup = dv.groups.find(
                (g) => g.api.location.type === 'edge'
            )!;

            panel1.api.moveTo({ group: edgeGroup });

            expect(panel1.group).toBe(edgeGroup);
            expect(contentEl.parentElement).toBeTruthy();

            edgeGroup.api.expand();
            expect(contentEl.parentElement).toBeTruthy();
            expect(edgeGroup.activePanel?.id).toBe('panel1');

            dv.dispose();
        });

        test('edge group cannot be floated via addFloatingGroup', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);

            const edgeGroupApi = dv.getEdgeGroup('left')!;
            const edgeGroup = dv.groups.find((g) => g.id === 'left-group')!;

            expect(edgeGroupApi.location.type).toBe('edge');

            // attempt to float the edge group; should be a no-op
            dv.addFloatingGroup(edgeGroup);

            // group should still be an edge group, not floating
            expect(edgeGroupApi.location.type).toBe('edge');
            expect(dv.groups.length).toBeGreaterThanOrEqual(1);

            dv.dispose();
        });

        test('edge group cannot be popped out via addPopoutGroup', async () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);

            const edgeGroupApi = dv.getEdgeGroup('left')!;
            const edgeGroup = dv.groups.find((g) => g.id === 'left-group')!;

            expect(edgeGroupApi.location.type).toBe('edge');

            // attempt to popout the edge group; should return false
            const result = await dv.addPopoutGroup(edgeGroup);

            expect(result).toBe(false);
            expect(edgeGroupApi.location.type).toBe('edge');

            dv.dispose();
        });

        test('moveGroup from edge to grid leaves edge group empty and collapsed (#1235)', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['left']);
            dv.layout(1000, 800);

            const edgeGroup = dv.groups.find(
                (g) => g.api.location.type === 'edge'
            )!;

            const target = dv.addPanel({ id: 'center', component: 'default' });
            const edgeP1 = dv.addPanel({
                id: 'edge-p1',
                component: 'default',
                position: { referenceGroup: edgeGroup.id },
            });
            dv.addPanel({
                id: 'edge-p2',
                component: 'default',
                position: { referenceGroup: edgeGroup.id },
            });
            edgeP1.api.setActive();

            expect(edgeGroup.panels).toHaveLength(2);
            expect(edgeGroup.activePanel?.id).toBe('edge-p1');

            dv.moveGroup({
                from: { group: edgeGroup },
                to: { group: target.api.group, position: 'right' },
            });

            // Edge group still exists at its position, now empty
            expect(dv.getEdgeGroup('left')).toBeDefined();
            expect(edgeGroup.api.location.type).toBe('edge');
            expect(edgeGroup.panels).toHaveLength(0);
            // ...and auto-collapsed via the addEdgeGroup listener
            expect((dv as any)._shellManager.isEdgeGroupCollapsed('left')).toBe(
                true
            );

            // Panels moved into a new grid group at the target
            const movedPanel = dv.getGroupPanel('edge-p1')!;
            expect(movedPanel.group.api.location.type).toBe('grid');
            expect(movedPanel.group).not.toBe(edgeGroup);
            expect(movedPanel.group.panels.map((p) => p.id).sort()).toEqual([
                'edge-p1',
                'edge-p2',
            ]);

            // The originally-active panel remains active in the new group
            expect(movedPanel.group.activePanel?.id).toBe(edgeP1.id);

            dv.dispose();
        });

        test('moveGroup from edge to grid does not destroy the edge group', () => {
            const c = document.createElement('div');
            const dv = createFixedDockview(c, ['right']);
            dv.layout(1000, 800);

            const edgeGroup = dv.groups.find(
                (g) => g.api.location.type === 'edge'
            )!;

            const target = dv.addPanel({ id: 'center', component: 'default' });
            dv.addPanel({
                id: 'edge-p1',
                component: 'default',
                position: { referenceGroup: edgeGroup.id },
            });

            const removed: string[] = [];
            dv.onDidRemoveGroup((g) => removed.push(g.id));

            dv.moveGroup({
                from: { group: edgeGroup },
                to: { group: target.api.group, position: 'left' },
            });

            // The edge group must not be removed
            expect(removed).not.toContain(edgeGroup.id);
            expect(dv.getEdgeGroup('right')).toBeDefined();
            expect(dv.groups).toContain(edgeGroup);

            dv.dispose();
        });

        test('fromJSON auto-creates edge groups from serialized state', () => {
            const c = document.createElement('div');
            // No addEdgeGroup called before fromJSON
            const dv = new DockviewComponent(c, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            dv.layout(1000, 800);

            dv.fromJSON({
                activeGroup: 'center-group',
                grid: {
                    root: {
                        type: 'branch',
                        data: [
                            {
                                type: 'leaf',
                                data: { views: [], id: 'center-group' },
                                size: 500,
                            },
                        ],
                        size: 1000,
                    },
                    height: 800,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {},
                edgeGroups: {
                    left: { size: 220, visible: true },
                },
            });

            expect(dv.getEdgeGroup('left')).toBeDefined();
            dv.dispose();
        });

        describe('per-group auto-hide (Feature A)', () => {
            test('isEdgeGroupAutoHide resolves the global option by default', () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                    autoHideEdgeGroups: true,
                });
                const group = dv.addEdgeGroup('left', { id: 'left-group' });
                const panel = dv.getEdgeGroupPanel('left')!;
                expect(dv.isEdgeGroupAutoHide(panel)).toBe(true);
                void group;
                dv.dispose();
            });

            test('per-group autoHide flag overrides the global option', () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                    autoHideEdgeGroups: false,
                });
                dv.addEdgeGroup('left', { id: 'left-group', autoHide: true });
                dv.addEdgeGroup('right', { id: 'right-group' });

                const left = dv.getEdgeGroupPanel('left')!;
                const right = dv.getEdgeGroupPanel('right')!;
                // static + auto-hiding co-exist in one layout
                expect(dv.isEdgeGroupAutoHide(left)).toBe(true);
                expect(dv.isEdgeGroupAutoHide(right)).toBe(false);
                dv.dispose();
            });

            test('setEdgeGroupAutoHide fires onDidEdgeGroupAutoHideChange', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left']);
                const panel = dv.getEdgeGroupPanel('left')!;

                const fired: string[] = [];
                dv.onDidEdgeGroupAutoHideChange((g) => fired.push(g.id));

                panel.api.setAutoHide(true);
                expect(dv.isEdgeGroupAutoHide(panel)).toBe(true);
                expect(fired).toEqual(['left-group']);

                panel.api.setAutoHide(undefined); // clear → inherit global (off)
                expect(dv.isEdgeGroupAutoHide(panel)).toBe(false);
                dv.dispose();
            });
        });

        describe('drag-revealed zero-footprint edges (Feature B)', () => {
            function flush(): Promise<void> {
                return new Promise((r) => setTimeout(r));
            }

            test('revealEdgeGroupWithData creates an auto-reveal edge and moves the panel in', () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                });
                dv.layout(1000, 1000);

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                const fromGroupId = panel.group.id;

                expect(dv.getEdgeGroup('left')).toBeUndefined();
                dv.revealEdgeGroupWithData('left', {
                    groupId: fromGroupId,
                    panelId: 'p1',
                });

                const edge = dv.getEdgeGroup('left');
                expect(edge).toBeDefined();
                expect(edge!.location.type).toBe('edge');
                // a newly revealed edge group is created collapsed (the drop
                // adds a tab to its strip rather than popping it open)
                expect(edge!.isCollapsed()).toBe(true);
                const edgePanel = dv.getEdgeGroupPanel('left')!;
                expect(edgePanel.panels.map((p) => p.id)).toContain('p1');
                dv.dispose();
            });

            test('an emptied auto-reveal edge tears down to zero footprint', async () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                });
                dv.layout(1000, 1000);

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                dv.revealEdgeGroupWithData('left', {
                    groupId: panel.group.id,
                    panelId: 'p1',
                });
                expect(dv.getEdgeGroup('left')).toBeDefined();

                // close the only panel → deferred teardown
                dv.getEdgeGroupPanel('left')!.panels[0].api.close();
                await flush();

                expect(dv.getEdgeGroup('left')).toBeUndefined();
                dv.dispose();
            });

            test('an emptied static edge collapses to a strip (not torn down)', async () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left']);
                dv.layout(1000, 1000);

                dv.addPanel({
                    id: 'p1',
                    component: 'default',
                    position: { referenceGroup: 'left-group' },
                });
                dv.getEdgeGroupPanel('left')!.panels[0].api.close();
                await flush();

                const edge = dv.getEdgeGroup('left');
                expect(edge).toBeDefined();
                expect(edge!.isCollapsed()).toBe(true);
                dv.dispose();
            });

            test('revealing into an existing edge fills it without changing its toggled state', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group', collapsed: true },
                });
                dv.layout(1000, 1000);

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                dv.revealEdgeGroupWithData('left', {
                    groupId: panel.group.id,
                    panelId: 'p1',
                });

                const edge = dv.getEdgeGroup('left')!;
                // collapsed state is left as-is (still collapsed), the panel is
                // just added to the strip's tabs
                expect(edge.isCollapsed()).toBe(true);
                expect(
                    dv.getEdgeGroupPanel('left')!.panels.map((p) => p.id)
                ).toContain('p1');
                dv.dispose();
            });

            test('revealing into an expanded edge leaves it expanded', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group' },
                });
                dv.layout(1000, 1000);
                // seed a panel so the edge is non-empty and expanded
                dv.addPanel({
                    id: 'seed',
                    component: 'default',
                    position: { referenceGroup: 'left-group' },
                });
                expect(dv.getEdgeGroup('left')!.isCollapsed()).toBe(false);

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                dv.revealEdgeGroupWithData('left', {
                    groupId: panel.group.id,
                    panelId: 'p1',
                });

                const edge = dv.getEdgeGroup('left')!;
                expect(edge.isCollapsed()).toBe(false);
                expect(
                    dv.getEdgeGroupPanel('left')!.panels.map((p) => p.id)
                ).toContain('p1');
                dv.dispose();
            });

            test('toJSON records the autoReveal/autoHide flags and they round-trip', async () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                });
                dv.layout(1000, 1000);

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                dv.revealEdgeGroupWithData(
                    'left',
                    { groupId: panel.group.id, panelId: 'p1' },
                    { autoHide: true }
                );

                const json = dv.toJSON();
                expect(json.edgeGroups?.left?.autoReveal).toBe(true);
                expect(json.edgeGroups?.left?.autoHide).toBe(true);

                // Round-trip into a fresh component; the restored edge must
                // still tear down (autoReveal) when emptied.
                const c2 = document.createElement('div');
                const dv2 = new DockviewComponent(c2, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                });
                dv2.layout(1000, 1000);
                dv2.fromJSON(json);

                const restored = dv2.getEdgeGroupPanel('left')!;
                expect(dv2.isEdgeGroupAutoHide(restored)).toBe(true);
                restored.panels[0].api.close();
                await flush();
                expect(dv2.getEdgeGroup('left')).toBeUndefined();

                dv.dispose();
                dv2.dispose();
            });

            test('revealing into an existing static edge leaves its auto-hide state untouched', () => {
                const c = document.createElement('div');
                const dv = createFixedDockview(c, ['left'], {
                    left: { id: 'left-group' },
                });
                dv.layout(1000, 1000);
                dv.addPanel({
                    id: 'seed',
                    component: 'default',
                    position: { referenceGroup: 'left-group' },
                });

                const fired: string[] = [];
                dv.onDidEdgeGroupAutoHideChange((g) => fired.push(g.id));

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                dv.revealEdgeGroupWithData(
                    'left',
                    { groupId: panel.group.id, panelId: 'p1' },
                    { autoHide: true }
                );

                // The reuse path adds the panel but must NOT change the existing
                // group's auto-hide: a drag-reveal (which always passes
                // autoHide:true) can't be allowed to silently convert a static
                // edge group into an auto-hiding one. Programmatic callers use
                // `getEdgeGroup(position).setAutoHide(...)` for that. So no
                // change event fires and the group stays static.
                expect(
                    dv.getEdgeGroupPanel('left')!.panels.map((p) => p.id)
                ).toContain('p1');
                expect(fired).toEqual([]);
                expect(
                    dv.isEdgeGroupAutoHide(dv.getEdgeGroupPanel('left')!)
                ).toBe(false);
                dv.dispose();
            });

            test('an emptied auto-reveal edge is not serialized before its teardown microtask', () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                });
                dv.layout(1000, 1000);

                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                dv.revealEdgeGroupWithData('left', {
                    groupId: panel.group.id,
                    panelId: 'p1',
                });
                // empty it, then serialize synchronously (before the deferred
                // teardown runs). The transient empty auto-reveal edge must not
                // be persisted, or it would restore as an edge that never tears
                // itself down.
                dv.getEdgeGroupPanel('left')!.panels[0].api.close();
                const json = dv.toJSON();
                expect(json.edgeGroups?.left).toBeUndefined();
                dv.dispose();
            });

            test('revealEdgeGroupWithData is a no-op without the EdgeGroup module', () => {
                const c = document.createElement('div');
                const dv = new DockviewComponent(c, {
                    createComponent(options) {
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    },
                    // internal seam: register a subset (see moduleRemovability.spec)
                    modules: AllModules.filter((m) => m !== EdgeGroupModule),
                } as never);
                dv.layout(1000, 1000);
                const panel = dv.addPanel({ id: 'p1', component: 'default' });
                expect(() =>
                    dv.revealEdgeGroupWithData('left', {
                        groupId: panel.group.id,
                        panelId: 'p1',
                    })
                ).not.toThrow();
                expect(dv.getEdgeGroup('left')).toBeUndefined();
                dv.dispose();
            });
        });
    });

    test('regression: HeaderActions renderer disposed when group removed during a move (movingLock leak)', () => {
        // After the module extraction, HeaderActionsModule cleans up
        // per-group renderer state via host.onDidRemoveGroup. But that
        // event is gated by `!this._moving` in DockviewComponent, so a
        // group emptied inside movingLock (e.g. moveGroupOrPanel emptying
        // a source group via removePanel(removeEmptyGroup:true)) never
        // fires onDidRemoveGroup, and the user-supplied IHeaderActionsRenderer
        // instances leak. Master held the disposables directly in the
        // group model's addDisposables() chain, which fired regardless.
        type Key = string;
        const disposed: Key[] = [];

        const factory =
            (slot: 'left' | 'right' | 'prefix') =>
            (group: DockviewGroupPanel): IHeaderActionsRenderer => {
                const key: Key = `${group.id}:${slot}`;
                return {
                    element: document.createElement('div'),
                    init() {},
                    dispose() {
                        disposed.push(key);
                    },
                };
            };

        const container = document.createElement('div');
        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
            createLeftHeaderActionComponent: factory('left'),
            createRightHeaderActionComponent: factory('right'),
            createPrefixHeaderActionComponent: factory('prefix'),
        });

        dockview.layout(1000, 500);

        const panel1 = dockview.addPanel({
            id: 'panel1',
            component: 'default',
        });
        const panel2 = dockview.addPanel({
            id: 'panel2',
            component: 'default',
            position: { referencePanel: 'panel1', direction: 'right' },
        });

        const group1Id = panel1.api.group.id;

        // Move panel1 into panel2's group; group1 becomes empty and is
        // removed via removePanel(removeEmptyGroup:true) inside movingLock.
        dockview.moveGroupOrPanel({
            from: { groupId: group1Id, panelId: 'panel1' },
            to: { group: panel2.api.group, position: 'center' },
        });

        // The 3 renderers attached to the removed group1 should have been
        // disposed. They are not, because HeaderActionsModule's cleanup
        // never fired.
        expect(disposed).toEqual(
            expect.arrayContaining([
                `${group1Id}:left`,
                `${group1Id}:right`,
                `${group1Id}:prefix`,
            ])
        );
    });

    test('issue #914: api.setTitle reflected by createTabRenderer output', () => {
        // Regression test for #914: the header overflow dropdown lazily
        // builds a fresh tab renderer via panel.view.createTabRenderer(...)
        // each time it opens. Prior to the fix that renderer was initialised
        // with a snapshot of the panel's init params, so a title updated via
        // api.setTitle (which only updated DockviewPanel._title and fired
        // onDidTitleChange) was not reflected in the dropdown entry.
        const panel = dockview.addPanel({
            id: 'panel_1',
            component: 'default',
            title: 'original',
        });

        panel.api.setTitle('renamed');

        const overflowTab = panel.view.createTabRenderer('headerOverflow');

        // DefaultTab renders the title into a child div with textContent.
        expect(overflowTab.element.textContent).toContain('renamed');
        expect(overflowTab.element.textContent).not.toContain('original');
    });
});

describe('group header direction change signal (DV-14 unblocker)', () => {
    function createDockview(): DockviewComponent {
        const dv = new DockviewComponent(document.createElement('div'), {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error('unsupported');
                }
            },
        });
        dv.layout(1000, 1000);
        dv.addPanel({ id: 'panel1', component: 'default' });
        return dv;
    }

    test('fires on a horizontal→vertical flip (top→left)', () => {
        const dv = createDockview();
        const events: unknown[] = [];
        dv.groups[0].api.onDidHeaderDirectionChange((e) => events.push(e));

        dv.groups[0].api.setHeaderPosition('left');

        expect(events).toEqual([{ direction: 'vertical', position: 'left' }]);

        dv.dispose();
    });

    test('fires on a vertical→horizontal flip (left→top)', () => {
        const dv = createDockview();
        dv.groups[0].api.setHeaderPosition('left');

        const events: unknown[] = [];
        dv.groups[0].api.onDidHeaderDirectionChange((e) => events.push(e));

        dv.groups[0].api.setHeaderPosition('top');

        expect(events).toEqual([{ direction: 'horizontal', position: 'top' }]);

        dv.dispose();
    });

    test('does not fire on a same-axis move (top→bottom)', () => {
        const dv = createDockview();
        const events: unknown[] = [];
        dv.groups[0].api.onDidHeaderDirectionChange((e) => events.push(e));

        dv.groups[0].api.setHeaderPosition('bottom');

        expect(events).toEqual([]);

        dv.dispose();
    });

    test('does not fire on a same-axis vertical move (left→right)', () => {
        const dv = createDockview();
        dv.groups[0].api.setHeaderPosition('left');

        const events: unknown[] = [];
        dv.groups[0].api.onDidHeaderDirectionChange((e) => events.push(e));

        dv.groups[0].api.setHeaderPosition('right');

        expect(events).toEqual([]);

        dv.dispose();
    });

    test('does not fire on a redundant set (left→left)', () => {
        const dv = createDockview();
        dv.groups[0].api.setHeaderPosition('left');

        const events: unknown[] = [];
        dv.groups[0].api.onDidHeaderDirectionChange((e) => events.push(e));

        dv.groups[0].api.setHeaderPosition('left');

        expect(events).toEqual([]);

        dv.dispose();
    });

    test('fires once per flip across a top→left→top cycle', () => {
        const dv = createDockview();
        const events: unknown[] = [];
        dv.groups[0].api.onDidHeaderDirectionChange((e) => events.push(e));

        dv.groups[0].api.setHeaderPosition('left'); // horizontal→vertical
        dv.groups[0].api.setHeaderPosition('right'); // vertical→vertical (no fire)
        dv.groups[0].api.setHeaderPosition('top'); // vertical→horizontal

        expect(events).toEqual([
            { direction: 'vertical', position: 'left' },
            { direction: 'horizontal', position: 'top' },
        ]);

        dv.dispose();
    });

    test('fromJSON with malformed input does not destroy the existing layout', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });

        expect(dockview.panels).toHaveLength(2);

        // an object with no `grid` is malformed; fromJSON must reject it
        // *before* clearing the live layout
        expect(() => dockview.fromJSON({} as any)).toThrow();

        // the pre-existing layout must survive the failed load
        expect(dockview.panels).toHaveLength(2);
        expect(dockview.getGroupPanel('panel1')).toBeTruthy();
        expect(dockview.getGroupPanel('panel2')).toBeTruthy();

        dockview.dispose();
    });

    test('fromJSON degrades gracefully when a group references a missing panel id', () => {
        const container = document.createElement('div');

        const dockview = new DockviewComponent(container, {
            createComponent(options) {
                switch (options.name) {
                    case 'default':
                        return new PanelContentPartTest(
                            options.id,
                            options.name
                        );
                    default:
                        throw new Error(`unsupported`);
                }
            },
        });

        dockview.layout(1000, 1000);

        dockview.addPanel({ id: 'panel1', component: 'default' });
        dockview.addPanel({ id: 'panel2', component: 'default' });

        const serialized = dockview.toJSON();

        // corrupt the state: the group still references 'panel2' in its views
        // but its panel state is absent from the panels map
        delete (serialized.panels as any)['panel2'];

        // must not throw on the missing panel; the valid panel still loads
        expect(() => dockview.fromJSON(serialized)).not.toThrow();

        expect(dockview.getGroupPanel('panel1')).toBeTruthy();
        expect(dockview.getGroupPanel('panel2')).toBeFalsy();

        dockview.dispose();
    });

    describe('floating group drop overlays', () => {
        function createComponent(
            mounting: 'relative' | 'absolute'
        ): DockviewComponent {
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                theme: {
                    name: 'test',
                    className: 'test',
                    dndOverlayMounting: mounting,
                },
            });
            dockview.layout(1000, 1000);
            return dockview;
        }

        test('relative mounting: a floating group anchors its drop overlay at the shell level', () => {
            const dockview = createComponent('relative');

            // The root container is disabled by 'relative' mounting so grid
            // groups render their drop overlays in-place.
            expect(dockview.rootDropTargetContainer.disabled).toBe(true);

            dockview.addPanel({ id: 'panel1', component: 'default' });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.addFloatingGroup(panel2);

            const floatingGroup = panel2.group;
            expect(floatingGroup.model.location.type).toBe('floating');

            // A floating group must NOT fall back to an in-place overlay: its
            // container is the always-enabled, shell-level floating container so
            // the overlay renders above the floating panel's render overlay.
            expect(floatingGroup.model.dropTargetContainer).toBe(
                dockview.floatingDropTargetContainer
            );
            expect(dockview.floatingDropTargetContainer.disabled).toBe(false);
            expect(
                floatingGroup.model.dropTargetContainer?.model
            ).toBeDefined();

            dockview.dispose();
        });

        test('grid groups still use the (disabled) root container under relative mounting', () => {
            const dockview = createComponent('relative');

            const panel1 = dockview.addPanel({
                id: 'panel1',
                component: 'default',
            });

            expect(panel1.group.model.location.type).toBe('grid');
            expect(panel1.group.model.dropTargetContainer).toBe(
                dockview.rootDropTargetContainer
            );
            // disabled -> the group renders an in-place ('relative') overlay
            expect(
                panel1.group.model.dropTargetContainer?.model
            ).toBeUndefined();

            dockview.dispose();
        });

        test('absolute mounting: a floating group shares the (enabled) root container', () => {
            const dockview = createComponent('absolute');

            // Absolute mounting keeps the root container enabled, so grid and
            // floating groups share it and the anchored overlay can slide
            // between them without a stale copy being left behind.
            expect(dockview.rootDropTargetContainer.disabled).toBe(false);

            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.addFloatingGroup(panel2);

            expect(panel2.group.model.location.type).toBe('floating');
            expect(panel2.group.model.dropTargetContainer).toBe(
                dockview.rootDropTargetContainer
            );
            expect(panel2.group.model.dropTargetContainer?.model).toBeDefined();

            dockview.dispose();
        });

        test('relative mounting: a group split into a floating window (non-anchor member) also uses the floating container', () => {
            const dockview = createComponent('relative');

            dockview.addPanel({ id: 'panel1', component: 'default' });
            dockview.addPanel({ id: 'panel2', component: 'default' });
            const panel3 = dockview.addPanel({
                id: 'panel3',
                component: 'default',
            });

            dockview.addFloatingGroup(panel3);
            const anchorGroup = panel3.group;

            // Split panel1 into the left of the floating group -> creates a new,
            // non-anchor member group inside the floating window.
            dockview.moveGroupOrPanel({
                from: { groupId: panel1Group(dockview).id, panelId: 'panel1' },
                to: { group: anchorGroup, position: 'left' },
            });

            const memberGroup = dockview.getGroupPanel('panel1')!.group;
            expect(memberGroup).not.toBe(anchorGroup);
            expect(memberGroup.model.location.type).toBe('floating');
            // The non-anchor member must route through the same always-enabled
            // floating container so its drop overlay is visible.
            expect(memberGroup.model.dropTargetContainer).toBe(
                dockview.floatingDropTargetContainer
            );
            expect(memberGroup.model.dropTargetContainer?.model).toBeDefined();

            dockview.dispose();
        });

        test('relative mounting: a floating group moved back to the grid reverts to the (disabled) root container', () => {
            const dockview = createComponent('relative');

            dockview.addPanel({ id: 'panel1', component: 'default' });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.addFloatingGroup(panel2);
            expect(panel2.group.model.dropTargetContainer).toBe(
                dockview.floatingDropTargetContainer
            );

            // Dock the floating group back into the main grid.
            dockview.moveGroupOrPanel({
                from: { groupId: panel2.group.id, panelId: 'panel2' },
                to: {
                    group: dockview.getGroupPanel('panel1')!.group,
                    position: 'right',
                },
            });

            const group = dockview.getGroupPanel('panel2')!.group;
            expect(group.model.location.type).toBe('grid');
            // Back in the grid it must use the root container again (in-place
            // under relative mounting).
            expect(group.model.dropTargetContainer).toBe(
                dockview.rootDropTargetContainer
            );
            expect(group.model.dropTargetContainer?.model).toBeUndefined();

            dockview.dispose();
        });

        test('the floating container stays enabled across runtime mounting-mode changes', () => {
            const dockview = createComponent('relative');

            expect(dockview.floatingDropTargetContainer.disabled).toBe(false);

            dockview.updateOptions({
                theme: {
                    name: 'test',
                    className: 'test',
                    dndOverlayMounting: 'absolute',
                },
            });
            expect(dockview.floatingDropTargetContainer.disabled).toBe(false);
            expect(dockview.rootDropTargetContainer.disabled).toBe(false);

            dockview.updateOptions({
                theme: {
                    name: 'test',
                    className: 'test',
                    dndOverlayMounting: 'relative',
                },
            });
            expect(dockview.floatingDropTargetContainer.disabled).toBe(false);
            expect(dockview.rootDropTargetContainer.disabled).toBe(true);

            dockview.dispose();
        });

        function panel1Group(dockview: DockviewComponent) {
            return dockview.getGroupPanel('panel1')!.group;
        }
    });

    describe('floating group always-renderer overlay z-index', () => {
        function createComponent(): DockviewComponent {
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    switch (options.name) {
                        case 'default':
                            return new PanelContentPartTest(
                                options.id,
                                options.name
                            );
                        default:
                            throw new Error(`unsupported`);
                    }
                },
                defaultRenderer: 'always',
            });
            dockview.layout(1000, 1000);
            return dockview;
        }

        function overlayZIndexFor(
            dockview: DockviewComponent,
            panelId: string
        ): string | undefined {
            const content =
                dockview.overlayRenderContainer.element.querySelector(
                    `.testpanel-${panelId}`
                );
            return (content?.parentElement as HTMLElement | undefined)?.style
                .zIndex;
        }

        test('getFloatingWindowForGroup resolves a non-anchor member of a floating window', () => {
            const dockview = createComponent();

            dockview.addPanel({ id: 'panel1', component: 'default' });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.addFloatingGroup(panel2);
            const anchorGroup = panel2.group;

            dockview.moveGroupOrPanel({
                from: {
                    groupId: dockview.getGroupPanel('panel1')!.group.id,
                    panelId: 'panel1',
                },
                to: { group: anchorGroup, position: 'left' },
            });

            const memberGroup = dockview.getGroupPanel('panel1')!.group;
            expect(memberGroup).not.toBe(anchorGroup);

            // Anchor identity lookup would miss the member; membership lookup
            // must find the same floating window for both.
            const anchorWindow =
                dockview.getFloatingWindowForGroup(anchorGroup);
            const memberWindow =
                dockview.getFloatingWindowForGroup(memberGroup);
            expect(anchorWindow).toBeDefined();
            expect(memberWindow).toBe(anchorWindow);

            dockview.dispose();
        });

        test("a panel split into a floating group has its 'always' overlay lifted above the window (not left behind it)", async () => {
            const dockview = createComponent();

            dockview.addPanel({ id: 'panel1', component: 'default' });
            const panel2 = dockview.addPanel({
                id: 'panel2',
                component: 'default',
            });

            dockview.addFloatingGroup(panel2);

            await exhaustMicrotaskQueue();
            await exhaustAnimationFrame();

            dockview.moveGroupOrPanel({
                from: {
                    groupId: dockview.getGroupPanel('panel1')!.group.id,
                    panelId: 'panel1',
                },
                to: { group: panel2.group, position: 'left' },
            });

            await exhaustMicrotaskQueue();
            await exhaustAnimationFrame();
            await exhaustMicrotaskQueue();

            const memberZ = overlayZIndexFor(dockview, 'panel1');
            const anchorZ = overlayZIndexFor(dockview, 'panel2');

            // The lifted overlay z-index is `--dv-overlay-z-index + level*2+1`,
            // which paints above the floating window (`+ level*2`). Before the
            // fix the member overlay had no inline z-index and fell back to the
            // CSS `dv-render-overlay-float` value (one *below* the window), so
            // its content rendered behind the window.
            expect(memberZ).toMatch(/--dv-overlay-z-index/);
            expect(memberZ).toEqual(anchorZ);

            dockview.dispose();
        });
    });

    describe('stale drop overlay cleanup on dragend', () => {
        function createComponent(
            mounting: 'relative' | 'absolute'
        ): DockviewComponent {
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
                theme: {
                    name: 'test',
                    className: 'test',
                    dndOverlayMounting: mounting,
                },
            });
            dockview.layout(1000, 1000);
            return dockview;
        }

        // Simulate an anchored overlay left behind in a container (as an HTML5
        // drag would after showing a drop target), then assert `dragend` clears
        // it. HTML5 `dragend` fires only on the drag source, and each drop
        // target clears only its own container, so an overlay shown in a
        // different container than the source's would otherwise linger.
        test('a dragend clears a lingering overlay in the floating container (relative mounting)', () => {
            const dockview = createComponent('relative');
            const shell = (dockview as any)._shellManager
                .element as HTMLElement;

            // Materialize an overlay in the floating container.
            dockview.floatingDropTargetContainer.model!.getElements();
            expect(dockview.floatingDropTargetContainer.model!.exists()).toBe(
                true
            );

            fireEvent.dragEnd(shell);

            expect(dockview.floatingDropTargetContainer.model!.exists()).toBe(
                false
            );

            dockview.dispose();
        });

        test('a dragend clears a lingering overlay in the root container (absolute mounting)', () => {
            const dockview = createComponent('absolute');
            const shell = (dockview as any)._shellManager
                .element as HTMLElement;

            dockview.rootDropTargetContainer.model!.getElements();
            expect(dockview.rootDropTargetContainer.model!.exists()).toBe(true);

            fireEvent.dragEnd(shell);

            expect(dockview.rootDropTargetContainer.model!.exists()).toBe(
                false
            );

            dockview.dispose();
        });

        test('a dragend clears both shell containers at once', () => {
            const dockview = createComponent('absolute');
            const shell = (dockview as any)._shellManager
                .element as HTMLElement;

            dockview.rootDropTargetContainer.model!.getElements();
            dockview.floatingDropTargetContainer.model!.getElements();
            expect(dockview.rootDropTargetContainer.model!.exists()).toBe(true);
            expect(dockview.floatingDropTargetContainer.model!.exists()).toBe(
                true
            );

            fireEvent.dragEnd(shell);

            expect(dockview.rootDropTargetContainer.model!.exists()).toBe(
                false
            );
            expect(dockview.floatingDropTargetContainer.model!.exists()).toBe(
                false
            );

            dockview.dispose();
        });
    });
});

describe('popout styles from a shadow-root mount', () => {
    test('copies the stylesheets of the shadow root dockview is mounted in', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const shadowRoot = host.attachShadow({ mode: 'open' });
        const container = document.createElement('div');
        shadowRoot.appendChild(container);
        // styles are copied from their elements
        const shadowStyle = document.createElement('style');
        shadowStyle.textContent = '.from-shadow { color: red; }';
        shadowRoot.appendChild(shadowStyle);

        const popoutDocument =
            document.implementation.createHTMLDocument('popout');
        const mockWindow = setupMockWindow();
        Object.defineProperty(mockWindow, 'document', {
            value: popoutDocument,
        });
        const originalOpen = window.open;
        window.open = () => mockWindow;

        try {
            const dockview = new DockviewComponent(container, {
                createComponent(options) {
                    return new PanelContentPartTest(options.id, options.name);
                },
            });
            dockview.layout(1000, 500);
            const panel = dockview.addPanel({
                id: 'panel_1',
                component: 'default',
            });

            expect(await dockview.addPopoutGroup(panel.api.group)).toBeTruthy();

            const texts = Array.from(
                popoutDocument.head.querySelectorAll('style')
            ).map((style) => style.textContent);
            // jsdom builds no sheet for a shadow-root <style>: its text is copied as is
            expect(texts).toContain('.from-shadow { color: red; }');

            // kept in step after opening
            shadowStyle.textContent = '.from-shadow { color: blue; }';
            const late = document.createElement('style');
            late.textContent = '.late { color: green; }';
            document.head.appendChild(late);
            await new Promise((r) => setTimeout(r, 0));
            const after = Array.from(
                popoutDocument.head.querySelectorAll('style')
            ).map((style) => style.textContent?.replace(/\s/g, ''));
            expect(after).toContain('.from-shadow{color:blue;}');
            expect(after).toContain('.late{color:green;}');
            late.remove();

            dockview.dispose();
        } finally {
            window.open = originalOpen;
            host.remove();
        }
    });
});

describe('theme settings and className themes', () => {
    function createDockview(theme?: DockviewTheme): DockviewComponent {
        const container = document.createElement('div');
        document.body.appendChild(container);
        return new DockviewComponent(container, {
            theme,
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });
    }

    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('with no theme, the settings are those of Abyss, the default theme', () => {
        const dv = createDockview();
        dv.layout(1000, 500);
        expect(dv.themeSettings.tabGroupIndicator).toBe('none');
        expect(new DockviewApi(dv).themeSettings).toEqual(dv.themeSettings);
        expect(dv.element.classList).toContain('dv-tab-group-indicator-none');

        dv.dispose();
    });

    test('themeSettings resolves the theme object with defaults', () => {
        const dv = createDockview({ name: 't', className: 't', gap: 4 });
        expect(dv.themeSettings.gap).toBe(4);
        expect(dv.themeSettings.dndTabIndicator).toBe('fill');

        const api = new DockviewApi(dv);
        dv.updateOptions({
            theme: { name: 't', className: 't', tabGroupIndicator: 'none' },
        });
        expect(api.themeSettings.gap).toBe(0);
        expect(dv.element.classList).toContain('dv-tab-group-indicator-none');
        dv.dispose();
    });

    test("the shell carries the theme's gap for the spaced padding", () => {
        const dv = createDockview({ name: 't', className: 't', gap: 6 });
        const shell = dv.element.closest('.dv-shell') as HTMLElement;
        expect(shell.style.getPropertyValue('--dv-group-gap')).toBe('6px');

        dv.updateOptions({ theme: { name: 't', className: 't', gap: 0 } });
        expect(shell.style.getPropertyValue('--dv-group-gap')).toBe('0px');

        // No gap on the object: the layout's own padding applies.
        dv.updateOptions({ theme: { name: 't', className: 't' } });
        expect(shell.style.getPropertyValue('--dv-group-gap')).toBe('');
        dv.dispose();
    });

    test('app classes that start with dockview- stay on the component root', () => {
        const dv = createDockview({
            name: 't',
            className: 'dockview-theme-abyss',
        });
        const shell = dv.element.closest('.dv-shell') as HTMLElement;

        dv.updateOptions({
            className: 'dockview-host dockview-spaced dockview-theme-light',
        });
        expect(dv.element.classList).toContain('dockview-host');
        expect(shell.classList).not.toContain('dockview-host');
        expect(shell.classList).toContain('dockview-spaced');
        expect(shell.classList).toContain('dockview-theme-light');
        dv.dispose();
    });

    test('an always-rendered overlay is told which side its group header is on', async () => {
        const dv = createDockview();
        dv.layout(1000, 500);
        const panel = dv.addPanel({
            id: 'a',
            component: 'default',
            renderer: 'always',
        });
        const overlay = () =>
            document.querySelector('.dv-render-overlay') as HTMLElement;

        panel.group.api.setHeaderPosition('bottom');
        await exhaustMicrotaskQueue();
        await exhaustAnimationFrame();
        expect(overlay().classList).toContain(
            'dv-render-overlay-header-bottom'
        );

        panel.group.api.setHeaderPosition('left');
        await exhaustMicrotaskQueue();
        await exhaustAnimationFrame();
        expect(overlay().classList).toContain('dv-render-overlay-header-left');
        expect(overlay().classList).not.toContain(
            'dv-render-overlay-header-bottom'
        );

        // A peek shows the content under its own title bar: header on top.
        dv.overlayRenderContainer.repositionPanelOverlay('a', true);
        await exhaustMicrotaskQueue();
        await exhaustAnimationFrame();
        expect(overlay().classList).not.toContain(
            'dv-render-overlay-header-left'
        );
        dv.dispose();
    });

    test('theme classes in className go on the shell with the theme', () => {
        const dv = createDockview({
            name: 't',
            className: 'dockview-theme-abyss',
        });
        const shell = dv.element.closest('.dv-shell') as HTMLElement;

        dv.updateOptions({ className: 'dockview-theme-light h-full' });
        // A theme in className replaces the theme object's class.
        expect(shell.classList).toContain('dockview-theme-light');
        expect(shell.classList).not.toContain('dockview-theme-abyss');
        // App classes stay on the component root.
        expect(dv.element.classList).toContain('h-full');
        expect(dv.element.classList).not.toContain('dockview-theme-light');
        expect(shell.classList).not.toContain('h-full');

        // A layout part adds to the theme object's class.
        dv.updateOptions({ className: 'dockview-spaced' });
        expect(shell.classList).toContain('dockview-theme-abyss');
        expect(shell.classList).toContain('dockview-spaced');
        expect(dv.element.classList).not.toContain('dockview-spaced');

        dv.updateOptions({ className: '' });
        expect(shell.classList).toContain('dockview-theme-abyss');
        expect(shell.classList).not.toContain('dockview-spaced');
        dv.dispose();
    });

    test('dndOverlayBorder is set on the shell and cleared when unset', () => {
        const dv = createDockview({
            name: 't',
            className: 't',
            dndOverlayBorder: '3px solid red',
        });
        const shell = dv.element.closest('.dv-shell') as HTMLElement;
        expect(shell.style.getPropertyValue('--dv-drag-over-border')).toBe(
            '3px solid red'
        );

        dv.updateOptions({ theme: { name: 't', className: 't' } });
        expect(shell.style.getPropertyValue('--dv-drag-over-border')).toBe('');
        dv.dispose();
    });

    test('a popout keeps the default theme when className only adds a layout part', async () => {
        window.open = () => setupMockWindow();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const dv = new DockviewComponent(container, {
            className: 'dockview-spaced',
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });
        dv.layout(1000, 500);
        dv.addPanel({ id: 'a', component: 'default' });
        const panel = dv.addPanel({ id: 'b', component: 'default' });

        await dv.addPopoutGroup(panel);

        const popout = Array.from(
            document.querySelectorAll<HTMLElement>('.dv-popout-window')
        ).pop();
        expect(popout?.classList).toContain('dockview-theme-abyss');
        expect(popout?.classList).toContain('dockview-spaced');
        dv.dispose();
        container.remove();
    });

    test('a popout uses a theme applied through className over the theme object', async () => {
        window.open = () => setupMockWindow();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const dv = new DockviewComponent(container, {
            theme: { name: 'obj', className: 'dockview-theme-abyss' },
            className: 'dockview-theme-light h-full',
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });
        dv.layout(1000, 500);
        dv.addPanel({ id: 'a', component: 'default' });
        const panel = dv.addPanel({ id: 'b', component: 'default' });

        await dv.addPopoutGroup(panel);

        const popout = Array.from(
            document.querySelectorAll<HTMLElement>('.dv-popout-window')
        ).pop();
        expect(popout?.classList).toContain('dockview-theme-light');
        expect(popout?.classList).not.toContain('dockview-theme-abyss');
        expect(popout?.classList).not.toContain('h-full');
        dv.dispose();
        container.remove();
    });

    test('a popout follows a theme change made while it is open', async () => {
        window.open = () => setupMockWindow();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const dv = new DockviewComponent(container, {
            theme: { name: 'abyss', className: 'dockview-theme-abyss' },
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });
        dv.layout(1000, 500);
        dv.addPanel({ id: 'a', component: 'default' });
        const panel = dv.addPanel({ id: 'b', component: 'default' });

        await dv.addPopoutGroup(panel);
        const popout = Array.from(
            document.querySelectorAll<HTMLElement>('.dv-popout-window')
        ).pop()!;
        expect(popout.classList).toContain('dockview-theme-abyss');
        expect(popout.style.getPropertyValue('--dv-group-gap')).toBe('');

        dv.updateOptions({
            theme: {
                name: 'spaced',
                className: 'dockview-theme-light dockview-spaced',
                gap: 6,
                dndOverlayBorder: '2px solid red',
            },
        });
        expect(popout.classList).toContain('dockview-theme-light');
        expect(popout.classList).toContain('dockview-spaced');
        expect(popout.classList).not.toContain('dockview-theme-abyss');
        expect(popout.classList).toContain('dv-popout-window');
        expect(popout.style.getPropertyValue('--dv-group-gap')).toBe('6px');
        expect(popout.style.getPropertyValue('--dv-drag-over-border')).toBe(
            '2px solid red'
        );

        dv.updateOptions({
            theme: { name: 'abyss', className: 'dockview-theme-abyss' },
        });
        expect(popout.classList).toContain('dockview-theme-abyss');
        expect(popout.classList).not.toContain('dockview-spaced');
        expect(popout.style.getPropertyValue('--dv-group-gap')).toBe('');
        expect(popout.style.getPropertyValue('--dv-drag-over-border')).toBe('');
        dv.dispose();
        container.remove();
    });

    test('a detached dockview falls back to the theme object and defaults', () => {
        const dv = new DockviewComponent(document.createElement('div'), {
            theme: { name: 't', className: 't', dndTabIndicator: 'line' },
            createComponent(options) {
                return new PanelContentPartTest(options.id, options.name);
            },
        });

        expect(dv.themeSettings.dndTabIndicator).toBe('line');
        expect(dv.themeSettings.gap).toBe(0);
        dv.dispose();
    });
});

describe('tab group contiguity after panels move', () => {
    test('a panel rejoining a non-contiguous tab group keeps its tab (#1763)', () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const dockview = new DockviewComponent(container, {
            createComponent: (o) => new PanelContentPartTest(o.id, o.name),
        });
        dockview.layout(800, 400);

        for (const id of ['a', 'b', 'c', 'd']) {
            dockview.api.addPanel({ id, title: id, component: 'default' });
        }
        const group = dockview.api.groups[0];
        const groupId = group.id;
        const tabGroup = dockview.api.createTabGroup({ groupId, label: 'X' });
        for (const panelId of ['a', 'b', 'd']) {
            dockview.api.addPanelToTabGroup({
                groupId,
                panelId,
                tabGroupId: tabGroup.id,
            });
        }

        // A moved panel drops out of its tab group, so put it back.
        dockview.api.onDidMovePanel(({ panel }) => {
            if (
                panel.id !== 'c' &&
                !dockview.api.getTabGroupForPanel({
                    groupId,
                    panelId: panel.id,
                })
            ) {
                dockview.api.addPanelToTabGroup({
                    groupId,
                    panelId: panel.id,
                    tabGroupId: tabGroup.id,
                });
            }
        });

        dockview.api.getPanel('c')!.api.moveTo({ group, index: 2 });
        dockview.api.getPanel('a')!.api.moveTo({ group, index: 3 });
        expect(() =>
            dockview.api.getPanel('b')!.api.moveTo({ group, index: 1 })
        ).not.toThrow();

        const order = group.panels.map((p) => p.id);
        expect(order).toHaveLength(4);
        expect((group.model as any).tabsContainer.tabs.panels).toEqual(order);
        // The rejoined panel sits next to the other members of its group.
        const members = order
            .map((id, index) => ({ id, index }))
            .filter(({ id }) => tabGroup.panelIds.includes(id))
            .map(({ index }) => index);
        expect(members[members.length - 1] - members[0]).toBe(
            members.length - 1
        );

        dockview.dispose();
        container.remove();
    });
});
