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
});
