import { fireEvent } from '@testing-library/dom';
import { PointerDragController } from '../../../dnd/pointer/pointerDragController';
import {
    IPointerDropTargetHandle,
    PointerDragEvent,
} from '../../../dnd/pointer/types';

describe('PointerDragController', () => {
    afterEach(() => {
        // Clear any in-flight drag so it doesn't leak between tests.
        PointerDragController.getInstance().cancel();
        // Restore real timers in case a test used fake ones.
        jest.useRealTimers();
    });

    function makeTarget(element: HTMLElement): {
        target: IPointerDropTargetHandle;
        handleDragOver: jest.Mock;
        handleDragLeave: jest.Mock;
        handleDrop: jest.Mock;
    } {
        const handleDragOver = jest.fn();
        const handleDragLeave = jest.fn();
        const handleDrop = jest.fn();
        const target: IPointerDropTargetHandle = {
            element,
            handleDragOver,
            handleDragLeave,
            handleDrop,
        };
        return { target, handleDragOver, handleDragLeave, handleDrop };
    }

    function makePointerEvent(
        type: 'pointermove' | 'pointerup' | 'pointercancel',
        opts: {
            pointerId?: number;
            clientX?: number;
            clientY?: number;
        } = {}
    ): PointerEvent {
        return new PointerEvent(type, {
            pointerId: opts.pointerId ?? 1,
            pointerType: 'touch',
            clientX: opts.clientX ?? 0,
            clientY: opts.clientY ?? 0,
            bubbles: true,
            cancelable: true,
        });
    }

    test('beginDrag fires onDragStart and installs window listeners', () => {
        const controller = PointerDragController.getInstance();
        const onDragStart = jest.fn();
        const dispose = controller.onDragStart(onDragStart);

        const source = document.createElement('div');
        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove', {
                clientX: 5,
                clientY: 5,
            }),
            source,
            getData: () => ({ dispose: jest.fn() }),
        });

        expect(onDragStart).toHaveBeenCalledTimes(1);
        expect(controller.active).toBeDefined();

        controller.cancel();
        dispose.dispose();
    });

    test('hit-tests the registered drop target under the pointer on move', () => {
        // The default jsdom implementation of elementsFromPoint returns []
        // so we stub it to deterministically return our target element.
        const controller = PointerDragController.getInstance();

        const targetEl = document.createElement('div');
        document.body.appendChild(targetEl);

        const elementsFromPointSpy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([targetEl]);

        const { target, handleDragOver } = makeTarget(targetEl);
        const reg = controller.registerTarget(target);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove', {
                clientX: 0,
                clientY: 0,
            }),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
        });

        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 50, clientY: 50 })
        );

        expect(handleDragOver).toHaveBeenCalledTimes(1);

        controller.cancel();
        reg.dispose();
        elementsFromPointSpy.mockRestore();
        document.body.removeChild(targetEl);
    });

    test('hit-tests through the shadow root when the source is inside one', () => {
        const controller = PointerDragController.getInstance();

        const host = document.createElement('div');
        document.body.appendChild(host);
        const shadowRoot = host.attachShadow({ mode: 'open' });
        const source = document.createElement('div');
        const targetEl = document.createElement('div');
        shadowRoot.append(source, targetEl);

        // Hit-testing on the document stops at the shadow host; only the
        // shadow root sees the target. (jsdom lacks the method on shadow
        // roots, so define it.)
        const documentSpy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([host, document.body]);
        Object.assign(shadowRoot, {
            elementsFromPoint: jest
                .fn()
                .mockReturnValue([targetEl, host, document.body]),
        });

        const { target, handleDragOver } = makeTarget(targetEl);
        const reg = controller.registerTarget(target);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source,
            getData: () => ({ dispose: jest.fn() }),
        });

        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 50, clientY: 50 })
        );

        expect(handleDragOver).toHaveBeenCalledTimes(1);

        controller.cancel();
        reg.dispose();
        documentSpy.mockRestore();
        host.remove();
    });

    test('drag-leave fires when the pointer moves off the target', () => {
        const controller = PointerDragController.getInstance();

        const targetEl = document.createElement('div');
        document.body.appendChild(targetEl);

        const spy = jest.spyOn(document, 'elementsFromPoint');

        const { target, handleDragLeave } = makeTarget(targetEl);
        const reg = controller.registerTarget(target);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
        });

        // First move: pointer is over the target.
        spy.mockReturnValue([targetEl]);
        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 10, clientY: 10 })
        );

        // Second move: pointer is off-target.
        spy.mockReturnValue([]);
        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 500, clientY: 500 })
        );

        expect(handleDragLeave).toHaveBeenCalledTimes(1);

        controller.cancel();
        reg.dispose();
        spy.mockRestore();
        document.body.removeChild(targetEl);
    });

    test('pointerup over a target fires drop and disposes payload after the current tick', () => {
        jest.useFakeTimers();
        const controller = PointerDragController.getInstance();

        const targetEl = document.createElement('div');
        document.body.appendChild(targetEl);

        const spy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([targetEl]);

        const { target, handleDrop } = makeTarget(targetEl);
        const reg = controller.registerTarget(target);

        const dataDispose = jest.fn();
        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source: document.createElement('div'),
            getData: () => ({ dispose: dataDispose }),
        });

        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 10, clientY: 10 })
        );
        window.dispatchEvent(
            makePointerEvent('pointerup', { clientX: 10, clientY: 10 })
        );

        expect(handleDrop).toHaveBeenCalledTimes(1);
        // Disposal is deferred so consumers can still read transfer data
        // during their drop handlers.
        expect(dataDispose).not.toHaveBeenCalled();
        jest.runAllTimers();
        expect(dataDispose).toHaveBeenCalledTimes(1);

        reg.dispose();
        spy.mockRestore();
        document.body.removeChild(targetEl);
    });

    test('pointercancel triggers drag-leave (no drop) and tears down the drag', () => {
        const controller = PointerDragController.getInstance();

        const targetEl = document.createElement('div');
        document.body.appendChild(targetEl);

        const spy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([targetEl]);

        const { target, handleDragLeave, handleDrop } = makeTarget(targetEl);
        const reg = controller.registerTarget(target);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
        });

        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 10, clientY: 10 })
        );
        window.dispatchEvent(makePointerEvent('pointercancel'));

        expect(handleDrop).not.toHaveBeenCalled();
        expect(handleDragLeave).toHaveBeenCalled();
        expect(controller.active).toBeUndefined();

        reg.dispose();
        spy.mockRestore();
        document.body.removeChild(targetEl);
    });

    test('cancel() fires onDragEnd (dropped=false) so consumers reset', () => {
        const controller = PointerDragController.getInstance();

        const onDragEndEvent = jest.fn();
        const dispose = controller.onDragEnd(onDragEndEvent);
        const onDragEndCallback = jest.fn();

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove', {
                clientX: 5,
                clientY: 5,
            }),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
            onDragEnd: onDragEndCallback,
        });

        // a second drag preempting the first calls cancel() internally; here
        // we call it directly. It must still notify drag-end consumers.
        controller.cancel();

        expect(onDragEndCallback).toHaveBeenCalledTimes(1);
        expect(onDragEndCallback).toHaveBeenLastCalledWith(
            expect.objectContaining({ clientX: 5, clientY: 5 }),
            false
        );
        expect(onDragEndEvent).toHaveBeenCalledTimes(1);
        expect(controller.active).toBeUndefined();

        dispose.dispose();
    });

    test('a drag that ends in an onDragStart listener does not listen for the pointer', () => {
        const controller = PointerDragController.getInstance();
        const sub = controller.onDragStart(() => controller.cancel());
        const add = jest.spyOn(window, 'addEventListener');

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
        });

        expect(controller.active).toBeUndefined();
        expect(add).not.toHaveBeenCalled();
        add.mockRestore();
        sub.dispose();
    });

    test('a source that goes away as its drag is cancelled by the browser ends it once', () => {
        const controller = PointerDragController.getInstance();
        const source = document.createElement('div');
        const targetEl = document.createElement('div');
        const { target, handleDragLeave } = makeTarget(targetEl);
        handleDragLeave.mockImplementation(() => controller.cancelFrom(source));
        const reg = controller.registerTarget(target);
        const over = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([targetEl]);
        const onDragEnd = jest.fn();

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source,
            getData: () => ({ dispose: jest.fn() }),
            onDragEnd,
        });
        window.dispatchEvent(makePointerEvent('pointermove'));
        window.dispatchEvent(makePointerEvent('pointercancel'));

        expect(onDragEnd).toHaveBeenCalledTimes(1);
        over.mockRestore();
        reg.dispose();
    });

    test('events with a different pointerId are ignored mid-drag', () => {
        const controller = PointerDragController.getInstance();

        const targetEl = document.createElement('div');
        document.body.appendChild(targetEl);
        const spy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([targetEl]);

        const { target, handleDragOver } = makeTarget(targetEl);
        const reg = controller.registerTarget(target);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove', { pointerId: 1 }),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
        });

        // Different pointerId, so this must not route through the target.
        window.dispatchEvent(
            makePointerEvent('pointermove', {
                pointerId: 2,
                clientX: 10,
                clientY: 10,
            })
        );

        expect(handleDragOver).not.toHaveBeenCalled();

        controller.cancel();
        reg.dispose();
        spy.mockRestore();
        document.body.removeChild(targetEl);
    });

    test('hit-testing prefers the inner / more-specific target when nested targets overlap', () => {
        // `_findTargetUnder` must prefer the inner / more-specific target. The
        // layout-root drop target is registered first and contains every tab,
        // so a naive "first registered target that contains the cursor" lets
        // root eclipse every per-tab target.
        const controller = PointerDragController.getInstance();

        const root = document.createElement('div');
        const inner = document.createElement('div');
        root.appendChild(inner);
        document.body.appendChild(root);

        // Order matters: register OUTER first, the ordering under which root
        // would eclipse inner in a naive containment check.
        const rootHandle = makeTarget(root);
        const innerHandle = makeTarget(inner);
        const r1 = controller.registerTarget(rootHandle.target);
        const r2 = controller.registerTarget(innerHandle.target);

        const spy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([inner, root]);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source: document.createElement('div'),
            getData: () => ({ dispose: jest.fn() }),
        });

        window.dispatchEvent(
            makePointerEvent('pointermove', { clientX: 10, clientY: 10 })
        );

        expect(innerHandle.handleDragOver).toHaveBeenCalled();
        expect(rootHandle.handleDragOver).not.toHaveBeenCalled();

        controller.cancel();
        r1.dispose();
        r2.dispose();
        spy.mockRestore();
        document.body.removeChild(root);
    });

    describe('Escape', () => {
        const press = (target: Node, key: string) =>
            fireEvent.keyDown(target, { key });

        function begin(source = document.createElement('div')) {
            const controller = PointerDragController.getInstance();
            const onDragEnd = jest.fn();
            const dispose = jest.fn();
            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source,
                getData: () => ({ dispose }),
                onDragEnd,
            });
            return { controller, onDragEnd, dispose };
        }

        test('cancels the drag, and only that', () => {
            const { controller, onDragEnd, dispose } = begin();
            const page = jest.fn();
            document.addEventListener('keydown', page);

            // false: the default was prevented
            expect(press(document.body, 'Escape')).toBe(false);
            expect(controller.active).toBeUndefined();
            expect(dispose).toHaveBeenCalledTimes(1);
            expect(onDragEnd).toHaveBeenCalledTimes(1);
            expect(onDragEnd.mock.calls[0][1]).toBe(false);
            expect(page).not.toHaveBeenCalled();

            // with no drag left the key is the page's
            expect(press(document.body, 'Escape')).toBe(true);
            expect(page).toHaveBeenCalledTimes(1);
            document.removeEventListener('keydown', page);
        });

        test('leaves other keys alone', () => {
            const { controller, onDragEnd } = begin();
            expect(press(document.body, 'a')).toBe(true);
            expect(controller.active).toBeDefined();
            expect(onDragEnd).not.toHaveBeenCalled();
        });

        test('is no longer listened for after a drop', () => {
            begin();
            window.dispatchEvent(makePointerEvent('pointerup'));
            expect(press(document.body, 'Escape')).toBe(true);
        });

        test("is heard in the source's own window", () => {
            const iframe = document.createElement('iframe');
            document.body.appendChild(iframe);
            const popout = iframe.contentDocument!;
            const source = popout.createElement('div');
            popout.body.appendChild(source);

            const { controller } = begin(source);
            press(popout.body, 'Escape');
            expect(controller.active).toBeUndefined();
            iframe.remove();
        });
    });

    describe('a target that captures', () => {
        const controller = PointerDragController.getInstance();
        let disposables: { dispose(): void }[];
        let outer: ReturnType<typeof makeTarget>;
        let inner: ReturnType<typeof makeTarget>;
        let show: jest.Mock | undefined;

        beforeEach(() => {
            const outerEl = document.createElement('div');
            const innerEl = document.createElement('div');
            outerEl.append(innerEl);
            document.body.append(outerEl);
            outer = makeTarget(outerEl);
            inner = makeTarget(innerEl);
            outer.target.capture = () => show;
            jest.spyOn(document, 'elementsFromPoint').mockReturnValue([
                innerEl,
                outerEl,
            ]);
            disposables = [
                controller.registerTarget(outer.target),
                controller.registerTarget(inner.target),
            ];
            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source: document.createElement('div'),
                getData: () => ({ dispose: jest.fn() }),
            });
        });

        afterEach(() => {
            controller.cancel();
            disposables.forEach((disposable) => disposable.dispose());
            document.body.replaceChildren();
            jest.restoreAllMocks();
        });

        const move = () =>
            window.dispatchEvent(
                makePointerEvent('pointermove', { clientX: 5 })
            );

        test('takes the point, and the drop, from one inside it', () => {
            show = undefined;
            move();
            expect(inner.handleDragOver).toHaveBeenCalledTimes(1);

            // the overlay of the target left goes before the new one is drawn
            show = jest.fn(() =>
                expect(inner.handleDragLeave).toHaveBeenCalledTimes(1)
            );
            move();
            expect(show).toHaveBeenCalledTimes(1);
            expect(inner.handleDragOver).toHaveBeenCalledTimes(1);

            window.dispatchEvent(makePointerEvent('pointerup'));
            expect(outer.handleDrop).toHaveBeenCalledTimes(1);
            expect(inner.handleDrop).not.toHaveBeenCalled();
        });

        test('leaves the last target when a listener throws as it takes the point', () => {
            show = undefined;
            move();
            outer.target.capture = () => {
                throw new Error('from a listener');
            };
            const onError = jest.fn((event: Event) => event.preventDefault());
            window.addEventListener('error', onError);
            move();
            window.dispatchEvent(makePointerEvent('pointerup'));
            window.removeEventListener('error', onError);

            expect(onError).toHaveBeenCalledTimes(1);
            expect(inner.handleDragLeave).toHaveBeenCalledTimes(1);
            expect(inner.handleDrop).not.toHaveBeenCalled();
            expect(outer.handleDrop).not.toHaveBeenCalled();
        });

        test('is left when it no longer takes the point', () => {
            show = jest.fn();
            move();
            show = undefined;
            move();
            expect(outer.handleDragLeave).toHaveBeenCalledTimes(1);

            window.dispatchEvent(makePointerEvent('pointerup'));
            expect(inner.handleDrop).toHaveBeenCalledTimes(1);
            expect(outer.handleDrop).not.toHaveBeenCalled();
        });
    });

    describe('iframe shielding', () => {
        test("beginDrag shields iframes in the source's owning document; teardown releases", () => {
            const controller = PointerDragController.getInstance();

            // Build iframes in the main document. They would otherwise
            // capture pointermove events once the cursor crosses into them
            // and freeze the drag.
            const iframe = document.createElement('iframe');
            const webview = document.createElement('webview');
            const span = document.createElement('span');
            const source = document.createElement('div');

            document.body.appendChild(iframe);
            document.body.appendChild(webview);
            document.body.appendChild(span);
            document.body.appendChild(source);

            expect(iframe.style.pointerEvents).toBeFalsy();
            expect(webview.style.pointerEvents).toBeFalsy();
            expect(span.style.pointerEvents).toBeFalsy();

            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source,
                getData: () => ({ dispose: jest.fn() }),
            });

            // Iframes / webviews shielded; non-iframe elements unaffected.
            expect(iframe.style.pointerEvents).toBe('none');
            expect(webview.style.pointerEvents).toBe('none');
            expect(span.style.pointerEvents).toBeFalsy();

            // Release on drag end.
            window.dispatchEvent(makePointerEvent('pointerup'));
            expect(iframe.style.pointerEvents).toBe('');
            expect(webview.style.pointerEvents).toBe('');

            document.body.removeChild(iframe);
            document.body.removeChild(webview);
            document.body.removeChild(span);
            document.body.removeChild(source);
        });

        test('cancel() also releases the shield', () => {
            const controller = PointerDragController.getInstance();
            const iframe = document.createElement('iframe');
            const source = document.createElement('div');
            document.body.appendChild(iframe);
            document.body.appendChild(source);

            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source,
                getData: () => ({ dispose: jest.fn() }),
            });
            expect(iframe.style.pointerEvents).toBe('none');

            controller.cancel();
            expect(iframe.style.pointerEvents).toBe('');

            document.body.removeChild(iframe);
            document.body.removeChild(source);
        });
    });

    describe('text selection shielding', () => {
        test('beginDrag refuses selection until the drag ends', () => {
            const controller = PointerDragController.getInstance();
            const source = document.createElement('div');
            document.body.appendChild(source);
            const root = document.documentElement;

            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source,
                getData: () => ({ dispose: jest.fn() }),
            });

            expect(root.style.getPropertyValue('user-select')).toBe('none');
            const during = new Event('selectstart', { cancelable: true });
            document.dispatchEvent(during);
            expect(during.defaultPrevented).toBe(true);

            window.dispatchEvent(makePointerEvent('pointerup'));

            expect(root.style.getPropertyValue('user-select')).toBe('');
            const after = new Event('selectstart', { cancelable: true });
            document.dispatchEvent(after);
            expect(after.defaultPrevented).toBe(false);

            document.body.removeChild(source);
        });

        test('cancel() also releases the shield', () => {
            const controller = PointerDragController.getInstance();
            const source = document.createElement('div');
            document.body.appendChild(source);
            const root = document.documentElement;

            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source,
                getData: () => ({ dispose: jest.fn() }),
            });
            expect(root.style.getPropertyValue('user-select')).toBe('none');

            controller.cancel();
            expect(root.style.getPropertyValue('user-select')).toBe('');

            document.body.removeChild(source);
        });
    });

    describe("listener attachment honours the source's owning window", () => {
        test("pointermove from source's owning window is routed to the controller", () => {
            // Build an iframe (stand-in for a popout window) so we get a
            // real `contentWindow` distinct from the main `window`. Verifies
            // that the controller listens on the source's owning window, not
            // on the main `window`.
            const iframe = document.createElement('iframe');
            document.body.appendChild(iframe);
            const otherDoc = iframe.contentDocument!;
            const otherWin = iframe.contentWindow!;
            expect(otherWin).not.toBe(window);

            const source = otherDoc.createElement('div');
            otherDoc.body.appendChild(source);
            const targetEl = otherDoc.createElement('div');
            otherDoc.body.appendChild(targetEl);

            const controller = PointerDragController.getInstance();
            const { target, handleDragOver } = makeTarget(targetEl);
            const reg = controller.registerTarget(target);

            // Hit-test should resolve via the popout's document. Assign
            // directly (rather than spy) since elementsFromPoint lives on
            // Document.prototype in jsdom and `spyOn` can't intercept that.
            (otherDoc as any).elementsFromPoint = jest
                .fn()
                .mockReturnValue([targetEl]);

            controller.beginDrag({
                pointerEvent: makePointerEvent('pointermove'),
                source,
                getData: () => ({ dispose: jest.fn() }),
            });

            // Fire the move on the popout window (not the main `window`).
            // If listeners attached to main `window`, this would be a no-op.
            otherWin.dispatchEvent(
                makePointerEvent('pointermove', { clientX: 10, clientY: 10 })
            );

            expect(handleDragOver).toHaveBeenCalled();

            controller.cancel();
            reg.dispose();
            document.body.removeChild(iframe);
        });
    });
});

describe('PointerDragController drop handler errors', () => {
    afterEach(() => {
        PointerDragController.getInstance().cancel();
        jest.useRealTimers();
    });

    function makePointerEvent(
        type: 'pointermove' | 'pointerup',
        clientX = 0,
        clientY = 0
    ): PointerEvent {
        return new PointerEvent(type, {
            pointerId: 1,
            pointerType: 'touch',
            clientX,
            clientY,
            bubbles: true,
            cancelable: true,
        });
    }

    test('a throwing drop handler still tears the drag down and reports the error', () => {
        jest.useFakeTimers();
        const controller = PointerDragController.getInstance();

        const targetEl = document.createElement('div');
        const iframe = document.createElement('iframe');
        const source = document.createElement('div');
        document.body.append(targetEl, iframe, source);

        const spy = jest
            .spyOn(document, 'elementsFromPoint')
            .mockReturnValue([targetEl]);

        const boom = new Error('drop failed');
        const handleDragOver = jest.fn();
        const target: IPointerDropTargetHandle = {
            element: targetEl,
            handleDragOver,
            handleDragLeave: jest.fn(),
            handleDrop: jest.fn(() => {
                throw boom;
            }),
        };
        const reg = controller.registerTarget(target);

        // jsdom reports an exception thrown inside a listener to the window
        // instead of propagating it out of dispatchEvent, exactly as the
        // browser does for the HTML5 `drop` listener.
        const reported: unknown[] = [];
        const onError = (e: ErrorEvent) => {
            reported.push(e.error);
            e.preventDefault();
        };
        window.addEventListener('error', onError);

        const dataDispose = jest.fn();
        const onDragEndCallback = jest.fn();
        const onDragEndEvent = jest.fn();
        const dispose = controller.onDragEnd(onDragEndEvent);

        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source,
            getData: () => ({ dispose: dataDispose }),
            onDragEnd: onDragEndCallback,
        });
        window.dispatchEvent(makePointerEvent('pointermove', 10, 10));
        expect(iframe.style.pointerEvents).toBe('none');

        window.dispatchEvent(makePointerEvent('pointerup', 10, 10));

        expect(target.handleDrop).toHaveBeenCalledTimes(1);
        expect(reported).toEqual([boom]);

        // Everything a successful drop releases must be released here too.
        expect(controller.active).toBeUndefined();
        expect(iframe.style.pointerEvents).toBe('');
        expect(
            document.documentElement.style.getPropertyValue('user-select')
        ).toBe('');
        expect(onDragEndCallback).toHaveBeenCalledWith(
            expect.objectContaining({ clientX: 10, clientY: 10 }),
            true
        );
        expect(onDragEndEvent).toHaveBeenCalledTimes(1);
        jest.runAllTimers();
        expect(dataDispose).toHaveBeenCalledTimes(1);

        // The window listeners are gone: later moves reach no target.
        handleDragOver.mockClear();
        window.dispatchEvent(makePointerEvent('pointermove', 20, 20));
        expect(handleDragOver).not.toHaveBeenCalled();

        // And a fresh drag can begin.
        controller.beginDrag({
            pointerEvent: makePointerEvent('pointermove'),
            source,
            getData: () => ({ dispose: jest.fn() }),
        });
        expect(controller.active).toBeDefined();
        controller.cancel();

        window.removeEventListener('error', onError);
        dispose.dispose();
        reg.dispose();
        spy.mockRestore();
        targetEl.remove();
        iframe.remove();
        source.remove();
    });
});
