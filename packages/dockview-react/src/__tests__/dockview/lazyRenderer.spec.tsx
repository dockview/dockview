import React from 'react';
import { act, render } from '@testing-library/react';
import {
    DockviewApi,
    DockviewReadyEvent,
    IDockviewPanelProps,
    registerModules,
} from 'dockview';
import { LazyRenderingModule } from '../../../../dockview-enterprise/src/lazyRenderingService';
import { DockviewReact } from '../../dockview/dockview';

registerModules([LazyRenderingModule]);

/**
 * `renderer: 'lazy'` with React components: a component mounts on its panel's
 * first show, stays mounted while hidden, and a released one mounts afresh.
 */
describe('dockview-react lazy renderer', () => {
    let log: string[];

    const Panel = (props: IDockviewPanelProps) => {
        React.useEffect(() => {
            log.push(`mount:${props.api.id}`);
            return () => {
                log.push(`unmount:${props.api.id}`);
            };
        }, [props.api]);
        return <div data-testid={props.api.id} />;
    };

    function setup(): DockviewApi {
        log = [];
        let api: DockviewApi | undefined;
        render(
            <DockviewReact
                components={{ default: Panel }}
                defaultRenderer="lazy"
                lazyRendering={{ maxCached: 1 }}
                onReady={(e: DockviewReadyEvent) => (api = e.api)}
            />
        );
        if (!api) {
            throw new Error('dockview not ready');
        }
        return api;
    }

    test('mounts on first show, keeps it mounted, and remounts after release', async () => {
        const api = setup();
        act(() => {
            api.layout(1000, 800);
            for (const id of ['a', 'b', 'c']) {
                api.addPanel({
                    id,
                    component: 'default',
                    inactive: id !== 'a',
                });
            }
        });
        expect(log).toEqual(['mount:a']);

        act(() => api.getPanel('b')?.api.setActive());
        act(() => api.getPanel('a')?.api.setActive());
        expect(log).toEqual(['mount:a', 'mount:b']);

        // a, b hidden with maxCached 1: b, shown least recently, goes
        await act(async () => api.getPanel('c')?.api.setActive());
        expect(log).toEqual(['mount:a', 'mount:b', 'unmount:b', 'mount:c']);

        await act(async () => api.getPanel('b')?.api.setActive());
        expect(log.slice(4)).toEqual(['unmount:a', 'mount:b']);
    });

    test('a panel shown for the first time renders before the next paint', async () => {
        const api = setup();
        act(() => {
            api.layout(1000, 800);
            for (const id of ['a', 'b', 'c', 'd']) {
                api.addPanel({
                    id,
                    component: 'default',
                    inactive: id !== 'a',
                });
            }
        });
        const shown = (id: string) =>
            document.querySelector(`[data-testid="${id}"]`);

        // outside `act`, which would render whatever is waiting
        const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
        const previous = env.IS_REACT_ACT_ENVIRONMENT;
        env.IS_REACT_ACT_ENVIRONMENT = false;
        try {
            for (const id of ['b', 'c', 'd', 'a']) {
                api.getPanel(id)?.api.setActive();
                // microtasks only: a paint cannot come between them
                for (let i = 0; i < 5; i++) {
                    await Promise.resolve();
                }
                expect(shown(id)).not.toBeNull();
            }

            // closed before it could render
            api.getPanel('b')?.api.setActive();
            api.getPanel('b')?.api.close();
            await Promise.resolve();
            expect(shown('b')).toBeNull();
        } finally {
            env.IS_REACT_ACT_ENVIRONMENT = previous;
        }
    });
});
