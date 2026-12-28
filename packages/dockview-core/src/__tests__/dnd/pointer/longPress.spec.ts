import { fireEvent } from '@testing-library/dom';
import { LongPressDetector } from '../../../dnd/pointer/longPress';

describe('LongPressDetector', () => {
    afterEach(() => {
        // end the one-shot window guards so they cannot reach the next test
        fireEvent.pointerCancel(window, { pointerId: 1 });
        fireEvent.pointerCancel(window, { pointerId: 7 });
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    function pointerInit(
        overrides: Partial<PointerEventInit> = {}
    ): PointerEventInit {
        return {
            pointerId: 1,
            pointerType: 'touch',
            clientX: 0,
            clientY: 0,
            bubbles: true,
            cancelable: true,
            ...overrides,
        };
    }

    test('fires after the configured delay when the press is held still', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const onLongPress = jest.fn();

        element.addEventListener('contextmenu', onLongPress);
        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(499);
        expect(onLongPress).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(onLongPress).toHaveBeenCalledTimes(1);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('cancels when the pointer moves beyond tolerance', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const onLongPress = jest.fn();

        element.addEventListener('contextmenu', onLongPress);
        const cut = new LongPressDetector(element, {
            delay: 500,
            tolerance: 8,
        });

        fireEvent.pointerDown(element, pointerInit());
        // Within tolerance, so it must not cancel.
        fireEvent.pointerMove(window, pointerInit({ clientX: 5 }));
        jest.advanceTimersByTime(250);
        // Beyond tolerance, so it must cancel.
        fireEvent.pointerMove(window, pointerInit({ clientX: 20 }));
        jest.advanceTimersByTime(500);

        expect(onLongPress).not.toHaveBeenCalled();

        cut.dispose();
        document.body.removeChild(element);
    });

    test('cancels when the pointer is released before the delay elapses', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const onLongPress = jest.fn();

        element.addEventListener('contextmenu', onLongPress);
        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(200);
        fireEvent.pointerUp(window, pointerInit());
        jest.advanceTimersByTime(500);

        expect(onLongPress).not.toHaveBeenCalled();

        cut.dispose();
        document.body.removeChild(element);
    });

    test('ignores mouse pointers by default (touchOnly)', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const onLongPress = jest.fn();

        element.addEventListener('contextmenu', onLongPress);
        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit({ pointerType: 'mouse' }));
        jest.advanceTimersByTime(1000);

        expect(onLongPress).not.toHaveBeenCalled();

        cut.dispose();
        document.body.removeChild(element);
    });

    test('touchOnly: false also fires for mouse', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const onLongPress = jest.fn();

        element.addEventListener('contextmenu', onLongPress);
        const cut = new LongPressDetector(element, {
            delay: 100,
            touchOnly: false,
        });

        fireEvent.pointerDown(element, pointerInit({ pointerType: 'mouse' }));
        jest.advanceTimersByTime(100);

        expect(onLongPress).toHaveBeenCalledTimes(1);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('suppresses the browser-synthesised contextmenu that follows long-press', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(500);

        // Chrome's touch-emulator fires `contextmenu` immediately after the
        // long-press window. The guard must call preventDefault on it.
        const event = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        });
        element.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('suppresses the synthesised click on the source after long-press', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const onClick = jest.fn();
        element.addEventListener('click', onClick);

        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(500);

        // Touchend → click on the source. Must be suppressed so primary-
        // action click handlers (e.g. chip collapse-toggle, tab activate)
        // don't fire alongside the long-press menu.
        const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        });
        element.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(onClick).not.toHaveBeenCalled();

        cut.dispose();
        document.body.removeChild(element);
    });

    test('click guard does not suppress clicks on unrelated elements', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        const other = document.createElement('div');
        document.body.appendChild(element);
        document.body.appendChild(other);

        const onOtherClick = jest.fn();
        other.addEventListener('click', onOtherClick);

        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(500);

        // A click on a context menu item (separate subtree) must reach
        // its listener.
        const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        });
        other.dispatchEvent(click);
        expect(onOtherClick).toHaveBeenCalledTimes(1);

        cut.dispose();
        document.body.removeChild(element);
        document.body.removeChild(other);
    });

    test('suppresses the synthesised click when the source is inside a shadow root', () => {
        jest.useFakeTimers();
        const host = document.createElement('div');
        document.body.appendChild(host);
        const element = document.createElement('div');
        host.attachShadow({ mode: 'open' }).appendChild(element);

        const onClick = jest.fn();
        element.addEventListener('click', onClick);

        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit({ composed: true }));
        jest.advanceTimersByTime(500);

        // The window-level guard sees this click retargeted to the shadow
        // host; it must still recognise it as a click on the source.
        const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
            composed: true,
        });
        element.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(onClick).not.toHaveBeenCalled();

        cut.dispose();
        document.body.removeChild(host);
    });

    test('contextmenu guard self-disposes after the first event', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);

        const cut = new LongPressDetector(element, {
            delay: 500,
        });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(500);

        const first = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        });
        element.dispatchEvent(first);
        expect(first.defaultPrevented).toBe(true);

        // An unrelated, later right-click must not be suppressed.
        const second = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        });
        element.dispatchEvent(second);
        expect(second.defaultPrevented).toBe(false);

        cut.dispose();
        document.body.removeChild(element);
    });
    test('a cancelled pointerdown does not stop it', () => {
        // a close button prevents pointerdown only to keep focus
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);
        element.addEventListener('pointerdown', (e) => e.preventDefault());

        const onLongPress = jest.fn();
        element.addEventListener('contextmenu', onLongPress);
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(500);
        expect(onLongPress).toHaveBeenCalledTimes(1);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('dispatches a cancelable contextmenu at the pressed element', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        const child = document.createElement('span');
        element.appendChild(child);
        document.body.appendChild(element);

        let seen: MouseEvent | undefined;
        element.addEventListener('contextmenu', (e) => {
            seen = e;
        });
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(child, pointerInit({ clientX: 12, clientY: 34 }));
        jest.advanceTimersByTime(500);

        if (!seen) {
            throw new Error('expected a contextmenu');
        }
        expect(seen.target).toBe(child);
        expect(seen.cancelable).toBe(true);
        expect(seen.clientX).toBe(12);
        expect(seen.clientY).toBe(34);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('a browser contextmenu before the delay cancels the timer and still guards the release click', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);
        const onContextMenu = jest.fn();
        element.addEventListener('contextmenu', onContextMenu);
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(element, pointerInit());
        jest.advanceTimersByTime(400);
        element.dispatchEvent(
            new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        );
        jest.advanceTimersByTime(100);
        expect(onContextMenu).toHaveBeenCalledTimes(1);

        const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        });
        element.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('the dispatched contextmenu carries the pointer type and id', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        document.body.appendChild(element);
        let seen: Event | undefined;
        element.addEventListener('contextmenu', (e) => {
            seen = e;
        });
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(element, pointerInit({ pointerId: 7 }));
        jest.advanceTimersByTime(500);

        expect(seen).toBeInstanceOf(PointerEvent);
        expect((seen as PointerEvent).pointerType).toBe('touch');
        expect((seen as PointerEvent).pointerId).toBe(7);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('a browser contextmenu that content stops before the delay still cancels the timer', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        const child = document.createElement('span');
        element.appendChild(child);
        document.body.appendChild(element);
        const onChild = jest.fn((e: Event) => {
            e.preventDefault();
            e.stopPropagation();
        });
        child.addEventListener('contextmenu', onChild);
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(child, pointerInit());
        jest.advanceTimersByTime(400);
        child.dispatchEvent(
            new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        );
        jest.advanceTimersByTime(100);
        expect(onChild).toHaveBeenCalledTimes(1);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('falls back to the source when the pressed node leaves it during the hold', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        const child = document.createElement('span');
        element.appendChild(child);
        document.body.appendChild(element);
        let target: EventTarget | null = null;
        element.addEventListener('contextmenu', (e) => {
            target = e.target;
        });
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(child, pointerInit());
        child.remove(); // a re-render replaced the content
        jest.advanceTimersByTime(500);
        expect(target).toBe(element);

        cut.dispose();
        document.body.removeChild(element);
    });

    test('dispatches into a shadow root below the source, so a veto there holds', () => {
        jest.useFakeTimers();
        const element = document.createElement('div');
        const host = document.createElement('span');
        element.appendChild(host);
        const shadow = host.attachShadow({ mode: 'open' });
        const inner = document.createElement('b');
        shadow.appendChild(inner);
        inner.addEventListener('contextmenu', (e) => e.preventDefault());
        document.body.appendChild(element);
        let prevented: boolean | undefined;
        element.addEventListener('contextmenu', (e) => {
            prevented = e.defaultPrevented;
        });
        const cut = new LongPressDetector(element, { delay: 500 });

        fireEvent.pointerDown(inner, pointerInit({ composed: true }));
        jest.advanceTimersByTime(500);
        expect(prevented).toBe(true);

        cut.dispose();
        document.body.removeChild(element);
    });

    describe('the click a browser sends when the finger lifts', () => {
        // A pointer's click has a count, one from code or a key has none.
        const click = (target: Element, detail = 1) => {
            const event = new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                composed: true,
                detail,
            });
            target.dispatchEvent(event);
            return event;
        };

        // The menu opens at the finger, so the release can land on an item.
        function setup() {
            jest.useFakeTimers();
            const element = document.createElement('div');
            const item = document.createElement('div');
            document.body.append(element, item);
            const onItemClick = jest.fn();
            item.addEventListener('click', onItemClick);
            const cut = new LongPressDetector(element, { delay: 500 });
            return {
                element,
                item,
                onItemClick,
                dispose: () => {
                    cut.dispose();
                    element.remove();
                    item.remove();
                },
            };
        }

        const openedBy: [string, (element: Element) => void][] = [
            ['the timer', () => jest.advanceTimersByTime(500)],
            [
                "the browser's own contextmenu",
                (element) => {
                    jest.advanceTimersByTime(400);
                    fireEvent.contextMenu(element);
                },
            ],
        ];

        describe.each(openedBy)('opened by %s', (_, open) => {
            test.each([
                0, 100, 5000,
            ])('is suppressed on the menu and on the source, held for %i ms more', (held) => {
                const { element, item, onItemClick, dispose } = setup();

                for (const target of [item, element]) {
                    fireEvent.pointerDown(element, pointerInit());
                    open(element);
                    jest.advanceTimersByTime(held);
                    fireEvent.pointerUp(window, pointerInit());
                    expect(click(target).defaultPrevented).toBe(true);
                }
                expect(onItemClick).not.toHaveBeenCalled();

                dispose();
            });

            test('leaves the tap that follows alone', () => {
                const { element, item, onItemClick, dispose } = setup();

                fireEvent.pointerDown(element, pointerInit());
                open(element);
                fireEvent.pointerUp(window, pointerInit());
                // no click came for the release
                fireEvent.pointerDown(item, pointerInit({ pointerId: 2 }));
                fireEvent.pointerUp(item, pointerInit({ pointerId: 2 }));
                expect(click(item).defaultPrevented).toBe(false);
                expect(onItemClick).toHaveBeenCalledTimes(1);

                dispose();
            });

            test('only one click is suppressed', () => {
                const { element, item, onItemClick, dispose } = setup();

                fireEvent.pointerDown(element, pointerInit());
                open(element);
                fireEvent.pointerUp(window, pointerInit());
                click(item);
                click(item);
                expect(onItemClick).toHaveBeenCalledTimes(1);

                dispose();
            });
        });

        test('another finger does not end the wait for the release', () => {
            const { element, item, onItemClick, dispose } = setup();

            fireEvent.pointerDown(element, pointerInit());
            jest.advanceTimersByTime(500);
            const other = pointerInit({ pointerId: 2, isPrimary: false });
            fireEvent.pointerDown(item, other);
            fireEvent.pointerUp(item, other);
            expect(click(item).defaultPrevented).toBe(false);
            fireEvent.pointerUp(window, pointerInit());
            expect(click(item).defaultPrevented).toBe(true);
            expect(onItemClick).toHaveBeenCalledTimes(1);

            dispose();
        });

        test('nothing is suppressed once the wait is over', () => {
            const { element, item, onItemClick, dispose } = setup();

            fireEvent.pointerDown(element, pointerInit());
            jest.advanceTimersByTime(500);
            fireEvent.pointerUp(window, pointerInit());
            jest.advanceTimersByTime(500);
            click(item);
            expect(onItemClick).toHaveBeenCalledTimes(1);

            dispose();
        });

        test('a cancelled press sends no click, so none is suppressed on the menu', () => {
            const { element, item, onItemClick, dispose } = setup();

            fireEvent.pointerDown(element, pointerInit());
            jest.advanceTimersByTime(500);
            fireEvent.pointerCancel(window, pointerInit());
            click(item);
            expect(onItemClick).toHaveBeenCalledTimes(1);

            dispose();
        });

        test('a click from code or a key is never suppressed', () => {
            const { element, item, onItemClick, dispose } = setup();
            const onClick = jest.fn();
            element.addEventListener('click', onClick);

            fireEvent.pointerDown(element, pointerInit());
            jest.advanceTimersByTime(500);
            element.click();
            fireEvent.pointerUp(window, pointerInit());
            item.click();
            element.click();
            expect(onItemClick).toHaveBeenCalledTimes(1);
            expect(onClick).toHaveBeenCalledTimes(2);

            // still waiting for the release's own click
            expect(click(item).defaultPrevented).toBe(true);

            dispose();
        });

        test('a new tap on the source gets through if the release was never seen', () => {
            const { element, dispose } = setup();

            fireEvent.pointerDown(element, pointerInit({ isPrimary: true }));
            jest.advanceTimersByTime(5000);
            const tap = pointerInit({ pointerId: 2, isPrimary: true });
            fireEvent.pointerDown(element, tap);
            fireEvent.pointerUp(element, tap);
            expect(click(element).defaultPrevented).toBe(false);

            dispose();
        });

        test('a mouse press does not end the wait for the finger', () => {
            const { element, item, dispose } = setup();

            fireEvent.pointerDown(element, pointerInit({ isPrimary: true }));
            jest.advanceTimersByTime(500);
            fireEvent.pointerDown(
                item,
                pointerInit({
                    pointerId: 2,
                    pointerType: 'mouse',
                    isPrimary: true,
                })
            );
            fireEvent.pointerUp(window, pointerInit());
            expect(click(item).defaultPrevented).toBe(true);

            dispose();
        });

        test('a tap on the source straight after a cancelled press gets through', () => {
            const { element, dispose } = setup();

            fireEvent.pointerDown(element, pointerInit());
            jest.advanceTimersByTime(2000);
            fireEvent.pointerCancel(window, pointerInit());
            const tap = pointerInit({ pointerId: 2 });
            fireEvent.pointerDown(element, tap);
            fireEvent.pointerUp(element, tap);
            expect(click(element).defaultPrevented).toBe(false);

            dispose();
        });
    });
});
