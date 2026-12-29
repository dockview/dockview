import { IframeFocusTracker } from '../iframeFocusTracker';

describe('iframeFocusTracker', () => {
    let element: HTMLElement;
    let first: HTMLIFrameElement;
    let second: HTMLIFrameElement;
    let tracker: IframeFocusTracker;
    let changes: number;
    let active: Element | null;
    let hasFocus: boolean;
    let hidden: boolean;

    beforeEach(() => {
        jest.useFakeTimers();
        element = document.createElement('div');
        first = document.createElement('iframe');
        second = document.createElement('iframe');
        element.append(first, second);
        document.body.appendChild(element);

        active = document.body;
        hasFocus = true;
        hidden = false;
        jest.spyOn(document, 'activeElement', 'get').mockImplementation(
            () => active
        );
        jest.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus);
        jest.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);

        changes = 0;
        tracker = new IframeFocusTracker(element, window);
        tracker.onDidChange(() => changes++);
    });

    afterEach(() => {
        tracker.dispose();
        element.remove();
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    const enter = (iframe: HTMLIFrameElement) => {
        active = iframe;
        window.dispatchEvent(new Event('blur'));
        jest.advanceTimersByTime(0);
    };

    const setHidden = (value: boolean) => {
        hidden = value;
        document.dispatchEvent(new Event('visibilitychange'));
    };

    test('focus going into an iframe is a change', () => {
        enter(first);
        expect(changes).toBe(1);

        jest.advanceTimersByTime(1000);
        expect(changes).toBe(1);
    });

    test('focus going from one iframe to another is a change', () => {
        enter(first);
        active = second;
        jest.advanceTimersByTime(150);
        expect(changes).toBe(2);
    });

    test('focus going back to the page is a change and ends the polling', () => {
        enter(first);
        active = document.body;
        window.dispatchEvent(new Event('focus'));
        expect(changes).toBe(2);
        expect(jest.getTimerCount()).toBe(0);
    });

    test('leaving for another window and coming back to the iframe is a change each way', () => {
        enter(first);
        hasFocus = false;
        jest.advanceTimersByTime(150);
        expect(changes).toBe(2);

        hasFocus = true;
        jest.advanceTimersByTime(150);
        expect(changes).toBe(3);
    });

    test('an iframe that gets focus after the focused one was removed is a change', () => {
        enter(first);
        first.remove();
        active = document.body;
        hasFocus = false;
        jest.advanceTimersByTime(150);

        active = second;
        hasFocus = true;
        jest.advanceTimersByTime(150);
        expect(changes).toBe(3);
    });

    test('without focus in an iframe there is no polling and no change', () => {
        expect(jest.getTimerCount()).toBe(0);

        hasFocus = false;
        window.dispatchEvent(new Event('blur'));
        jest.advanceTimersByTime(0);
        expect(jest.getTimerCount()).toBe(0);

        hasFocus = true;
        window.dispatchEvent(new Event('focus'));
        setHidden(true);
        setHidden(false);
        expect(jest.getTimerCount()).toBe(0);
        expect(changes).toBe(0);
    });

    test('focus that comes straight back to the page is no change', () => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
        jest.advanceTimersByTime(150);
        expect(changes).toBe(0);
        expect(jest.getTimerCount()).toBe(0);
    });

    test('polling stops while the window is hidden', () => {
        enter(first);
        setHidden(true);
        expect(jest.getTimerCount()).toBe(0);

        active = second;
        setHidden(false);
        expect(changes).toBe(2);
        expect(jest.getTimerCount()).toBe(1);
    });

    test.each([
        'before',
        'after',
    ])('disposing %s the blur is handled leaves nothing running', (when) => {
        active = first;
        window.dispatchEvent(new Event('blur'));
        if (when === 'after') {
            jest.advanceTimersByTime(0);
        }
        tracker.dispose();
        expect(jest.getTimerCount()).toBe(0);

        window.dispatchEvent(new Event('blur'));
        setHidden(false);
        expect(jest.getTimerCount()).toBe(0);
    });
});
