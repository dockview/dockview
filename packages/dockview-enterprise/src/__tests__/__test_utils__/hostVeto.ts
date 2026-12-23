/**
 * Run `fn` while a host listener on `window`, in the capture phase, calls
 * `preventDefault()` on every `type` event. It runs before any listener
 * dockview adds, so it stands in for an app vetoing dockview's handling.
 */
export function withHostVeto(type: string, fn: () => void): void {
    const veto = (e: Event) => e.preventDefault();
    window.addEventListener(type, veto, true);
    try {
        fn();
    } finally {
        window.removeEventListener(type, veto, true);
    }
}
