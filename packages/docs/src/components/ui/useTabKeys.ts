import React from 'react';

/** Lets the arrow keys move between the tabs of a tab list. */
export function useTabKeys(
    count: number,
    active: number,
    select: (index: number) => void
) {
    const tabs = React.useRef<(HTMLButtonElement | null)[]>([]);
    const onKeyDown = (event: React.KeyboardEvent) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) {
            return;
        }
        event.preventDefault();
        const next = (active + step + count) % count;
        select(next);
        tabs.current[next]?.focus();
    };
    return { tabs, onKeyDown };
}
