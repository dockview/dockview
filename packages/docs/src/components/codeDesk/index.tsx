import React from 'react';
import { type DockviewApi, DockviewReact } from 'dockview-react';
import {
    clearLayout,
    GroupActions,
    inMiddle,
    type Layout,
    LayoutBar,
    usePopoutTheme,
} from '../desk/layouts';
import { createDeskTheme, DeskTab } from '../desk/theme';
import { LAYOUT_FILE } from './files';
import {
    EventsPanel,
    FilePanel,
    FilesPanel,
    JsonPanel,
    openFile,
    PreviewPanel,
} from './panels';
import { CodeContext, listen, type LogEntry } from './state';
import '../desk/desk.scss';
import './codeDesk.scss';

const theme = createDeskTheme('code-desk');

const components = {
    files: FilesPanel,
    file: FilePanel,
    json: JsonPanel,
    preview: PreviewPanel,
    events: EventsPanel,
};

function addEdges(api: DockviewApi, collapsed: boolean) {
    api.addEdgeGroup('left', {
        id: 'left',
        initialSize: 190,
        minimumSize: 150,
        collapsed,
    });
    const bottom = api.addEdgeGroup('bottom', {
        id: 'bottom',
        initialSize: 146,
        minimumSize: 100,
        collapsed,
    });
    bottom.setHeaderPosition('top');
    api.addPanel({
        id: 'files',
        component: 'files',
        title: 'Files',
        position: { referenceGroup: 'left' },
    });
    api.addPanel({
        id: 'events',
        component: 'events',
        title: 'Events',
        position: { referenceGroup: 'bottom' },
    });
}

const PREVIEW = { id: 'preview', component: 'preview', title: 'Preview' };

const LAYOUTS: Layout[] = [
    {
        name: 'Edit',
        build: (api) => {
            clearLayout(api);
            addEdges(api, false);
            openFile(api, 'layout.ts', inMiddle);
            openFile(api, 'App.tsx');
            openFile(api, 'panels.tsx');
            openFile(api, 'layout.ts');
            api.addPanel({
                ...PREVIEW,
                position: {
                    referencePanel: 'file-layout.ts',
                    direction: 'right',
                },
                initialWidth: Math.min(510, api.width * 0.42),
            });
            openFile(api, LAYOUT_FILE, {
                position: { referencePanel: 'preview', direction: 'below' },
                initialHeight: 160,
            });
            openFile(api, 'layout.ts');
        },
    },
    {
        name: 'Side by side',
        build: (api) => {
            clearLayout(api);
            addEdges(api, true);
            openFile(api, 'layout.ts', inMiddle);
            openFile(api, 'panels.tsx', {
                position: {
                    referencePanel: 'file-layout.ts',
                    direction: 'right',
                },
            });
            api.addPanel({
                ...PREVIEW,
                floating: { x: 640, y: 190, width: 500, height: 330 },
            });
        },
    },
    {
        name: 'Preview',
        build: (api) => {
            clearLayout(api);
            addEdges(api, true);
            api.addPanel({ ...PREVIEW, ...inMiddle });
            openFile(api, LAYOUT_FILE, {
                position: { referencePanel: 'preview', direction: 'right' },
                initialWidth: 340,
            });
        },
    },
];

const LOG_LENGTH = 60;
let nextId = 0;

/**
 * The third live layout on the landing page: a code editor showing the source
 * of a small Dockview app, with the app itself running beside it.
 */
export default function CodeDesk() {
    const [api, setApi] = React.useState<DockviewApi>();
    const [preview, setPreview] = React.useState<DockviewApi>();
    const [log, setLog] = React.useState<LogEntry[]>([]);
    usePopoutTheme(api);

    React.useEffect(() => {
        const add = (from: LogEntry['from']) => (event: string, detail: string) =>
            setLog((entries) =>
                [
                    { id: nextId++, time: Date.now(), from, event, detail },
                    ...entries,
                ].slice(0, LOG_LENGTH)
            );
        const stops = [
            api && listen(api, add('Editor')),
            preview && listen(preview, add('Preview')),
        ];
        return () => stops.forEach((stop) => stop?.());
    }, [api, preview]);

    const state = React.useMemo(
        () => ({ preview, setPreview, log }),
        [preview, log]
    );

    return (
        <CodeContext.Provider value={state}>
            <div
                className="desk desk-frame code-desk"
                role="region"
                aria-label="Example code editor layout. Drag a tab to rearrange it."
            >
                <LayoutBar
                    api={api}
                    layouts={LAYOUTS}
                    storageKey="dockview-landing-code"
                />
                <div className="desk-dock">
                    <DockviewReact
                        theme={theme}
                        components={components}
                        defaultTabComponent={DeskTab}
                        rightHeaderActionsComponent={GroupActions}
                        floatingGroupDragHandle="tabbar"
                        onReady={(event) => {
                            LAYOUTS[0].build(event.api);
                            setApi(event.api);
                        }}
                    />
                </div>
            </div>
        </CodeContext.Provider>
    );
}
