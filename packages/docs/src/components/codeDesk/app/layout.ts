import type { DockviewApi } from 'dockview-react';
import { notes } from './notes';

export function buildLayout(api: DockviewApi) {
    api.addPanel({
        id: 'list',
        component: 'list',
        title: 'Notes',
    });

    openNote(api, 'release');
    openNote(api, 'garden');

    api.addPanel({
        id: 'count',
        component: 'count',
        title: 'Words',
        position: { referencePanel: 'list', direction: 'below' },
        initialHeight: 90,
    });

    api.getPanel('list')?.api.setSize({ width: 150 });
}

/** Shows a note, or adds a tab for it if it has none. */
export function openNote(api: DockviewApi, id: string) {
    const panel = api.getPanel(id);
    if (panel) {
        panel.api.setActive();
        return;
    }
    const other = api.panels.find((panel) => panel.id in notes);
    api.addPanel({
        id,
        component: 'note',
        title: notes[id].title,
        params: { text: notes[id].text },
        position: other
            ? { referencePanel: other }
            : { direction: 'right' },
    });
}
