import { Tabs } from '../dockview/components/titlebar/tabs';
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

describe('work a dock leaves for later', () => {
    let frames: ReturnType<typeof mockAnimationFrames>;
    let dockview: DockviewComponent;
    const panel = (id: string) => dockview.api.getPanel(id)!;
    const makeTabGroup = () => {
        const groupId = panel('a').group.id;
        const { id } = dockview.api.createTabGroup({ groupId });
        dockview.api.addPanelToTabGroup({
            groupId,
            tabGroupId: id,
            panelId: 'a',
        });
    };
    const move = () => panel('a').api.moveTo({ group: panel('c').group });

    beforeEach(async () => {
        frames = mockAnimationFrames();
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            defaultRenderer: 'always',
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
    });

    afterEach(() => {
        dockview.dispose();
        jest.restoreAllMocks();
    });

    test.each([
        ['after a move', move],
        ['after a tab group is made', makeTabGroup],
        [
            'after an overlay is measured',
            () => {
                move();
                frames.flush();
                frames.flush();
            },
        ],
    ])('a dispose leaves no frame waiting %s', async (_, act) => {
        act();
        await Promise.resolve();
        expect(frames.pending()).toBeGreaterThan(0);
        dockview.dispose();

        expect(frames.pending()).toBe(0);
    });

    test('a group removed in the same tick is not updated', async () => {
        const header = (
            panel('a').group.model as unknown as {
                tabsContainer: { updateTabGroups(): void };
            }
        ).tabsContainer;
        const update = jest.spyOn(header, 'updateTabGroups');
        const measure = jest.spyOn(
            Tabs.prototype as unknown as { _measureOverflow(): void },
            '_measureOverflow'
        );
        makeTabGroup();
        dockview.addPanel({ id: 'd', component: 'x' });
        dockview.dispose();
        update.mockClear();
        measure.mockClear();
        await Promise.resolve();

        expect(update).not.toHaveBeenCalled();
        expect(measure).not.toHaveBeenCalled();
    });

    test('each move restarts the wait to reposition the overlays', () => {
        const log: string[] = [];
        jest.spyOn(
            dockview.overlayRenderContainer,
            'updateAllPositions'
        ).mockImplementation(() => log.push('positions'));
        move();
        requestAnimationFrame(() => log.push('another frame'));
        panel('b').api.moveTo({ group: panel('c').group });
        frames.flush();

        expect(log).toEqual(['another frame', 'positions']);
    });
});
