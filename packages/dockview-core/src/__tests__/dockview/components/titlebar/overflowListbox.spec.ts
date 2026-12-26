import { fireEvent } from '@testing-library/dom';
import { OverflowListbox } from '../../../../dockview/components/titlebar/overflowListbox';

describe('OverflowListbox', () => {
    const setup = (count = 3) => {
        const list = document.createElement('div');
        document.body.appendChild(list);
        const close = jest.fn();
        const activate = jest.fn();
        const listbox = new OverflowListbox({
            body: list,
            list,
            focusTarget: list,
            label: 'More tabs',
            close,
        });
        const setCount = (n: number) =>
            listbox.setOptions(
                Array.from({ length: n }, (_, i) => ({
                    element: list.appendChild(document.createElement('div')),
                    activate: () => activate(i),
                }))
            );
        setCount(count);
        const press = (key: string, init: KeyboardEventInit = {}) =>
            fireEvent.keyDown(list, { key, ...init });
        return { list, listbox, close, activate, press, setCount };
    };

    afterEach(() => document.body.replaceChildren());

    test('points at and selects one option', () => {
        const { list, press } = setup();
        const selected = () =>
            Array.from(list.children, (e) => e.getAttribute('aria-selected'));
        expect(list.getAttribute('aria-label')).toBe('More tabs');
        expect(selected()).toEqual(['true', 'false', 'false']);

        press('ArrowUp');
        expect(selected()).toEqual(['false', 'false', 'true']);
        expect(list.getAttribute('aria-activedescendant')).toBe(
            list.children[2].id
        );
        press('ArrowDown');
        expect(selected()).toEqual(['true', 'false', 'false']);
    });

    test('Enter held from opening the list activates nothing', () => {
        const { activate, press } = setup();
        press('Enter', { repeat: true });
        expect(activate).not.toHaveBeenCalled();
        press('Enter');
        expect(activate).toHaveBeenCalledWith(0);
    });

    test('an empty list takes keys without an active option', () => {
        const { list, activate, close, press } = setup(0);
        for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter']) {
            press(key);
            expect(list.hasAttribute('aria-activedescendant')).toBe(false);
        }
        expect(activate).not.toHaveBeenCalled();
        press('Escape');
        expect(close).toHaveBeenCalledTimes(1);
    });

    test('new options highlight the first, after an empty list too', () => {
        const { list, press, setCount } = setup(0);
        press('ArrowDown');
        setCount(2);
        expect(list.getAttribute('aria-activedescendant')).toBe(
            list.children[0].id
        );
    });

    test('other keys are left alone, and none are heard once disposed', () => {
        const { listbox, close, press } = setup();
        expect(press('a')).toBe(true);
        listbox.dispose();
        press('Escape');
        expect(close).not.toHaveBeenCalled();
    });
});
