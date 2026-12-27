import type { KeyboardNavigationOptions } from 'dockview';
import { isTabKeyTarget, readKeyboardNavigation } from '../keyboardShared';

describe('keyboardShared', () => {
    describe('readKeyboardNavigation', () => {
        test('returns undefined when the opt-in is falsy', () => {
            expect(
                readKeyboardNavigation({ keyboardNavigation: false } as any)
            ).toBeUndefined();
            expect(readKeyboardNavigation({} as any)).toBeUndefined();
        });

        test('returns an empty options object when the opt-in is `true`', () => {
            expect(
                readKeyboardNavigation({ keyboardNavigation: true } as any)
            ).toEqual({});
        });

        test('passes through an explicit options object', () => {
            const opts: KeyboardNavigationOptions =
                {} as KeyboardNavigationOptions;
            expect(
                readKeyboardNavigation({ keyboardNavigation: opts } as any)
            ).toBe(opts);
        });
    });
});

describe('isTabKeyTarget', () => {
    function targetIsTab(el: Element): boolean {
        let result: boolean | undefined;
        const listener = (e: Event) => {
            result = isTabKeyTarget(e);
        };
        document.addEventListener('keydown', listener);
        el.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
        document.removeEventListener('keydown', listener);
        if (result === undefined) {
            throw new Error('keydown did not reach the document');
        }
        return result;
    }

    afterEach(() => {
        document.body.replaceChildren();
    });

    test('holds for a key pressed on the tab element itself', () => {
        const tab = document.createElement('div');
        tab.className = 'dv-tab';
        document.body.appendChild(tab);
        expect(targetIsTab(tab)).toBe(true);
    });

    test('does not hold for a control inside a tab, or a non-tab', () => {
        const tab = document.createElement('div');
        tab.className = 'dv-tab';
        const input = document.createElement('input');
        tab.appendChild(input);
        const other = document.createElement('div');
        document.body.append(tab, other);

        expect(targetIsTab(input)).toBe(false);
        expect(targetIsTab(other)).toBe(false);
    });
});
