import React from 'react';
import { themeConfig } from '../../config/theme.config';

const getParam = (name: string) =>
    new URLSearchParams(window.location.search).get(name);

/** Keeps the address in step, so that it can be shared or reloaded. */
function setParam(name: string, value: string | null) {
    const params = new URLSearchParams(window.location.search);
    if (value) {
        params.set(name, value);
    } else {
        params.delete(name);
    }
    const query = params.toString();
    window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + (query && `?${query}`)
    );
}

/**
 * Phones, and tablets used by touch. A laptop with a touch screen counts as a
 * desktop, as its main pointer is a mouse. `?variant=` picks one by hand.
 */
export function usesTouch() {
    const variant = getParam('variant');
    if (variant === 'mobile' || variant === 'desktop') {
        return variant === 'mobile';
    }
    return window.matchMedia(
        '(max-width: 600px), (hover: none) and (pointer: coarse)'
    ).matches;
}

/** Reloads as the other version, with the same theme and example. */
export function switchVariant(variant: 'mobile' | 'desktop') {
    const params = new URLSearchParams(window.location.search);
    params.set('variant', variant);
    window.location.search = params.toString();
}

/** The theme from `?theme=`, which the docs link to for each theme. */
export function useDemoTheme() {
    const [theme, setTheme] = React.useState(() => {
        const name = getParam('theme');
        return themeConfig.some(({ id }) => id.name === name) ? name : null;
    });
    const onTheme = React.useCallback((name: string | null) => {
        setTheme(name);
        setParam('theme', name);
    }, []);
    return { theme, onTheme };
}

/** The example from `?example=`. */
export function useExample(ids: string[], first: string) {
    const [current, setCurrent] = React.useState(() => {
        const id = getParam('example');
        if (id && ids.includes(id)) {
            return id;
        }
        // Only this one is in Dockview's own themes.
        return getParam('theme') ? 'features' : first;
    });
    const show = (id: string) => {
        setCurrent(id);
        setParam('example', id);
    };
    return [current, show] as const;
}
