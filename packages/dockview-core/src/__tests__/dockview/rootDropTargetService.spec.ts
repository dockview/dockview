import { fromPartial } from '@total-typescript/shoehorn';
import {
    IRootDropTargetHost,
    RootDropTargetService,
} from '../../dockview/rootDropTargetService';
import { fireEvent } from '@testing-library/dom';
import { DroptargetOverlayModel, Position } from '../../dnd/droptarget';
import { LocalSelectionTransfer, PanelTransfer } from '../../dnd/dataTransfer';
import { PointerDragController } from '../../dnd/pointer/pointerDragController';
import { PointerDropTarget } from '../../dnd/pointer/pointerDropTarget';
import { DockviewComponentOptions } from '../../dockview/options';
import {
    createOffsetDragEnterEvent,
    createOffsetDragOverEvent,
} from '../__test_utils__/utils';

function createHost(
    options: Partial<DockviewComponentOptions>
): IRootDropTargetHost {
    return fromPartial<IRootDropTargetHost>({
        id: 'test',
        element: document.createElement('div'),
        options: options as DockviewComponentOptions,
        isGridEmpty: () => true,
        isInEdgeGroupBand: () => false,
        rootDropTargetOverrideTarget: () => undefined,
        dispatchUnhandledDragOver: () => false,
    });
}

// Reach the (private) backend drop targets to assert the applied overlay model.
function overlayModels(
    service: RootDropTargetService
): (DroptargetOverlayModel | undefined)[] {
    const s = service as any;
    return [
        s._html5Target.options.overlayModel,
        s._pointerTarget.options.overlayModel,
    ];
}

function disabledFlags(service: RootDropTargetService): boolean[] {
    const s = service as any;
    return [s._html5Target.disabled, s._pointerTarget.disabled];
}

describe('RootDropTargetService', () => {
    test('a `dndEdges` object is applied to both backends at construction', () => {
        const model: DroptargetOverlayModel = {
            activationSize: { type: 'pixels', value: 30 },
            size: { type: 'pixels', value: 40 },
        };

        const service = new RootDropTargetService(
            createHost({ dndEdges: model })
        );

        expect(overlayModels(service)).toEqual([model, model]);

        service.dispose();
    });

    test('omitting `dndEdges` falls back to the default overlay model', () => {
        const service = new RootDropTargetService(createHost({}));

        const [html5, pointer] = overlayModels(service);
        expect(html5).toEqual({
            activationSize: { type: 'pixels', value: 10 },
            size: { type: 'pixels', value: 20 },
        });
        expect(pointer).toEqual(html5);

        service.dispose();
    });

    test('setOptions applies a new `dndEdges` overlay model to both backends', () => {
        const service = new RootDropTargetService(createHost({}));

        const model: DroptargetOverlayModel = {
            activationSize: { type: 'percentage', value: 25 },
            size: { type: 'percentage', value: 50 },
        };
        service.setOptions({ dndEdges: model });

        expect(overlayModels(service)).toEqual([model, model]);

        service.dispose();
    });

    // Propagation only — that the flag actually stops a target resolving is
    // covered per-backend in `dnd/droptarget.spec.ts`. This assertion passed
    // for the whole time `Droptarget` ignored the flag it was handed.
    test('`dndEdges: false` sets the disabled flag on both backends', () => {
        const service = new RootDropTargetService(createHost({}));
        expect(disabledFlags(service)).toEqual([false, false]);

        service.setOptions({ dndEdges: false });
        expect(disabledFlags(service)).toEqual([true, true]);

        service.dispose();
    });

    /** With the drag-reveal affordance, only enabled edges get the widened
     *  band; disabled edges keep the default 10px. */
    describe('edge activation band with the drag-reveal affordance', () => {
        const WIDTH = 1000;
        const HEIGHT = 600;

        function resolveAt(
            options: Partial<DockviewComponentOptions>,
            clientX: number,
            clientY: number,
            over: 'layout' | 'header' | 'content' = 'layout'
        ): Position | undefined {
            const host = fromPartial<IRootDropTargetHost>({
                ...createHost(options),
                hasEdgeDragReveal: true,
                isGridEmpty: () => false,
                dispatchUnhandledDragOver: () => true,
            });
            jest.spyOn(host.element, 'offsetWidth', 'get').mockReturnValue(
                WIDTH
            );
            jest.spyOn(host.element, 'offsetHeight', 'get').mockReturnValue(
                HEIGHT
            );
            const service = new RootDropTargetService(host);
            // The module's `init` hook, once the affordance is registered.
            service.setOptions(host.options);

            let position: Position | undefined;
            service.onWillShowOverlay((e) => {
                position = e.position;
            });

            // The element under the pointer.
            let target = host.element;
            if (over !== 'layout') {
                const container = document.createElement('div');
                container.className =
                    over === 'header'
                        ? 'dv-tabs-and-actions-container'
                        : 'dv-content-container';
                target = document.createElement('div');
                container.appendChild(target);
                host.element.appendChild(container);
            }

            fireEvent(target, createOffsetDragEnterEvent({ clientX, clientY }));
            fireEvent(target, createOffsetDragOverEvent({ clientX, clientY }));

            service.dispose();
            return position;
        }

        const PER_EDGE: Partial<DockviewComponentOptions> = {
            dockToEdgeGroups: { left: true, right: true, bottom: true },
        };

        test('a disabled edge keeps the default band', () => {
            // 20px in from the top: inside the widened band, outside the default.
            expect(resolveAt(PER_EDGE, WIDTH / 2, 20)).toBeUndefined();
            expect(resolveAt(PER_EDGE, WIDTH / 2, 5)).toBe('top');
        });

        test('an enabled edge gets the widened band', () => {
            expect(resolveAt(PER_EDGE, 20, HEIGHT / 2)).toBe('left');
            expect(resolveAt(PER_EDGE, WIDTH - 20, HEIGHT / 2)).toBe('right');
            expect(resolveAt(PER_EDGE, WIDTH / 2, HEIGHT - 20)).toBe('bottom');
        });

        test('`dockToEdgeGroups: true` widens every edge', () => {
            const all = { dockToEdgeGroups: true };
            expect(resolveAt(all, WIDTH / 2, 20)).toBe('top');
            expect(resolveAt(all, 20, HEIGHT / 2)).toBe('left');
        });

        test('a disabled edge declines in the corner it shares with an enabled one', () => {
            // 20px from both top and left: the enabled left edge claims it.
            expect(resolveAt(PER_EDGE, 20, 20)).toBe('left');
        });

        test('a `dropPositionResolver` still takes precedence', () => {
            const resolve = jest.fn(() => ({ position: 'top' as Position }));
            expect(
                resolveAt(
                    { ...PER_EDGE, dropPositionResolver: { resolve } },
                    WIDTH / 2,
                    HEIGHT / 2
                )
            ).toBe('top');
            expect(resolve).toHaveBeenCalled();
        });

        /** Headers win over the band on enabled edges, matching the pointer
         *  backend's innermost-target-first. */
        describe('group headers on an enabled edge', () => {
            const TOP = { dockToEdgeGroups: { top: true } };

            test('the root declines over a header, in both sub-bands', () => {
                expect(resolveAt(TOP, WIDTH / 2, 4, 'header')).toBeUndefined();
                expect(resolveAt(TOP, WIDTH / 2, 20, 'header')).toBeUndefined();
            });

            test('the root still claims the band over panel content', () => {
                expect(resolveAt(TOP, WIDTH / 2, 4, 'content')).toBe('top');
                expect(resolveAt(TOP, WIDTH / 2, 20, 'content')).toBe('top');
            });

            test('a disabled edge keeps its default band over a header', () => {
                expect(resolveAt(PER_EDGE, WIDTH / 2, 5, 'header')).toBe('top');
            });

            test('a custom `dndEdges` band is left alone', () => {
                const custom: Partial<DockviewComponentOptions> = {
                    ...TOP,
                    dndEdges: {
                        activationSize: { type: 'pixels', value: 32 },
                        size: { type: 'pixels', value: 20 },
                    },
                };
                expect(resolveAt(custom, WIDTH / 2, 20, 'header')).toBe('top');
            });
        });
    });

    describe('a pointer drag at the right edge, over a target of a group', () => {
        function dropOver(
            className: string,
            x: number,
            options: Partial<DockviewComponentOptions> = {},
            {
                data = true,
                isInEdgeGroupBand = false,
                cover = undefined as HTMLElement | undefined,
            } = {}
        ): string[] {
            const host = createHost(options);
            const inner = document.createElement('div');
            inner.className = className;
            host.element.append(inner);
            document.body.append(host.element);
            for (const element of [host.element, inner]) {
                jest.spyOn(element, 'offsetWidth', 'get').mockReturnValue(1000);
                jest.spyOn(element, 'offsetHeight', 'get').mockReturnValue(600);
            }
            const under = [...(cover ? [cover] : []), inner, host.element];
            document.elementsFromPoint = () => under;
            document.elementFromPoint = () => under[0];
            const transfer =
                LocalSelectionTransfer.getInstance<PanelTransfer>();
            if (data) {
                transfer.setData(
                    [new PanelTransfer(host.id, 'group', 'panel')],
                    PanelTransfer.prototype
                );
            }

            const service = new RootDropTargetService({
                ...host,
                isGridEmpty: () => false,
                isInEdgeGroupBand: () => isInEdgeGroupBand,
                dispatchUnhandledDragOver: () => true,
            });
            const group = new PointerDropTarget(inner, {
                acceptedTargetZones: ['center'],
                canDisplayOverlay: () => true,
            });
            const events: string[] = [];
            service.onWillShowOverlay(() => events.push('layout shows'));
            service.onDrop(({ position }) => events.push(`layout ${position}`));
            group.onWillShowOverlay(() => events.push('group shows'));
            group.onDrop(({ position }) => events.push(`group ${position}`));

            const at = { pointerId: 1, clientX: x, clientY: 300 };
            PointerDragController.getInstance().beginDrag({
                pointerEvent: new PointerEvent('pointermove', at),
                source: document.createElement('div'),
                getData: () => ({ dispose: () => {} }),
            });
            window.dispatchEvent(new PointerEvent('pointermove', at));
            window.dispatchEvent(new PointerEvent('pointerup', at));

            transfer.clearData(PanelTransfer.prototype);
            service.dispose();
            group.dispose();
            host.element.remove();
            return events;
        }

        const { elementsFromPoint, elementFromPoint } = document;
        afterEach(() => {
            Object.assign(document, { elementsFromPoint, elementFromPoint });
        });

        test('docks to the layout', () => {
            expect(dropOver('dv-content-container', 996)).toEqual([
                'layout shows',
                'layout right',
            ]);
        });

        test('goes to the group past the band, on its tab bar, or with dndEdges off', () => {
            const toGroup = ['group shows', 'group center'];
            expect(dropOver('dv-content-container', 900)).toEqual(toGroup);
            expect(dropOver('dv-tabs-and-actions-container', 996)).toEqual(
                toGroup
            );
            expect(
                dropOver('dv-content-container', 996, { dndEdges: false })
            ).toEqual(toGroup);
        });

        test('goes to the target there from anything but a panel of this layout', () => {
            expect(
                dropOver('dv-content-container', 996, {}, { data: false })
            ).toEqual(['group shows', 'group center']);
        });

        test('goes to the group where it docks to an edge group', () => {
            expect(
                dropOver(
                    'dv-content-container',
                    996,
                    {},
                    { isInEdgeGroupBand: true }
                )
            ).toEqual(['group shows', 'group center']);
        });

        test('goes to a tab bar with something else on top of it', () => {
            expect(
                dropOver(
                    'dv-tabs-and-actions-container',
                    996,
                    {},
                    { cover: document.createElement('div') }
                )
            ).toEqual(['group shows', 'group center']);
        });

        test('goes to the group with a `dropPositionResolver`, wherever it is', () => {
            const dropPositionResolver = {
                resolve: ({ zones }: { zones: ReadonlySet<Position> }) => ({
                    position: (zones.has('right')
                        ? 'right'
                        : 'center') as Position,
                }),
            };
            for (const x of [500, 996]) {
                expect(
                    dropOver('dv-content-container', x, {
                        dropPositionResolver,
                    })
                ).toEqual(['group shows', 'group center']);
            }
        });
    });
});
