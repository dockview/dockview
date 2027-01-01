import React from 'react';
import { act, render } from '@testing-library/react';
import {
    DockviewApi,
    DockviewReadyEvent,
    IDockviewPanelProps,
    registerModules,
    type DockviewModule,
    type ILazyRenderingHost,
} from 'dockview';
import { DockviewReact } from '../../dockview/dockview';

let host: ILazyRenderingHost;

/** Defers every panel and hands the tests the host that creates its content. */
const DeferTestModule: DockviewModule<ILazyRenderingHost> = {
    moduleName: 'DeferTest',
    services: {
        contentLifecycleService: (h) => {
            host = h;
            return { deferContent: () => true, dispose() {} };
        },
    },
};

/**
 * The React binding under the content lifecycle hook: a deferred panel mounts
 * its component only on createContent(), and releaseContent() unmounts it
 * (effects cleaned up, state lost) so a later createContent() mounts afresh.
 */
describe('dockview-react content lifecycle', () => {
    let log: string[];

    beforeAll(() => registerModules([DeferTestModule]));

    const Panel = (props: IDockviewPanelProps) => {
        const [n] = React.useState(() => Math.random());
        React.useEffect(() => {
            log.push(`mount:${props.api.id}`);
            const d = props.api.onWillReleaseContent(() =>
                log.push(`save:${props.api.id}`)
            );
            return () => {
                d.dispose();
                log.push(`unmount:${props.api.id}`);
            };
        }, [props.api]);
        return <div data-testid={props.api.id} data-n={n} />;
    };

    function setup(): {
        getApi: () => DockviewApi;
        container: HTMLElement;
    } {
        log = [];
        let api: DockviewApi | undefined;
        const { container } = render(
            <DockviewReact
                components={{ default: Panel }}
                defaultRenderer="always"
                onReady={(e: DockviewReadyEvent) => (api = e.api)}
            />
        );
        return { getApi: () => api!, container };
    }

    test('deferred panel mounts on createContent and remounts after release', () => {
        const { getApi, container } = setup();
        act(() => {
            getApi().layout(1000, 800);
            getApi().addPanel({ id: 'a', component: 'default' });
        });
        expect(log).toEqual([]);
        expect(container.querySelector('[data-testid="a"]')).toBeNull();

        const panel = getApi().getPanel('a')!;
        act(() => host.createContent(panel));
        expect(log).toEqual(['mount:a']);
        const first = container.querySelector('[data-testid="a"]')!;
        expect(first).not.toBeNull();
        const n1 = first.getAttribute('data-n');

        act(() => host.releaseContent(panel));
        expect(log).toEqual(['mount:a', 'save:a', 'unmount:a']);
        expect(container.querySelector('[data-testid="a"]')).toBeNull();

        act(() => host.createContent(panel));
        expect(log).toEqual(['mount:a', 'save:a', 'unmount:a', 'mount:a']);
        const second = container.querySelector('[data-testid="a"]')!;
        expect(second).not.toBeNull();
        expect(second.getAttribute('data-n')).not.toBe(n1);
    });
});
