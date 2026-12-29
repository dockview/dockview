import { DockviewComponent } from '../dockview/dockviewComponent';
import { RunOnceScheduler } from '../runOnceScheduler';
import { mockAnimationFrames } from './__test_utils__/animationFrames';

describe('RunOnceScheduler', () => {
    afterEach(() => jest.restoreAllMocks());

    describe.each(['microtask', 'frame'] as const)('in a %s', (when) => {
        let frames: ReturnType<typeof mockAnimationFrames>;
        const next = async () => {
            frames.flush();
            await Promise.resolve();
        };

        beforeEach(() => {
            frames = mockAnimationFrames();
        });

        test('runs once however often it is asked, then can run again', async () => {
            const run = jest.fn();
            const scheduler = new RunOnceScheduler(run, when);
            scheduler.schedule();
            scheduler.schedule();
            expect(run).not.toHaveBeenCalled();
            await next();
            expect(run).toHaveBeenCalledTimes(1);

            await next();
            expect(run).toHaveBeenCalledTimes(1);
            scheduler.schedule();
            await next();
            expect(run).toHaveBeenCalledTimes(2);
        });

        test('asked again while it runs, it runs again', async () => {
            const run = jest.fn();
            const scheduler: RunOnceScheduler = new RunOnceScheduler(() => {
                run();
                if (run.mock.calls.length === 1) {
                    scheduler.schedule();
                }
            }, when);
            scheduler.schedule();
            await next();
            await next();

            expect(run).toHaveBeenCalledTimes(2);
        });

        test('a run that throws does not stop the next', () => {
            // the callbacks are run by hand, as a throw in a real one is
            // reported by the host
            const queued: (() => void)[] = [];
            jest.spyOn(globalThis, 'queueMicrotask').mockImplementation((cb) =>
                queued.push(cb)
            );
            jest.spyOn(window, 'requestAnimationFrame').mockImplementation(
                (cb) => queued.push(() => cb(0))
            );
            const run = jest.fn(() => {
                throw new Error('run');
            });
            const scheduler = new RunOnceScheduler(run, when);
            for (let i = 1; i <= 2; i++) {
                scheduler.schedule();
                expect(queued.shift()).toThrow('run');
                expect(run).toHaveBeenCalledTimes(i);
            }
        });

        test('dispose cancels a run that waits, and any after', async () => {
            const run = jest.fn();
            const scheduler = new RunOnceScheduler(run, when);
            scheduler.schedule();
            scheduler.dispose();
            scheduler.schedule();
            expect(frames.pending()).toBe(0);
            await next();

            expect(run).not.toHaveBeenCalled();
        });
    });

    test('can run again where the host runs frames at once', () => {
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
            cb(0);
            return 1;
        });
        const run = jest.fn();
        const scheduler = new RunOnceScheduler(run, 'frame');
        scheduler.schedule();
        scheduler.schedule();

        expect(run).toHaveBeenCalledTimes(2);
    });
});

describe('a dock disposed before the next frame leaves none waiting', () => {
    const cases: [string, (dockview: DockviewComponent) => void][] = [
        [
            'after a move',
            ({ api }) =>
                api.getPanel('a')!.api.moveTo({
                    group: api.getPanel('c')!.group,
                }),
        ],
        [
            'after a tab group is made',
            ({ api }) => {
                const groupId = api.getPanel('a')!.group.id;
                const { id } = api.createTabGroup({ groupId });
                api.addPanelToTabGroup({
                    groupId,
                    tabGroupId: id,
                    panelId: 'a',
                });
            },
        ],
    ];

    afterEach(() => jest.restoreAllMocks());

    test.each(cases)('%s', async (_, act) => {
        const frames = mockAnimationFrames();
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
        for (const id of ['a', 'b']) {
            dockview.addPanel({ id, component: 'x' });
        }
        dockview.addPanel({
            id: 'c',
            component: 'x',
            position: { direction: 'right' },
        });
        await Promise.resolve();
        while (frames.flush() > 0);

        act(dockview);
        await Promise.resolve();
        expect(frames.pending()).toBeGreaterThan(0);
        dockview.dispose();

        expect(frames.pending()).toBe(0);
    });
});
