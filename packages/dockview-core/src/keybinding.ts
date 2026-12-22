/**
 * A key binding in keymap string format: `+`-separated parts, modifiers first,
 * e.g. `'ctrl+]'`, `'shift+f6'`, `'delete'`. Recognised modifiers: `ctrl`,
 * `shift`, `alt`, `meta` (alias `cmd`). The final part is the
 * `KeyboardEvent.key` to match, case-insensitively. An array binds several
 * keys to one action; `false` binds none.
 */
export type DockviewKeyBinding = string | readonly string[] | false;

function matchesOne(e: KeyboardEvent, binding: string): boolean {
    const parts = binding.toLowerCase().split('+');
    const key = parts[parts.length - 1];
    const mods = parts.slice(0, -1);
    return (
        e.ctrlKey === mods.includes('ctrl') &&
        e.shiftKey === mods.includes('shift') &&
        e.altKey === mods.includes('alt') &&
        e.metaKey === (mods.includes('meta') || mods.includes('cmd')) &&
        e.key.toLowerCase() === key
    );
}

/**
 * Does `e` match `binding`? Modifiers are matched exactly (a binding without
 * `shift` will not fire while Shift is held), and the final part is compared to
 * `KeyboardEvent.key`, lower-cased. `false`, `undefined` and an empty array
 * never match.
 */
export function matchesBinding(
    e: KeyboardEvent,
    binding: DockviewKeyBinding | undefined
): boolean {
    if (!binding) {
        return false;
    }
    if (typeof binding === 'string') {
        return matchesOne(e, binding);
    }
    return binding.some((b) => matchesOne(e, b));
}
