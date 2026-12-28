import { act, render } from '@testing-library/react';
import type { DockviewApi } from 'dockview';
import React from 'react';
import 'dockview-enterprise';
import { DockviewReact } from '../../dockview/dockview';

// Emptying an auto-hide edge group mounts its header actions again while the
// group is still telling its listeners about the removed panel.
test('undo and redo with header actions on an auto-hide edge group', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {}); // no licence key
    let api!: DockviewApi;
    render(
        <DockviewReact
            components={{ default: () => <div /> }}
            rightHeaderActionsComponent={() => <button>action</button>}
            autoHideEdgeGroups
            layoutHistory={{
                enabled: true,
                undoableProgrammaticMutations: true,
            }}
            onReady={(event) => {
                api = event.api;
            }}
        />
    );
    act(() => {
        api.addEdgeGroup('left', { id: 'left' });
        api.addPanel({
            id: 'edge',
            component: 'default',
            position: { referenceGroup: 'left' },
        });
        api.addPanel({
            id: 'a',
            component: 'default',
            position: { direction: 'right' },
        });
        api.addPanel({ id: 'b', component: 'default' });
    });
    // the pinned edge group moves its tabs a moment later
    await act(async () => {});
    const before = api.toJSON();
    act(() => {
        api.getPanel('b')!.api.moveTo({
            group: api.getPanel('a')!.group,
            position: 'right',
        });
    });
    const after = api.toJSON();

    for (let i = 0; i < 2; i++) {
        act(() => api.undo());
        expect(api.toJSON()).toEqual(before);
        act(() => api.redo());
        expect(api.toJSON()).toEqual(after);
    }
    log.mockRestore();
});
