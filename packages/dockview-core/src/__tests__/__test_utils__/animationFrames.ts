/**
 * Queues `requestAnimationFrame` callbacks until the test flushes them.
 * Restore with `jest.restoreAllMocks()`.
 */
export function mockAnimationFrames(): {
    /** Runs the queued callbacks; returns how many ran. */
    flush: () => number;
    pending: () => number;
} {
    let callbacks = new Map<number, FrameRequestCallback>();
    let next = 1;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        const id = next++;
        callbacks.set(id, cb);
        return id;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
        callbacks.delete(id);
    });
    return {
        flush: () => {
            const run = callbacks;
            callbacks = new Map();
            for (const cb of run.values()) {
                cb(performance.now());
            }
            return run.size;
        },
        pending: () => callbacks.size,
    };
}
