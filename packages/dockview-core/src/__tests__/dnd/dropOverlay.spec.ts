import {
    renderAnchoredOverlay,
    renderInPlaceOverlay,
} from '../../dnd/dropOverlay';
import {
    DropTargetTargetModel,
    DroptargetOverlayModel,
} from '../../dnd/droptarget';

describe('dropOverlay', () => {
    describe('renderInPlaceOverlay with a pixel size', () => {
        function render(
            quadrant: 'left' | 'right' | 'top' | 'bottom',
            value: number
        ): HTMLElement {
            const overlay = document.createElement('div');
            renderInPlaceOverlay(overlay, quadrant, 200, 400, {
                size: { type: 'pixels', value },
            });
            return overlay;
        }

        test('a pixel size within the element is proportional', () => {
            expect(render('left', 50).style.width).toBe('25%');
            expect(render('right', 50).style.width).toBe('25%');
            expect(render('top', 100).style.height).toBe('25%');
            expect(render('bottom', 100).style.height).toBe('25%');
        });

        test('a pixel size larger than the element is clamped to the full size', () => {
            expect(render('left', 500).style.width).toBe('100%');
            expect(render('right', 500).style.width).toBe('100%');
            expect(render('top', 900).style.height).toBe('100%');
            expect(render('bottom', 900).style.height).toBe('100%');
        });

        test('a negative pixel size is clamped to zero', () => {
            expect(render('left', -10).style.width).toBe('0%');
            expect(render('top', -10).style.height).toBe('0%');
        });
    });

    describe('insertion lines', () => {
        // Any element narrower than this draws a line, as tabs do in line mode.
        const lineModel: DroptargetOverlayModel = {
            smallWidthBoundary: Number.POSITIVE_INFINITY,
            smallHeightBoundary: Number.POSITIVE_INFINITY,
        };

        test('without an edge offset the line sits just inside the edge', () => {
            const left = document.createElement('div');
            renderInPlaceOverlay(left, 'left', 100, 30, lineModel);
            expect([left.style.left, left.style.width]).toEqual(['0px', '4px']);
            expect(left.classList).not.toContain('dv-drop-target-line-centred');

            const right = document.createElement('div');
            renderInPlaceOverlay(right, 'right', 100, 30, lineModel);
            expect([right.style.left, right.style.width]).toEqual([
                '96px',
                '4px',
            ]);
        });

        test('an edge offset centres the line that far outside the edge', () => {
            const model = { ...lineModel, edgeLineOffset: () => 6 };
            const right = document.createElement('div');
            renderInPlaceOverlay(right, 'right', 100, 30, model);
            // centre at 100 + 6
            expect([right.style.left, right.style.width]).toEqual([
                '104px',
                '4px',
            ]);
            expect(right.classList).toContain('dv-drop-target-line-centred');

            const left = document.createElement('div');
            renderInPlaceOverlay(left, 'left', 100, 30, model);
            expect(left.style.left).toBe('-8px');

            const bottom = document.createElement('div');
            renderInPlaceOverlay(bottom, 'bottom', 30, 100, model);
            expect([bottom.style.top, bottom.style.height]).toEqual([
                '104px',
                '4px',
            ]);
        });

        test('an undefined edge offset falls back to inside the edge, in the same stroke', () => {
            const model = { ...lineModel, edgeLineOffset: () => undefined };
            const right = document.createElement('div');
            renderInPlaceOverlay(right, 'right', 100, 30, model);
            expect(right.style.left).toBe('96px');
            // A target that places its lines draws them all alike.
            expect(right.classList).toContain('dv-drop-target-line-centred');
        });

        test('a fresh overlay is placed without a transition, later moves keep it', () => {
            const overlay = document.createElement('div');
            const transitions: string[] = [];
            const style = overlay.style;
            const setTop = Object.getOwnPropertyDescriptor(
                CSSStyleDeclaration.prototype,
                'top'
            );
            // Record the transition in force when the box is written.
            Object.defineProperty(style, 'top', {
                configurable: true,
                set(value: string) {
                    transitions.push(style.transition);
                    setTop?.set?.call(style, value);
                },
                get() {
                    return setTop?.get?.call(style);
                },
            });
            const model = { ...lineModel, edgeLineOffset: () => 6 };

            renderInPlaceOverlay(overlay, 'right', 100, 30, model);
            expect(transitions).toEqual(['none']);
            // transitions are back on once placed
            expect(style.transition).toBe('');

            renderInPlaceOverlay(overlay, 'left', 100, 30, model);
            expect(transitions).toEqual(['none', '']);
        });

        test('the anchored path places the line in the same place', () => {
            const root = document.createElement('div');
            const overlay = document.createElement('div');
            const outline = document.createElement('div');
            root.getBoundingClientRect = () =>
                ({ top: 0, left: 0, width: 500, height: 100 }) as DOMRect;
            outline.getBoundingClientRect = () =>
                ({ top: 10, left: 50, width: 100, height: 30 }) as DOMRect;
            const targetModel: DropTargetTargetModel = {
                getElements: () => ({ root, overlay, changed: false }),
                exists: () => true,
                clear: () => undefined,
            };

            renderAnchoredOverlay({
                outlineElement: outline,
                targetModel,
                quadrant: 'right',
                width: 100,
                height: 30,
                overlayModel: { ...lineModel, edgeLineOffset: () => 6 },
            });
            // 50 + 100 + 6, less half the line
            expect([overlay.style.left, overlay.style.width]).toEqual([
                '154px',
                '4px',
            ]);
            expect(overlay.classList).toContain('dv-drop-target-anchor-line');
            expect(overlay.classList).toContain('dv-drop-target-line-centred');
        });
    });
});
