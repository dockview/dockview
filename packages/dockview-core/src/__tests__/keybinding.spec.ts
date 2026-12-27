import { matchesBinding } from '../keybinding';

describe('matchesBinding', () => {
    function evt(init: Partial<KeyboardEventInit> & { key: string }) {
        return new KeyboardEvent('keydown', init);
    }

    test('matches a plain key with no modifiers', () => {
        expect(matchesBinding(evt({ key: 'F6' }), 'f6')).toBe(true);
    });

    test('is case-insensitive on the final key part', () => {
        expect(matchesBinding(evt({ key: 'A' }), 'a')).toBe(true);
        expect(matchesBinding(evt({ key: 'a' }), 'A')).toBe(true);
    });

    test('matches ctrl modifier exactly', () => {
        expect(matchesBinding(evt({ key: ']', ctrlKey: true }), 'ctrl+]')).toBe(
            true
        );
        // ctrl required but not held -> no match
        expect(matchesBinding(evt({ key: ']' }), 'ctrl+]')).toBe(false);
        // ctrl held but binding does not ask for it -> no match
        expect(matchesBinding(evt({ key: ']', ctrlKey: true }), ']')).toBe(
            false
        );
    });

    test('matches shift modifier exactly', () => {
        expect(
            matchesBinding(evt({ key: 'F6', shiftKey: true }), 'shift+f6')
        ).toBe(true);
        expect(matchesBinding(evt({ key: 'F6', shiftKey: true }), 'f6')).toBe(
            false
        );
    });

    test('matches alt modifier exactly', () => {
        expect(matchesBinding(evt({ key: 'x', altKey: true }), 'alt+x')).toBe(
            true
        );
        expect(matchesBinding(evt({ key: 'x' }), 'alt+x')).toBe(false);
    });

    test('treats both "meta" and "cmd" as the meta modifier', () => {
        expect(matchesBinding(evt({ key: 'k', metaKey: true }), 'meta+k')).toBe(
            true
        );
        expect(matchesBinding(evt({ key: 'k', metaKey: true }), 'cmd+k')).toBe(
            true
        );
        expect(matchesBinding(evt({ key: 'k' }), 'cmd+k')).toBe(false);
    });

    test('matches multiple modifiers together', () => {
        expect(
            matchesBinding(
                evt({ key: 'F6', ctrlKey: true, shiftKey: true }),
                'ctrl+shift+f6'
            )
        ).toBe(true);
        // one extra modifier held that the binding did not request
        expect(
            matchesBinding(
                evt({
                    key: 'F6',
                    ctrlKey: true,
                    shiftKey: true,
                    altKey: true,
                }),
                'ctrl+shift+f6'
            )
        ).toBe(false);
    });
});
